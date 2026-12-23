import {messageLimit} from './vyra-video';

/** One set of trial videos: only the opening changes, so the results show which opening works. */
export type Ideas={openings:string[],detail:string,action:string};

export function starterIdeas(insurance:boolean):Ideas{
 return insurance?{
  openings:['Two auto quotes, two different prices?','Renewal coming up? Compare the details.','Buying a car? Read both quotes first.'],
  detail:'Check the limits and deductibles side by side.',action:'Call us to review your options.',
 }:{
  openings:['What do people ask you most?','What should customers know first?','What makes your work different?'],
  detail:'Answer it in one short line.',action:'Message us to get started.',
 };
}
export const starterTopics=(insurance:boolean)=>insurance?
 ['My renewal went up','Buying a car','Two quotes, two prices','First time insured']:
 ['What we do','A question people ask','This week’s offer'];

export function ideaPrompt(topic:string,seen:string[]=[]){
 return 'Write the words for three short vertical videos about the topic below. The videos share the same middle and ending. Only the opening changes. '+
  'Return exactly five lines and nothing else: opening one, opening two, opening three, the shared middle, the shared ending. '+
  'Each line has at most 50 characters. No numbers in front, labels, quotes, emojis or hashtags. Openings are plain questions or statements a customer would say. '+
  'The middle gives one useful fact. The ending invites a call. Make the openings clearly different from each other.'+
  (seen.length?' Do not reuse these openings: '+seen.slice(-9).join(' | ')+'.':'')+' Topic: '+topic.trim().slice(0,400);
}
/** The writer sometimes adds numbers, bullets or quotes. Anything that isn't five usable lines is refused. */
export function readIdeas(answer:string):Ideas|null{
 const lines=answer.split(/\r?\n/).map(line=>line.trim()
  .replace(/^(?:[-*•]|\d{1,2}[.)])\s+/,'').replace(/^(?:opening|middle|ending)(?: (?:one|two|three|\d))?\s*:\s*/i,'')
  .replace(/^["“](.*)["”]$/,'$1').trim()).filter(Boolean);
 if(lines.length!==5||lines.some(line=>line.length>messageLimit))return null;
 return {openings:lines.slice(0,3),detail:lines[3],action:lines[4]};
}

export const friendlyState:Record<string,string>={
 upload:'Uploading',creating:'Getting ready',processing:'Getting ready',ready:'Ready to post',publishing:'Posting',
 published:'Live',cancelled:'Cancelled',failed:'Didn’t work','check Instagram':'Check Instagram',
};
