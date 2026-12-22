import Icon from "./Icon";

const productionSecrets = "https://dash.cloudflare.com/2d16af4c7e8131e8b99b15d11e06fd1a/workers/services/view/pacificacrm-production/production/settings";

const providers = [
  {name:"Telnyx", secrets:"TELNYX_API_KEY", settings:"Optional: TELNYX_PUBLIC_KEY (checks webhook signatures), TELNYX_WEBHOOK_BASE_URL (only if Pacifica runs on another address)."},
  {name:"OpenAI", secrets:"OPENAI_API_KEY", settings:"Used by hosted AI features when enabled."},
];

export default function ProviderSecretSettings() {
  return <article className="provider-secret-settings" aria-labelledby="provider-secret-heading">
    <h2 id="provider-secret-heading">Provider credentials</h2>
    <p>Manage Telnyx and OpenAI for Pacifica production in Cloudflare.</p>
    <a href={productionSecrets} target="_blank" rel="noopener noreferrer">Open production settings <Icon name="external" size={14} inline/></a>
    <details><summary>Variable names and setup</summary>
      <p>In Variables and Secrets, choose Add. Select Secret for each credential. Use Text for the optional settings.</p>
      <dl>{providers.map(provider=><div key={provider.name}><dt>{provider.name}</dt><dd><code>{provider.secrets}</code><small>{provider.settings}</small></dd></div>)}</dl>
    </details>
  </article>;
}
