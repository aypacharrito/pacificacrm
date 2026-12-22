import {coverageChoices, newWorksheet, worksheetFields} from './auto-worksheet';
import {practiceDefaults,studyYears} from './quote-study';
import {lessonFromSteps, recipeFor, fillPlan} from '../../desktop/quote-planning.mjs';

// Access paths, not proof of an appointment. Keep separate recipes even on shared Alta pages.
export const quoteRoutes = [
  {name:'Alta', programs:[{id:'farmers', name:'Farmers', via:'eAgent → Apex → Alta'}, {id:'bristol-west', name:'Bristol West', via:'eAgent → Apex → Alta'}]},
  {name:'Mercury', programs:[{id:'mercury', name:'Mercury', via:'AgentCenter'}]},
  {name:'National General', programs:[{id:'national-general', name:'National General', via:'NatGen Agency'}]},
] as const;
export const practicePrograms = quoteRoutes.flatMap(route => route.programs.map(p=>({...p, route:route.name})));
export const routeNote = 'Alta connects Farmers and Bristol West. Use one Alta tab and verify the program shown. Mercury uses AgentCenter. National General opens directly at natgenagency.com. Verify access for the exact program before rating.';
export const practiceKeys = ['bodilyInjury','propertyDamage','uninsuredInjury','comprehensive','collision'] as const;
type Key = typeof practiceKeys[number];
type Limits = Record<Key,string>;
export const practiceLabels:Record<Key,string> = {bodilyInjury:'Bodily injury',propertyDamage:'Property damage',
  uninsuredInjury:'Uninsured bodily injury',comprehensive:'Comprehensive',collision:'Collision'};
const base:Limits = {bodilyInjury:coverageChoices.bodilyInjury[2],propertyDamage:'$50,000',
  uninsuredInjury:coverageChoices.bodilyInjury[2],comprehensive:'$500',collision:'$500'};
export const scenarios = [
  {name:'Baseline', limits:base},
  {name:'Bodily injury', limits:{...base,bodilyInjury:coverageChoices.bodilyInjury[3]}},
  {name:'Property damage', limits:{...base,propertyDamage:'$100,000'}},
  {name:'Uninsured injury', limits:{...base,uninsuredInjury:coverageChoices.bodilyInjury[1]}},
  {name:'Comprehensive', limits:{...base,comprehensive:'$250'}},
  {name:'Collision', limits:{...base,collision:'$1,000'}},
];

// No parameter accepts a person, live worksheet, URL, or portal selector. This function has no transport.
export function practicePlan(programId:string, scenarioIndex:number) {
  const program = practicePrograms.find(p=>p.id===programId);
  const scenario = scenarios[scenarioIndex];
  if (!program || !Number.isInteger(scenarioIndex) || !scenario) throw Error('Unknown practice case');
  const page = 'practice.invalid/' + program.route;
  const driver = worksheetFields({...newWorksheet(), name:'Example Driver', ...practiceDefaults,
    state:'CA', yearsLicensed:studyYears[0], ...base});
  const steps = practiceKeys.map(key=>({page,kind:'select',selector:'#'+key,label:practiceLabels[key],value:base[key]}));
  const lesson = lessonFromSteps({carrier:program.id, steps, client:driver, source:'practice'});
  const recipe = recipeFor([lesson], program.id);
  const worksheet = worksheetFields({...driver,...scenario.limits});
  const plan = fillPlan(recipe,page,worksheet);
  const checked = practiceKeys.map(key=>{
    const fields = plan.fields.filter((f:{selector:string})=>f.selector==='#'+key);
    return {key, expected:worksheet[key], actual:fields[0]?.value || '', matched:fields.length===1 &&
      fields[0].key===key && fields[0].value===worksheet[key],changed:worksheet[key]!==base[key]};
  });
  return {program, scenario:scenario.name, checked, passed:plan.known && !plan.advance &&
    plan.fields.length===practiceKeys.length && checked.every(r=>r.matched), stage:'practice' as const};
}

export function practiceMatrix() {
  return practicePrograms.flatMap(p=>scenarios.map((_,index)=>practicePlan(p.id,index)));
}

// Only a bare practice command stays local. Anything that names a person, a car or another task ("email Ana about the
// training and her quote", "run a test quote for Ana Ruiz") goes to Cove as usual.
const PRACTICE_WORDS = new Set(('a an all and auto car carrier carriers check checks coverage comparisons cove do for hey in let lets limits local me my new of on open ' +
  'our please process run running several show some start the with bristol west mercury farmers alta natgen national general bmw home ' +
  'un una de cotización cotizar prueba práctica').split(' '));
const QUOTE_WORD = /^(?:quot(?:e|es|ing|er)|rate|rating|rater|cotizar|cotización)$/;
const PRACTICE_WORD = /^(?:practi[cs](?:e|ing)|rehears\w*|synthetic|test(?:ing)?|simulat(?:e|ion)|sandbox|train(?:ing)?|mock|dummy|fake|prueba|práctica)$/;
export function isQuotePractice(prompt:string) {
  const words = prompt.toLowerCase().replace(/[’']/g,'').match(/[\p{L}\p{N}]+/gu) || [];
  return words.some(word=>QUOTE_WORD.test(word)) && words.some(word=>PRACTICE_WORD.test(word)) &&
    words.every(word=>QUOTE_WORD.test(word) || PRACTICE_WORD.test(word) || PRACTICE_WORDS.has(word));
}

export function practiceAnswer() {
  const rows = practiceMatrix();
  return 'Local quote practice · '+rows.filter(row=>row.passed).length+' of '+rows.length+
    ' worksheet checks passed for a fictional BMW. Each comparison changes one limit or deductible. '+
    routeNote+' No live quote, report request or policy change. Open Home & Auto → Practice to inspect the results.';
}
