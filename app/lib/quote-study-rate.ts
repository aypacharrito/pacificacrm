import {worksheetFields} from './auto-worksheet';
import {rateWorksheet} from './auto-rater';
import {studyCases} from './quote-study';

// These rows are generated locally. No import path from a customer worksheet.
export function rateStudy(){
  return studyCases().map(row=>{
    const fields=worksheetFields({...row.fields,name:'Example Driver',state:'CA',zip:'90012'});
    const rated=rateWorksheet(fields);
    const gaps=rated.lines.filter(line=>line.premium===null).map(line=>line.label);
    return {...row,gaps,estimate:gaps.length?null:rated.total};
  });
}
