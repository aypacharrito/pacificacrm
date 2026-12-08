import Link from "next/link";
import PublicPage from "../components/PublicPage";
import {competitorPricing,crmComparison,comparisonSources} from "../lib/crm-comparison";
export const metadata={title:"Compare CRM features and pricing | Pacifica"};
const status=(value:string)=>value==="available"||value==="setup"?"Listed":value==="planned"?"Planned":"Partial";
export default function Compare(){return <PublicPage><main className="crm-comparison-page">
  <header className="pub-hero"><p className="pub-eyebrow">Compare</p><h1>A clear look at your options.</h1><p>Published plan information, checked October 15, 2026. Compare included users and workflows. Features vary by plan and provider.</p></header>
  <section className="pub-section"><h2>Monthly pricing and users</h2><div className="comparison-scroll"><table><thead><tr><th>CRM</th><th>Monthly plans</th><th>Users</th><th>Details</th></tr></thead><tbody>{competitorPricing.map(c=><tr key={c.name}><th scope="row">{c.name}</th><td>{c.price}</td><td>{c.users}</td><td>{c.note}</td></tr>)}</tbody></table></div></section>
  <section className="pub-section"><h2>The feature checklist</h2><p>Listed means the feature is offered. Connected services and usage charges vary by provider. Partial and planned features are identified separately.</p><div className="comparison-scroll"><table><thead><tr><th>Workflow</th><th>Pacifica</th><th>AgencyZoom</th><th>Better Agency</th><th>HighLevel</th></tr></thead><tbody>{crmComparison.map(r=><tr key={r.feature}><th scope="row">{r.feature}</th><td><b data-status={status(r.pacifica).toLowerCase()}>{status(r.pacifica)}</b><small>{r.detail}</small></td><td>{r.agencyZoom}</td><td>{r.betterAgency}</td><td>{r.highLevel}</td></tr>)}</tbody></table></div></section>
  <section className="pub-section"><h2>Published sources</h2><ul className="pub-sources">{comparisonSources.map(s=><li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.name}</a></li>)}</ul></section>
  <div className="pub-cta"><Link className="pub-btn pub-btn-primary" href="/#pricing">View Pacifica plans</Link></div>
</main></PublicPage>}
