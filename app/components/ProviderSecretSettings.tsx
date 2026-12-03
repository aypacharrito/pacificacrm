const productionSecrets = "https://dash.cloudflare.com/2d16af4c7e8131e8b99b15d11e06fd1a/workers/services/view/onyx-pacificacrm-production/production/settings";

const providers = [
  {name:"Twilio", secrets:"TWILIO_AUTH_TOKEN, TWILIO_API_KEY_SECRET", settings:"TWILIO_ACCOUNT_SID, TWILIO_API_KEY_SID, TWILIO_TWIML_APP_SID, TWILIO_PHONE_NUMBER"},
  {name:"Resend", secrets:"RESEND_API_KEY, RESEND_WEBHOOK_SECRET (inbound webhooks)", settings:"PACIFICA_EMAIL_FROM (verified sender address)"},
  {name:"OpenAI", secrets:"OPENAI_API_KEY", settings:"Used by hosted AI features when enabled."},
];

export default function ProviderSecretSettings() {
  return <article className="provider-secret-settings" aria-labelledby="provider-secret-heading">
    <h2 id="provider-secret-heading">Provider credentials</h2>
    <p>Manage Twilio, Resend, and OpenAI for Pacifica production in Cloudflare.</p>
    <a href={productionSecrets} target="_blank" rel="noopener noreferrer">Open production settings ↗</a>
    <details><summary>Variable names and setup</summary>
      <p>In Variables and Secrets, choose Add. Select Secret for each credential. Use Text for account IDs, phone numbers, and the verified sender address.</p>
      <dl>{providers.map(provider=><div key={provider.name}><dt>{provider.name}</dt><dd><code>{provider.secrets}</code><small>{provider.settings}</small></dd></div>)}</dl>
    </details>
  </article>;
}
