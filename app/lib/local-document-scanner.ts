import {documentLeadCompletenessScore,documentLeadHasUsefulData,type DocumentLeadExtraction} from "./document-lead";
import {bestDocumentExtraction,mergeDocumentExtractions,parseAamvaBarcode,parseInsuranceDeclarationText} from "./local-document-parser";
import {addVotes,emptyVotes,isLicense,licenseLines,readLicense,type LicenseRole,type ZipCities} from "./license-reader";

export type LocalScanResult={extraction:DocumentLeadExtraction;method:"PDF417 barcode"|"PDF text"|"local OCR";rawText:string;/** Values the reads of a license photo disagreed on. */ unsure?:string[]};
type Progress=(label:string)=>void;

let barcodeReady=false;
async function scanBarcode(file:File){
  const {prepareZXingModule,readBarcodes}=await import("zxing-wasm/reader");
  if(!barcodeReady){await prepareZXingModule({fireImmediately:true,overrides:{locateFile:(path,prefix)=>path.endsWith(".wasm")?"/scanner/zxing_reader.wasm":`${prefix}${path}`}});barcodeReady=true}
  const results=await readBarcodes(file,{formats:["PDF417"],tryHarder:true,maxNumberOfSymbols:1});
  return results[0]?.text||"";
}

async function pdfText(file:File){
  const pdfjs=await import("pdfjs-dist");pdfjs.GlobalWorkerOptions.workerSrc="/scanner/pdf.worker.min.mjs";
  const document=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;let text="";
  try{
    for(let number=1;number<=document.numPages;number+=1){const page=await document.getPage(number);const content=await page.getTextContent();text+=content.items.map(item=>"str" in item?`${item.str}${item.hasEOL?"\n":" "}`:"").join("")+"\n"}
    return text;
  }finally{await document.destroy()}
}

type Ink="plain"|"green"|"blue";
async function turned(file:File,degrees:number){
  const bitmap=await createImageBitmap(file);
  try{const scale=Math.min(1,3400/Math.max(bitmap.width,bitmap.height)),width=Math.round(bitmap.width*scale),height=Math.round(bitmap.height*scale);
    const angle=degrees*Math.PI/180,across=Math.abs(Math.cos(angle)),along=Math.abs(Math.sin(angle));
    const canvas=document.createElement("canvas");canvas.width=Math.round(width*across+height*along);canvas.height=Math.round(width*along+height*across);const context=canvas.getContext("2d");if(!context)throw new Error("Image preparation failed");
    context.imageSmoothingQuality="high";context.translate(canvas.width/2,canvas.height/2);context.rotate(angle);context.drawImage(bitmap,-width/2,-height/2,width,height);return canvas;
  }finally{bitmap.close()}
}
/** One part of the photo at a given scale. For green and blue, the light and the card's pattern are divided out and red
 * ink (a license's number and dates) turns dark, so OCR sees plain dark letters. */
function prepared(source:HTMLCanvasElement,box:{x:number;y:number;width:number;height:number},scale:number,ink:Ink){
  const draw=(from:HTMLCanvasElement,[x,y,w,h]:number[],width:number,height:number)=>{const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(width));canvas.height=Math.max(1,Math.round(height));
    const context=canvas.getContext("2d",{willReadFrequently:true});if(!context)throw new Error("Image preparation failed");context.imageSmoothingQuality="high";context.drawImage(from,x,y,w,h,0,0,canvas.width,canvas.height);return {canvas,context}};
  const {canvas,context}=draw(source,[box.x,box.y,box.width,box.height],box.width*scale,box.height*scale);
  if(ink==="plain")return canvas.toDataURL("image/jpeg",.94);
  const small=draw(canvas,[0,0,canvas.width,canvas.height],canvas.width/24,canvas.height/24).canvas;
  const around=draw(small,[0,0,small.width,small.height],canvas.width,canvas.height).context.getImageData(0,0,canvas.width,canvas.height).data;
  const image=context.getImageData(0,0,canvas.width,canvas.height),data=image.data,channel=ink==="green"?1:2;
  for(let i=0;i<data.length;i+=4){const flat=Math.min(255,data[i+channel]*235/Math.max(40,around[i+channel]));data[i]=data[i+1]=data[i+2]=(flat-90)*255/130}
  context.putImageData(image,0,0);return canvas.toDataURL("image/jpeg",.94);
}
type Box={x0:number;y0:number;x1:number;y1:number};
type Line={text:string;bbox:Box;baseline:Box};
/** How far the printed lines lean, in degrees: the middle of the long lines' slopes. */
function lean(lines:Line[]){
  const slopes=lines.filter(line=>line.text.length>=8&&line.baseline.x1-line.baseline.x0>150).map(({baseline:b})=>Math.atan2(b.y1-b.y0,b.x1-b.x0)*180/Math.PI).sort((a,b)=>a-b);
  return slopes.length>=3?slopes[Math.floor(slopes.length/2)]:0;
}
let zipCities:Promise<ZipCities|null>|null=null;
const loadZipCities=()=>zipCities??=fetch("/zip-cities/us.json").then(response=>response.ok?response.json() as Promise<ZipCities>:null).catch(()=>{zipCities=null;return null});

async function ocr(file:File,progress:Progress):Promise<{text:string;extraction:DocumentLeadExtraction;unsure?:string[]}>{
  const {createWorker,PSM}=await import("tesseract.js");
  const worker=await createWorker("eng",1,{workerPath:"/scanner/tesseract-worker.min.js",langPath:"/scanner",corePath:"/scanner/tesseract-core"});
  try{
    const read=async(image:string,mode:typeof PSM[keyof typeof PSM])=>{await worker.setParameters({tessedit_pageseg_mode:mode});const {data}=await worker.recognize(image,{},{text:true,blocks:true});
      const lines:Line[]=(data.blocks||[]).flatMap(block=>block.paragraphs.flatMap(paragraph=>paragraph.lines)).map(line=>({text:line.text.replace(/\s+/g," ").trim(),bbox:line.bbox,baseline:line.baseline})).filter(line=>line.text);return {text:data.text,lines,confidence:data.confidence}};
    const whole=(canvas:HTMLCanvasElement,ink:Ink,longest:number)=>{const scale=Math.min(1,longest/Math.max(canvas.width,canvas.height));return {image:prepared(canvas,{x:0,y:0,width:canvas.width,height:canvas.height},scale,ink),scale}};
    // Upright first; a photo that isn't recognized is tried on its sides and upside down, and the clearest read wins.
    const look=async(degrees:number)=>{
      const canvas=await turned(file,degrees),{image,scale}=whole(canvas,"green",2600),result=await read(image,PSM.AUTO),votes=emptyVotes();
      addVotes(votes,result.lines.map(line=>line.text));const license=isLicense(votes);
      return {canvas,...result,scale,degrees,license,known:license||Boolean(bestDocumentExtraction(result.text).policyNumber)};
    };
    progress("Reading photo");let best=await look(0);
    if(!best.known)for(const degrees of [270,90,180]){const next=await look(degrees);if(Number(next.known)>Number(best.known)||(next.known===best.known&&next.confidence>best.confidence))best=next;if(best.known)break}
    // A card held at an angle is straightened: OCR loses letters on a slope.
    const slope=lean(best.lines);if(Math.abs(slope)>.8&&Math.abs(slope)<20){const next=await look(best.degrees-slope);if(next.known||!best.known)best=next}
    const {canvas}=best,votes=emptyVotes(),reads:{text:string;lines:Line[];scale:number}[]=[best];addVotes(votes,best.lines.map(line=>line.text));
    for(const [index,[ink,longest,mode]] of ([["blue",2600,PSM.AUTO],["plain",2600,PSM.AUTO],["green",2600,PSM.SPARSE_TEXT],["blue",3400,PSM.SPARSE_TEXT]] as const).entries()){
      progress(`Reading ${20+index*12}%`);const {image,scale}=whole(canvas,ink,longest),result=await read(image,mode);reads.push({...result,scale});addVotes(votes,result.lines.map(line=>line.text));
      if(index===1&&!isLicense(votes))break;
    }
    const texts=reads.map(item=>item.text);
    if(!isLicense(votes)){
      const ranked=texts.map(text=>({text,extraction:bestDocumentExtraction(text)})).sort((a,b)=>documentLeadCompletenessScore(b.extraction)-documentLeadCompletenessScore(a.extraction));
      return {text:ranked[0].text,extraction:mergeDocumentExtractions(ranked.map(item=>item.extraction))};
    }
    // Zoom in on each line that matters and read it alone, a few ways. These close reads settle most disagreements.
    const seen:{role:LicenseRole;y:number}[]=[];
    for(const item of reads){
      for(const {role,index} of licenseLines(item.lines.map(line=>line.text))){
        const {x0,y0,x1,y1}=item.lines[index].bbox,s=item.scale,height=(y1-y0)/s,middle=(y0+y1)/2/s;
        if(height<8||height>canvas.height/8||seen.some(other=>other.role===role&&Math.abs(other.y-middle)<height*.7))continue;
        seen.push({role,y:middle});progress(`Reading ${Math.min(95,68+seen.length*3)}%`);
        const x=Math.max(0,x0/s-height*.6),y=Math.max(0,y0/s-height*.3),box={x,y,width:Math.min(canvas.width-x,(x1-x0)/s+height*1.6),height:Math.min(canvas.height-y,height*1.6)};
        // Digits have no spelling to fall back on, so lines that carry them get more reads.
        const ways=[["green",48],["blue",48],["green",72],["plain",60],...(role==="first"||role==="last"?[]:[["green",60],["blue",72],["green",36],["blue",36]] as const)] as const;
        for(const [ink,size] of ways)votes[role].push(...(await read(prepared(canvas,box,size/height,ink),PSM.SINGLE_LINE)).lines.map(line=>line.text));
      }
      if(seen.length>=16)break;
    }
    return {text:texts[0],...readLicense(votes,await loadZipCities())};
  }finally{await worker.terminate()}
}

export async function scanDocumentLocally(file:File,progress:Progress=()=>{}):Promise<LocalScanResult>{
  const isPdf=file.type==="application/pdf"||/\.pdf$/i.test(file.name);
  if(isPdf){progress("Reading PDF");const rawText=await pdfText(file);const extraction=parseInsuranceDeclarationText(rawText);if(documentLeadHasUsefulData(extraction))return {extraction,method:"PDF text",rawText};throw new Error("No policy details were found in this PDF")}
  progress("Checking barcode");try{const rawText=await scanBarcode(file);if(rawText){const extraction=parseAamvaBarcode(rawText);if(documentLeadHasUsefulData(extraction))return {extraction,method:"PDF417 barcode",rawText}}}catch{}
  progress("Reading photo");const {text:rawText,extraction,unsure}=await ocr(file,progress);if(!documentLeadHasUsefulData(extraction))throw new Error("The document was not clear enough. Try the license back barcode or a flatter, sharper photo.");return {extraction,method:"local OCR",rawText,unsure};
}
