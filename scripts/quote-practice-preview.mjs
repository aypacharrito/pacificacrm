// Build one offline preview of the shipped Quoter component. No CRM connection or local data.
import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {writeFileSync} from 'node:fs';
const file=process.argv[2];
if(!file) throw Error('Expected an output HTML path');
const estimates=JSON.parse(execFileSync(process.execPath,['--import','tsx','scripts/quote-practice-rate.mjs'],{encoding:'utf8'}));
const money=n=>n.toLocaleString('en-US',{style:'currency',currency:'USD'});
const base=estimates.rows[0];
const labels={bodilyInjury:'Bodily injury',propertyDamage:'Property damage',uninsuredInjury:'Uninsured injury',comprehensive:'Comprehensive',collision:'Collision'};
const comparison=estimates.rows.map(row=>{
  const k=Object.keys(row.limits).find(key=>base.limits[key]!==row.limits[key]);
  const delta=Math.round((row.total-base.total)*100)/100;
  return '<li><div><b>'+row.name+'</b><small>'+(k?base.limits[k]+' → '+row.limits[k]:'Starting worksheet')+'</small></div><div><b>'+money(row.total)+'</b><small>'+(delta?(delta<0?'−':'+')+money(Math.abs(delta)):'6 months')+'</small></div></li>';
}).join('');
const summary=Object.entries(base.limits).map(([k,value])=>labels[k]+' '+value).join(' · ');
const {outputFiles}=await build({
  stdin:{contents:`import React from 'react';
    import {createRoot} from 'react-dom/client';
    import QuotePractice from './app/components/QuotePractice';
    createRoot(document.getElementById('practice')).render(<QuotePractice/>);`,
    resolveDir:process.cwd(),loader:'tsx'},
  outfile:'offline.js',platform:'browser',jsx:'automatic',bundle:true,write:false,minify:true,
  define:{'process.env.NODE_ENV':'"production"'}
});
const css=outputFiles.find(f=>f.path.endsWith('.css')).text;
const js=outputFiles.find(f=>f.path.endsWith('.js')).text.replaceAll('</script','<\\/script');
writeFileSync(resolve(file),`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Pacifica · Cove quote practice</title>
<style>*{box-sizing:border-box}body{margin:0;background:#edf3f8;color:#1a304a;font-family:'Segoe UI',sans-serif}main{width:min(820px,96%);margin:5vh auto}
nav{padding:0 10px 20px;display:flex;gap:10px;align-items:center;font-size:15px}nav b{letter-spacing:2px}nav span{color:#536a81}
nav svg{width:36px;height:30px;stroke:#007ba3;fill:none;stroke-width:3.5;stroke-linecap:round}
.est{margin:24px 0;padding:clamp(16px,4vw,28px);background:white;border-radius:18px;font-variant-numeric:tabular-nums}
.est h2{font-size:20px;margin:0}.est p,.est small{color:#4b6376;line-height:1.48}.est p{font-size:14px}.est ul{padding:0}
.est li{display:flex;justify-content:space-between;gap:14px;padding:12px 2px;border-top:1px solid #dee9ef;font-size:15px}
.est li div:last-child{text-align:right;flex-shrink:0}.est small{display:block;margin-top:3px}.est summary{cursor:pointer;color:#006482}
section{box-shadow:0 15px 70px rgba(16,38,65,.06)}${css}</style></head>
<body><main><nav><svg viewBox="0 0 46 32" aria-hidden="true"><path d="M3 25C13 25 14 4 29 5C39 5 42 15 34 18C29 20 24 16 29 12M13 28C22 20 24 31 42 21"/></svg>
<b>PACIFICA</b><span> / Cove / Home &amp; Auto</span></nav><div id="practice"></div>
<section class="est" aria-label="Local rate book">
<h2>Pacifica rate book · Bristol West</h2>
<p>Six synthetic estimates for the same fictional BMW. The vehicle symbols are estimated. These numbers stay fixed when you switch the program above. No live premiums were requested.</p>
<ul>${comparison}</ul>
<details><summary>Baseline and assumptions</summary><p>${summary}</p>
<p>ZIP 90012 · Sedan · 9,000 miles per year · Three miles one way to work · Single · Licensed 5 years · 0 points · Medical payments and towing not requested.</p>
<p>${base.notes.join(' ')}</p></details></section></main><script>${js}</script></body></html>`);
