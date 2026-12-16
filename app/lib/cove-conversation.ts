import {seal, unseal} from './connected/store';
import {workspaceRedis} from './workspace-redis';

export type Exchange = {id:string; page:string; question:string; answer:string; at:number};
export type Conversation = {generation:string; turns:Exchange[]};
const lifetime = 7 * 86400;
const replace = "if (redis.call('GET',KEYS[1]) or '')~=ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2],'EX',ARGV[3]) return 1";

export async function readConversation(key:string) {
  const raw = await workspaceRedis(['GET',key]);
  if (raw !== null && typeof raw !== 'string') throw Error('Conversation unavailable');
  const chat:Conversation = raw ? unseal<Conversation>(raw,key) : {generation:'',turns:[]};
  chat.turns = chat.turns.filter(turn => turn.at > Date.now()-lifetime*1000);
  return {raw,chat};
}

// Serialize concurrent phone / desktop replies. A clear also invalidates any replies in flight.
export async function updateConversation(key:string, generation:string, turn?:Exchange) {
  for (let attempt=0; attempt<4; attempt++) {
    const {raw,chat} = await readConversation(key);
    if (generation !== chat.generation) return null;
    if (turn && chat.turns.some(t=>t.id===turn.id)) return chat;
    const next:Conversation = turn
      ? {generation,turns:[...chat.turns,turn].slice(-12)}
      : {generation:crypto.randomUUID(),turns:[]};
    if (await workspaceRedis(['EVAL',replace,1,key,raw||'',seal(next,key),lifetime])===1) return next;
  }
  return null;
}

export function chatInput(chat:Conversation,page:string,question:string) {
  const recent = chat.turns.slice(-4).map(t=>({
    page:t.page, question:t.question.slice(0,700), answer:t.answer.slice(0,1000)
  }));
  return JSON.stringify({recent,current:{page,question}});
}
