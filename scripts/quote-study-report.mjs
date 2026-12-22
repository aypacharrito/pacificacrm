// node --import tsx scripts/quote-study-report.mjs <synthetic receipt> <output directory>
import {build} from 'esbuild';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {rateStudy} from '../app/lib/quote-study-rate.ts';

const [, ,source,directory]=process.argv;
const report=JSON.parse(readFileSync(source,'utf8').replace(/^\uFEFF/,''));
const rows=rateStudy();
assert.equal(report.liveQuotes,0);
assert.equal(report.externalActions,0);
assert.equal(report.replays,rows.length*2);
assert.equal(report.cases.length,rows.length);
assert.equal(report.checksPerForm,12);
assert.equal(report.conflictingAnswersStopped,2);
assert.equal(report.lessons.length,2);
for(const [i,row] of rows.entries()){
  const item=report.cases[i];
  assert.deepEqual(item.fields,row.fields);
  assert.equal(item.estimate,row.estimate);
  assert.deepEqual(item.layouts,['mercury','national-general']);
}
// Only the locally generated cases and verified counts go into the report.
const header=['Practice comparison','Option',...Object.keys(rows[0].fields),'Historical estimate USD','Unavailable options','Rate book','ZIP','Vehicle symbols'];
const quote=x=>'"'+String(x??'').replaceAll('"','""')+'"';
const records=rows.map(r=>[r.group,r.title,...Object.values(r.fields),r.estimate?.toFixed(2),r.gaps.join(' / '),'Coast National CA 23-763','90012','Estimated']);
writeFileSync(resolve(directory,'Cove-Quote-Lab.csv'),'\uFEFF'+[header,...records].map(r=>r.map(quote).join(',')).join('\r\n')+'\r\n');
const {outputFiles}=await build({
  stdin:{contents:`import {createRoot} from 'react-dom/client';
    import Study from './app/components/QuoteStudy';
    createRoot(document.getElementById('study')).render(<Study initial={${JSON.stringify(rows)}}/>);`,
    resolveDir:process.cwd(),loader:'tsx'},
  outfile:'lab.js',platform:'browser',jsx:'automatic',bundle:true,write:false,minify:true,
  define:{'process.env.NODE_ENV':'"production"'}
});
const css=outputFiles.find(f=>f.path.endsWith('.css')).text;
const js=outputFiles.find(f=>f.path.endsWith('.js')).text.replaceAll('</script','<\\/script');
writeFileSync(resolve(directory,'Cove-Quote-Lab.html'),`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Pacifica · BMW quote practice</title>
<style>*{box-sizing:border-box}body{margin:0;background:#f1f5f7;color:#152f40;font:15px/1.45 'Segoe UI',sans-serif}
main{width:min(912px,95%);margin:clamp(16px,4vh,48px) auto}nav{display:flex;justify-content:space-between;align-items:center;margin:0 6px 16px;color:#32606b}
nav b{letter-spacing:2.4px;color:#145263}nav span{font-size:13px}
aside{padding:clamp(16px,3vw,28px);background:#0c384a;color:#eefafa;border-radius:20px;margin:0 0 16px}
h1{font-size:clamp(25px,3.7vw,36px);letter-spacing:-.035em;margin:0 0 4px}aside p{margin:0;color:#c3dbe3;max-width:78ch;line-height:1.55}
aside div{display:flex;gap:10px 36px;flex-wrap:wrap;border-top:1px solid #346075;padding-top:12px;margin-top:18px;font-size:14px}
aside strong{font-size:20px;font-weight:600;padding-right:5px;color:#90ecce}
section{box-shadow:0 10px 28px #2437540a}${css}
@media print{body{background:white}aside{background:white;color:#15334c;border:1px solid #ddd}aside p,aside strong{color:inherit}main{margin:auto}}</style></head>
<body><main><nav><b>PACIFICA</b><span>Cove &nbsp; / &nbsp; Home &amp; Auto</span></nav>
<aside><h1>BMW quote practice</h1><p>Cove filled two simulated forms for Mercury and National General. No information was sent to a carrier. All amounts below come from one historical practice rate book.</p>
<div><span><strong>${report.replays}</strong> form runs</span><span><strong>${report.replays*report.checksPerForm}</strong> fields checked</span><span><strong>2 of 2</strong> conflicts stopped</span><span><strong>0</strong> live quotes</span></div></aside>
<div id="study"></div><noscript>Open the companion CSV to see every practice row.</noscript></main><script>${js}</script></body></html>`);
console.log('Verified '+rows.length+' scenarios, '+rows.filter(r=>r.estimate!==null).length+' complete estimates.');
