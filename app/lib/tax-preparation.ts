export type Filing='Single'|'Married filing jointly';
export type WageEntry={source:string;wages:number;withheld:number};
export type TaxDraft={filing:Filing;w2:WageEntry[];confirmed:boolean;updated:string};
export const taxTypes=['Form 1040'] as const;
export const taxFiles=['W-2','1099','Prior return','Organizer','Supporting record','Draft return','Authorization','Filing receipt'] as const;
export const taxStages=['Intake','Waiting for documents','Preparing','Preparer review','Awaiting signature','Filed externally','Accepted externally','Rejected externally','Closed'] as const;
export const supportedYears=[2026,2025];
// IRS Publication 1040, Tax Table. Each tuple is a first $50 row, the tax in that row,
// and the increment for the following rows up to the next tuple. Only $5,000–99,999.
const tables={
 2025:{Single:[[5000,503,5],[11950,1199,6],[48500,5590,11]],'Married filing jointly':[[5000,503,5],[23900,2394,6],[96950,11163,11]]},
 2026:{Single:[[5000,503,5],[12450,1249,6],[50400,5806,11]],'Married filing jointly':[[5000,503,5],[24850,2489,6]]}
};
export function tableTax(year:number,filing:Filing,income:number){
 if((year!==2025&&year!==2026)||!Number.isInteger(income)||income<5000||income>=100000)return null;
 const row=tables[year][filing]?.findLast(([min])=>income>=min);
 return row?row[1]+Math.floor((income-row[0])/50)*row[2]:null;
}
export function taxWorksheet(year:number,draft:TaxDraft,documents:string[]){
 if(!supportedYears.includes(year)||!draft.confirmed||!documents.length||!Array.isArray(draft.w2)||!['Single','Married filing jointly'].includes(draft.filing))return null;
 const rows=draft.w2;
 if(rows.length!==documents.length||new Set(rows.map(w=>w.source)).size!==documents.length)return null;
 if(!rows.every(w=>documents.includes(w.source)&&Number.isSafeInteger(w.wages)&&Number.isSafeInteger(w.withheld)&&w.wages>0&&w.wages<100_000_000&&w.withheld>=0&&w.withheld<=w.wages))return null;
 const sum=(key:'wages'|'withheld')=>Math.round(rows.reduce((s,w)=>s+w[key],0)/100);
 const wages=sum('wages'),withheld=sum('withheld');
 const deduction=(year===2025?15750:16100)*(draft.filing==='Single'?1:2);
 const taxable=wages-deduction;
 const tax=tableTax(year,draft.filing,taxable);
 if(tax===null||wages<35000)return null;
 return {wages,withheld,deduction,taxable,tax,refund:Math.max(0,withheld-tax),due:Math.max(0,tax-withheld)};
}
