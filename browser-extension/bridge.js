/* Runs only on Pacifica pages. Lets Cove on the page talk to the extension with window.postMessage, and tells the page
 * the extension is installed. Messages from any other window or origin are ignored. */
(() => {
  const allowed = [/^https:\/\/([a-z0-9-]+\.)*pacificacrm\.com$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
  if (!allowed.some(pattern => pattern.test(location.origin))) return;
  document.documentElement.dataset.pacificaExtension = chrome.runtime.getManifest().version;
  window.addEventListener('message', event => {
    if (event.source !== window || event.origin !== location.origin) return;
    const message = event.data;
    if (!message || message.source !== 'pacifica-page' || typeof message.id !== 'string') return;
    chrome.runtime.sendMessage(message.body, reply => {
      const error = chrome.runtime.lastError?.message;
      window.postMessage({source: 'pacifica-extension', id: message.id, body: error ? {error: 'The Pacifica extension didn’t answer. Reload this page.'} : reply}, location.origin);
    });
  });
})();
