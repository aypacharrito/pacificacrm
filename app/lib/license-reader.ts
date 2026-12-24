import {cleanDocumentLeadExtraction,type DocumentLeadExtraction} from "./document-lead";

// Reading a driver license from a photo (2026-12-23). One OCR pass misreads something on almost every card, so the
// scanner reads it several ways, zooms in on the lines that matter, and each value here is the one most reads agree on.
export type LicenseRole="last"|"first"|"street"|"locality"|"date"|"number";
export type LicenseVotes=Record<LicenseRole,string[]>&{text:string[]};
export type ZipCities=Record<string,Record<string,string>>;

export const emptyVotes=():LicenseVotes=>({last:[],first:[],street:[],locality:[],date:[],number:[],text:[]});

const STATES="AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY";
const SUFFIX="ST|STREET|AVE|AVENUE|RD|ROAD|DR|DRIVE|BLVD|LANE|LN|CT|COURT|WAY|PL|PLACE|CIR|CIRCLE|TER|TERRACE|PKWY|HWY|TRL|SQ|LOOP|WALK|ALY|AVENIDA";
const STREET=/(?:^|[^\w/])(\d{2,6}\s+(?:[NSEW]\s+)?[A-Z0-9][A-Z0-9'.-]+(?:\s+[A-Z0-9'.#-]+){0,6})/;
const LOCALITY=new RegExp(`(?:([A-Z][A-Z .'-]{2,}?)[,.]?\\s+)?\\b(${STATES})\\W{1,3}(\\d{5})(?:-\\d{4})?\\b`);
const LICENSE_LABEL=/^(?:ID|DL|LN|FN|DOB|EXP|SEX|HAIR|EYES|HGT|WGT|CLASS|END|RSTR|ISS|DD|NONE|LIC|DRIVER|LICENSE|USA|CALIFORNIA)$/;

const title=(value:string)=>value.toLowerCase().replace(/(^|[\s'-])\p{L}/gu,letter=>letter.toUpperCase());

function isoDate(month:string,day:string,year:string){
  const value=`${year}-${month}-${day}`,date=new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value?value:"";
}
/** Whole dates only (04/17/1988 or the 04171988 California also prints sideways); a cut-off or impossible one is no vote. */
function datesIn(line:string){
  return [...line.matchAll(/(?<!\d)(\d{2})([/-]?)(\d{2})\2(\d{4})(?!\d)/g)].map(m=>isoDate(m[1],m[3],m[4])).filter(Boolean);
}
function nameWords(line:string){
  return line.replace(/^\W*(?:[LFEI1][. ]?[NMVH]|[12])\b\W*/i,"").split(/\s+/).map(word=>word.replace(/^[^A-Z]+|[^A-Z]+$/g,""))
    .filter(word=>/^[A-Z][A-Z'-]+$/.test(word)&&!LICENSE_LABEL.test(word)).join(" ");
}
function streetIn(line:string){
  const found=line.match(STREET)?.[1];if(!found)return "";
  // "ST" is often read as 87, 8T or 5T, or stuck to the name.
  const words=found.replace(/\s+(?:87|8T|5T|S7)(?=\s|$)/," ST").split(/\s+/);
  const end=words.findIndex((word,index)=>index>1&&new RegExp(`^(?:${SUFFIX})$`).test(word));
  if(end<0)return words.filter((word,index)=>index<2||/^[A-Z]{2,}$/.test(word)).join(" ");
  const unit=words.slice(end+1).join(" ").match(/^(?:(?:APT|UNIT|STE|SPC|#)\s*#?\s*\w+|#\w+)/)?.[0]||"";
  return [...words.slice(0,end+1),unit].filter(Boolean).join(" ");
}

/** Which printed line is which, for one read of the whole card. */
export function licenseLines(lines:string[]):{role:LicenseRole;index:number}[]{
  const found:{role:LicenseRole;index:number}[]=[];
  const clean=lines.map(line=>line.trim());
  const locality=clean.findIndex(line=>LOCALITY.test(line)||new RegExp(`\\b(?:${STATES}|C)\\W{1,3}\\d{5}\\b`).test(line));
  let street=clean.findIndex((line,index)=>(locality<0||index<locality)&&!/\d\/|\bDD\b/.test(line)&&/^\W{0,4}\d{2,6}\s+(?:[NSEW]\s+)?[A-Z]{2,}/.test(line));
  if(street<0&&locality>0&&/\d{2,}/.test(clean[locality-1]))street=locality-1;
  if(locality>=0)found.push({role:"locality",index:locality});
  if(street>=0)found.push({role:"street",index:street});
  const label=(pattern:RegExp)=>clean.findIndex(line=>pattern.test(line)&&nameWords(line));
  const last=label(/^\W{0,3}L[. ]?N\b/i),first=label(/^\W{0,3}F[. ]?N\b/i);
  const above=(steps:number)=>street>=steps&&nameWords(clean[street-steps])?street-steps:-1;
  const firstAt=first>=0?first:above(1),lastAt=last>=0?last:firstAt>0&&nameWords(clean[firstAt-1])?firstAt-1:above(2);
  if(firstAt>=0&&firstAt!==last)found.push({role:"first",index:firstAt});
  if(lastAt>=0&&lastAt!==firstAt)found.push({role:"last",index:lastAt});
  clean.forEach((line,index)=>{
    if(index===street||index===locality)return;
    if(/\b[A-Z]\W?\d{5,8}\b|^\W*[DPO][L1I]\b/i.test(line)&&!/\d\//.test(line))found.push({role:"number",index});
    else if((line.match(/\d/g)||[]).length>=5&&!/\bDD\b/.test(line))found.push({role:"date",index});
  });
  return found;
}

/** Add one read's lines to the votes. */
export function addVotes(votes:LicenseVotes,lines:string[]){
  for(const {role,index} of licenseLines(lines))votes[role].push(lines[index]);
  votes.text.push(lines.join("\n"));
}

function tally(values:string[]){
  const counts=new Map<string,number>();for(const value of values)if(value)counts.set(value,(counts.get(value)||0)+1);
  return [...counts].sort((a,b)=>b[1]-a[1]);
}
const winner=(values:string[])=>tally(values)[0]?.[0]||"";
/** Read at least twice, and clearly more often than any other reading. */
function agreed(values:string[]){const [top,next]=tally(values);return Boolean(top&&top[1]>=2&&top[1]>=2*(next?.[1]||0))}
/** "100 MAINST", "100 MAIN" and "100 MAIN ST" are one address; keep the wording with its street type apart. */
function streetWinner(values:string[]){
  const typed=(value:string)=>new RegExp(`\\s(?:${SUFFIX})(?:\\s|$)`).test(value),joined=(value:string)=>value.replace(/\s/g,"");
  const best=winner(values.map(joined));
  const same=values.filter(value=>joined(value)===best);
  const longer=values.filter(value=>typed(value)&&joined(value).startsWith(best));
  return winner(same.filter(typed))||winner(longer)||winner(same);
}
function distance(a:string,b:string){
  let row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(row[j]+1,next[j-1]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next}
  return row[b.length];
}
/** The ZIP's own city settles a misread one ("PASADEMA" is Pasadena) and fills one nobody could read. */
export function cityForZip(read:string,state:string,zip:string,cities:ZipCities|null){
  const known=cities?Object.entries(cities[state]||{}).find(([,zips])=>zips.split(" ").includes(zip))?.[0]||"":"";
  if(!known)return title(read);
  if(!read)return known;
  return distance(read.toUpperCase(),known.toUpperCase())<=Math.max(1,Math.floor(known.length/4))?known:title(read);
}

export function isLicense(votes:LicenseVotes){
  const text=votes.text.join("\n");
  if(/POLICY\s+(?:NUMBER|PERIOD)|DECLARATIONS|\bVIN\b/i.test(text))return false;
  // Any two of the card's own words: OCR rarely gets all of them.
  const marks=[/DRIVER\W{0,3}LICENSE|IDENTIFICATION\W{0,3}CARD/i,/\bDOB\b/,/\bEXP\b/,/\bSEX\W{0,4}[MFX]\b/,/\bHAIR\s+[A-Z]{3}\b/,/\bEYES\s+[A-Z]{3}\b/,/\bHGT\b/,/\bWGT\b/,/\bRSTR\b/,/\bCLASS\s+[A-Z]\b/];
  return marks[0].test(text)||marks.filter(mark=>mark.test(text)).length>=2;
}

/** The card's values, and which of them the reads disagreed on: the agent checks those against the card. */
export function readLicense(votes:LicenseVotes,cities:ZipCities|null=null,today=new Date()):{extraction:DocumentLeadExtraction;unsure:string[]}{
  const text=votes.text.join("\n"),all=(role:LicenseRole)=>votes[role].map(line=>line.toUpperCase());
  const places=all("locality").map(line=>line.match(LOCALITY)).filter(match=>match!==null);
  const state=winner(places.map(match=>match[2]))||(/California/i.test(text)?"CA":"");
  const zip=winner(places.map(match=>match[3]));
  // The street above often runs into this line, so only the words right before the state are the city.
  const city=winner(places.map(match=>(match[1]||"").trim()).filter(value=>/[A-Z]{3}/.test(value)));
  // Nobody holds a license before 14, and cards are reissued at least every dozen years: an old date is the birthday.
  const dates=[...all("date"),...all("number"),...votes.text.flatMap(value=>value.split("\n")).filter(line=>/\b\d{8}\b/.test(line))].flatMap(datesIn);
  const age=(date:string)=>(today.getTime()-Date.parse(date))/31_557_600_000;
  const expires=winner(dates.filter(date=>age(date)<0&&age(date)>-13));
  const births=dates.filter(date=>age(date)>=14&&age(date)<110);
  // A California license expires on the holder's birthday, and an under-21 card says "AGE 21 IN 2025".
  const birthday=state==="CA"&&expires?births.filter(date=>date.slice(5)===expires.slice(5)):[];
  const turns21=Number(text.match(/AGE\s*21\W{0,3}[I1]N\s*(20\d{2})/i)?.[1]||0)-21;
  const dated=birthday.length?birthday:births,sameYear=dated.filter(date=>Number(date.slice(0,4))===turns21);
  const dateOfBirth=winner(sameYear.length?sameYear:dated),streets=all("street").map(streetIn),address=streetWinner(streets);
  const numbers=(pattern:RegExp)=>[...all("number"),...votes.text.map(value=>value.toUpperCase())].flatMap(line=>[...line.matchAll(pattern)].map(match=>match[1]));
  const cardNumbers=numbers(/(?<![A-Z\d])([A-Z]\d{7})(?!\d)/g);
  const licenseNumber=winner(cardNumbers)||(state==="CA"?"":winner(numbers(/\b(?:DL|LIC|DLN|NO)\W{0,3}([A-Z]{0,2}\d{6,12})\b/g)));
  const first=winner(all("first").map(nameWords)),last=winner(all("last").map(nameWords));
  const one=(pattern:RegExp)=>winner([...text.matchAll(new RegExp(pattern.source,"gi"))].map(match=>match[1].trim().toUpperCase()));
  const otherFields=([["Sex",one(/\bSEX\W{0,4}([MFX])\b/)],["Hair",one(/\bHAIR\s+([A-Z]{3})\b/)],["Eyes",one(/\bEYES\s+([A-Z]{3})\b/)],
    ["Height",one(/\bHGT\W+(\d'?\W?-?\d{2})/)],["Weight",one(/\bWGT\W+(\d{2,3})\b/)],["Restrictions",one(/\bRSTR\s+([A-Z][A-Z ]+)/)]] as const)
    .flatMap(([label,value])=>value?[{label,value}]:[]);
  const unsure=[...(dateOfBirth&&!sameYear.length&&!agreed(dated)?["dateOfBirth"]:[]),...(licenseNumber&&!agreed(cardNumbers)?["licenseNumber"]:[]),
    ...(address&&!agreed(streets.map(value=>value.split(" ")[0]))?["address"]:[]),...(zip&&!agreed(places.map(match=>match[3]))?["zip"]:[]),
    ...(first&&last&&agreed(all("first").map(nameWords))&&agreed(all("last").map(nameWords))?[]:["fullName"])];
  return {unsure,extraction:cleanDocumentLeadExtraction({documentType:"Driver license",firstName:title(first),lastName:title(last),fullName:title([first,last].filter(Boolean).join(" ")),
    dateOfBirth,address:title(address),city:zip?cityForZip(city,state,zip,cities):title(city),state,zip,
    licenseNumber,licenseState:state,licenseExpiration:expires,otherFields})};
}
