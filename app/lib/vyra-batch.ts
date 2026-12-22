export type Banks=[string,string,string];
export const insuranceBanks:Banks=[
 [
  'Two auto quotes, two different prices?',
  'What makes two car quotes different?',
  'Before choosing the cheaper quote…',
  'Are both quotes for the same coverage?',
  'What would you pay after a claim?',
  'First time comparing car insurance?',
  'Renewal coming up? Compare the details.',
  'Switching insurers? Check both quotes.',
  'Buying a car? Read both quotes first.',
  'What does that monthly price include?',
 ].join('\n'),
 [
  'Compare the collision deductibles.',
  'Check the liability limits side by side.',
  'Compare the dates each quote covers.',
  'Check which drivers are listed.',
  'Check the vehicles on both quotes.',
  'Check whether both include rental coverage.',
  'Compare comprehensive deductibles.',
  'Look at the total cost for the same term.',
  'Check which discounts each price assumes.',
  'Compare the mileage listed on both quotes.',
 ].join('\n'),
 [
  'Call for a side-by-side review.',
  'Call our independent agency to compare.',
  'Call to walk through both quotes.',
  'Call with your auto quote questions.',
  'Call to talk through the differences.',
  'Call for help reading the coverage details.',
  'Call to compare the fine print.',
  'Call us to review your options.',
  'Call with both quotes handy.',
  'Call to ask what each quote includes.',
 ].join('\n'),
];
export type Cut={id:string,lines:Banks};
export function variants(banks:Banks){
 const lists=banks.map(bank=>{
  const seen=new Set<string>();
  return bank.split(/\r?\n/).map(s=>s.trim().replace(/\s+/g,' ')).filter(line=>{
   const key=line.normalize('NFKC').toLowerCase().replace(/[.!?…]+$/,'');
   if(!key||seen.has(key))return false;
   seen.add(key);return true;
  });
 });
 const issue=lists.some(list=>list.length===0)?'Add at least one line to each group.':
  lists.some(list=>list.length>20)?'Keep at most 20 different lines per group.':
  lists.some(list=>list.some(line=>line.length>56))?'Keep each line within 56 characters.':
  lists.reduce((n,list)=>n*list.length,1)>1000?'Reduce the groups to 1,000 combinations or fewer.':'';
 const rows:Cut[]=[];
 // Vary only the opening within each comparison group.
 if(!issue)lists[2].forEach((end,k)=>lists[1].forEach((detail,j)=>lists[0].forEach((start,i)=>{
  rows.push({id:'H'+(i+1)+'-D'+(j+1)+'-C'+(k+1),lines:[start,detail,end]});
 })));
 return {rows,issue,counts:lists.map(x=>x.length)};
}
export function readPlan(source:string):{banks:Banks,identity:string,selected:string[]}{
 const x=JSON.parse(source);
 if(x?.format!=='vyra-trials-v1'||!Array.isArray(x.banks)||x.banks.length!==3||
    !x.banks.every((bank:unknown)=>typeof bank==='string'&&bank.length<=2200)||
    typeof x.identity!=='string'||x.identity.length>50||!Array.isArray(x.selected))throw Error();
 const {rows,issue}=variants(x.banks);
 if(issue)throw Error();
 const valid=new Set(rows.map(r=>r.id));
 return {banks:x.banks,identity:x.identity,selected:[...new Set<string>(x.selected)].filter(id=>valid.has(id)).slice(0,6)};
}
