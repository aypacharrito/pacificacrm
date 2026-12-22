import {createHash,createHmac} from 'node:crypto';

// Private, dedicated R2 bucket. Only the signed, short-lived PUT goes to the member.
function config(){
  const account=process.env.PACIFICA_INSTAGRAM_R2_ACCOUNT_ID?.trim();
  const bucket=process.env.PACIFICA_INSTAGRAM_R2_BUCKET?.trim();
  const access=process.env.PACIFICA_INSTAGRAM_R2_ACCESS_KEY_ID?.trim();
  const secret=process.env.PACIFICA_INSTAGRAM_R2_SECRET_ACCESS_KEY?.trim();
  if(!account||!/^[0-9a-f]{32}$/.test(account)||!bucket||!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)||
     !access||!/^[a-zA-Z0-9]{16,128}$/.test(access)||!secret||secret.length<24)return null;
  return {host:account+'.r2.cloudflarestorage.com',bucket,access,secret};
}
export function stagingReady(){return !!config()}

const hmac=(key:string|Buffer,value:string)=>createHmac('sha256',key).update(value).digest();
const sha=(value:string)=>createHash('sha256').update(value).digest('hex');
const digest=/^[a-f0-9]{64}$/;
function sign(method:'PUT'|'HEAD'|'GET',key:string,ttl:number,hash?:string){
  const cfg=config();
  if(!cfg)throw Error('Instagram staging is unavailable.');
  if(key.length>512||key.split('/').some(s=>!/^[-A-Za-z0-9._]+$/.test(s)||s==='.'||s==='..')||
     (method==='PUT'&&(!hash||!digest.test(hash))))throw Error('Invalid Instagram upload.');
  const now=new Date().toISOString().replace(/[:-]|\.\d{3}/g,'');
  const day=now.slice(0,8),scope=day+'/auto/s3/aws4_request',path='/'+cfg.bucket+'/'+key;
  const headers=hash?'content-type:video/mp4\nhost:'+cfg.host+'\nx-amz-content-sha256:'+hash+'\n':'host:'+cfg.host+'\n';
  const names=hash?'content-type;host;x-amz-content-sha256':'host';
  const query='X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential='+encodeURIComponent(cfg.access+'/'+scope)+
    '&X-Amz-Date='+now+'&X-Amz-Expires='+ttl+'&X-Amz-SignedHeaders='+encodeURIComponent(names);
  // R2 query authentication uses the presigned payload marker. The content digest
  // remains a required signed header and verifyStage reads and checks the bytes.
  const canonical=[method,path,query,headers,names,'UNSIGNED-PAYLOAD'].join('\n');
  const signingKey=hmac(hmac(hmac(hmac('AWS4'+cfg.secret,day),'auto'),'s3'),'aws4_request');
  const signature=hmac(signingKey,['AWS4-HMAC-SHA256',now,scope,sha(canonical)].join('\n')).toString('hex');
  return 'https://'+cfg.host+path+'?'+query+'&X-Amz-Signature='+signature;
}
export function stageUpload(key:string,sha256:string){return sign('PUT',key,600,sha256)}
export function stageRead(key:string){return sign('GET',key,3600)}

// Verify the actual bytes before passing a GET capability to Instagram.
// A content type and a matching size alone do not identify the approved edit.
export async function verifyStage(key:string,size:number,sha256:string):Promise<boolean>{
  if(!Number.isSafeInteger(size)||size<=0||size>128*1024*1024||!digest.test(sha256))return false;
  const options={cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(45000)} as const;
  try{
    const head=await fetch(sign('HEAD',key,60),{...options,method:'HEAD'});
    if(head.status!==200||head.headers.get('content-length')!==String(size)||head.headers.get('content-type')!=='video/mp4')return false;
    const response=await fetch(sign('GET',key,60),options);
    if(response.status!==200||!response.body)return false;
    const reader=response.body.getReader(),hash=createHash('sha256');
    let bytes=0;
    while(true){
      const chunk=await reader.read();
      if(chunk.done)break;
      bytes+=chunk.value.length;
      if(bytes>size){await reader.cancel();return false}
      hash.update(chunk.value);
    }
    return bytes===size&&hash.digest('hex')===sha256;
  }catch{return false}
}
