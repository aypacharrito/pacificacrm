import {isActiveClient} from './client-portfolio';

type Candidate = {id:number; name:string; phone?:string; clientStatus?:'active'|'inactive'; deletedAt?:string; outcome?:string; closedRevenue?:number};
const normalized = (text:string)=>text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();

// "client Ana Ruiz", "Clients and open Ana Ruiz", "Clients / Ana Ruiz" or "Ana Ruiz under Clients".
const NAMED_CLIENT = /^(?:(?:my|the)\s+)?(?:[Cc]lient|[Cc]liente)\s+\p{Lu}|^(?:(?:my|the)\s+)?[Cc]lient(?:e?s)\s*(?:[,:/]|and\s+(?:open|go to|find|click on)\b)|\s(?:in|under|from)\s+(?:my\s+)?[Cc]lients?$/u;

// Local, workspace-bound navigation. A policyholder is never assumed to be the proposed driver.
export function clientNavigation(text:string, leads:Candidate[]){
  const action = text.trim().replace(/[.!?]+$/,'').match(/^(?:hey\s+)?(?:cove[,\s]+)?(?:please\s+)?(?:open|show(?: me)?|go to|find|look up|pull up|abre|busca|ve a)\s+(.+)$/i);
  if(!action) return null;
  const request=action[1].replace(/^(?:my |the )?(?:clients?|clientes?)(?:(?:\s+and\s+(?:open|go to|find|click on))|[,:/\s])*\s*/i,'')
    .replace(/\s+(?:in|under|from)\s+(?:my\s+)?clients?$/i,'').replace(/['’]s\s+(?:client )?(?:record|file|profile|policy)$/i,'');
  const name=normalized(request);
  if(!name && /^(?:my |the )?(?:clients|clientes)$/i.test(action[1])) return {kind:'list'} as const;
  if(!name) return null;
  const matches=leads.filter(l=>isActiveClient({...l,phone:l.phone||''}) && normalized(l.name)===name);
  if(matches.length===1) return {kind:'open',id:matches[0].id} as const;
  if(matches.length>1) return {kind:'review',message:'More than one client matches. Select the correct record in Clients.'} as const;
  // "Show me clients who renew in May" is a question for Cove; only a request for one named record stops here.
  if(NAMED_CLIENT.test(action[1])) return {kind:'review',message:'No exact active client match. Check the spelling or search Contacts.'} as const;
  return null;
}

// Only an explicit "use" with the complete year, make and model can change a blank draft.
// A search or a request for a make alone still opens the list for review.
export function requestedVehicle(text:string){
  const match=text.trim().match(/^(?:cove[,\s]+)?(?:please\s+)?use\s+(?:(?:my|the|a)\s+)?((?:19|20)\d{2}\s+[a-z][a-z-]{1,17}\s+[a-z\d][a-z\d -]{0,21}?)\s+(?:from|under|on)\s+/i);
  return match?.[1].trim();
}

// A vehicle search identifies a source, never an applicant.
export function vehicleSourceRequest(text:string,leads:Candidate[]){
  const match=text.trim().replace(/[.!?]+$/,'').match(/^(?:cove[,\s]+)?(?:please\s+)?(?:use|find|show|quote|open|pull up)\s+(?:(?:my|the|a)\s+)?(?:[\p{L}\d -]{1,32})\s+(?:from|under|on)\s+(?:clients?\s*[/→:,-]?\s+)?(.+)$/iu);
  if(!match || (!requestedVehicle(text)&&!/\b(?:bmw|vehicle|auto|car|truck|suv|van)\b/i.test(text)))return null;
  const name=match[1].replace(/[’']s\s+(?:policy|record|profile)$/i,'');
  const found=clientNavigation('open '+name,leads);
  if(found)return found;
  // "Show auto leads from Facebook" isn't about a saved record: leave it to Cove.
  if(!/^(?:cove[,\s]+)?(?:please\s+)?use\s/i.test(text.trim())&&!/\bclients?\b/i.test(text))return null;
  return {kind:'review',message:'No exact active client match. Check the spelling or search Contacts.'} as const;
}
