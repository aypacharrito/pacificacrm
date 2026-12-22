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

export function isQuotePractice(prompt:string) {
  return /\b(quot(?:e|es|ing|er)|rate|rat(?:ing|er)|farmers|bristol west|mercury|alta|natgen|national general|cotizar|cotización)\b/i.test(prompt) &&
    /\b(practi[cs]e|rehears\w*|synthetic|test(?:ing)?|simulate|simulation|sandbox|training|train|mock|dummy|invent|fake|make up|made up|prueba|práctica)\b/i.test(prompt);
}

export function practiceAnswer() {
  const rows = practiceMatrix();
  return 'Local quote practice · '+rows.filter(row=>row.passed).length+' of '+rows.length+
    ' worksheet checks passed for a fictional BMW. Each comparison changes one limit or deductible. '+
    routeNote+' No live quote, report request or policy change. Open Home & Auto → Practice to inspect the results.';
}
