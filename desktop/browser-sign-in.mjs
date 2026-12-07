import {createHash, randomBytes} from "node:crypto";

// Sign-ins happen in the user's own browser (Edge, Chrome…) instead of inside the app.
// Pacifica sign-in: the app keeps a random verifier, the browser gets only its hash. After the person
// signs in there, the site sends pacifica://signed-in?code=… back to this app, which trades code +
// verifier for a one-time Clerk ticket and opens the workspace. Codes expire in two minutes.
export const protocol = "pacifica";
const verifierLife = 15 * 60_000;

export function createBrowserSignIn({appOrigin, shell, fetch: request = fetch, getWindow, showMain, waitPage}) {
  let pending = null; // {verifier, at}
  let inApp = false;  // the person chose "Sign in here instead" until a workspace page loads
  let signedInBefore = false;

  const isAppPage = url => { try { return new URL(url).origin === appOrigin; } catch { return false; } };
  const isLoginPage = url => {
    if (!isAppPage(url)) return false;
    const {pathname, searchParams} = new URL(url);
    return (pathname === "/login" || pathname === "/sign-in") && searchParams.get("desktop") !== "inapp";
  };
  function wait(state, message = "") {
    const window = getWindow();
    if (window && !window.isDestroyed()) void window.loadFile(waitPage, {query: {state, origin: appOrigin, message}}).catch(() => {});
  }
  async function openBrowser() {
    const verifier = randomBytes(32).toString("base64url");
    pending = {verifier, at: Date.now()};
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    await shell.openExternal(appOrigin + "/desktop/sign-in?challenge=" + challenge);
  }

  return {
    // Called for main-window navigations and redirects. Returns true when it took over.
    intercept(url) {
      if (!isLoginPage(url)) {
        if (isAppPage(url) && new URL(url).searchParams.get("desktop") === "inapp") inApp = true;
        return false;
      }
      if (inApp) return false;
      const explicit = new URL(url).searchParams.get("desktop") === "browser";
      if (explicit || !signedInBefore) { void openBrowser().catch(() => wait("error", "Your browser could not be opened.")); wait("browser"); }
      else wait("ready");
      return true;
    },
    loaded(url) {
      if (isAppPage(url) && new URL(url).pathname.startsWith("/dashboard")) { signedInBefore = true; inApp = false; }
    },
    // pacifica://signed-in?code=… from the browser (via second-instance argv or open-url).
    async handleUrl(raw) {
      let url;
      try { url = new URL(raw); } catch { return false; }
      if (url.protocol !== protocol + ":") return false;
      showMain();
      const code = url.searchParams.get("code") || "";
      if (url.hostname !== "signed-in" || !/^[A-Za-z0-9_-]{43}$/.test(code)) return true;
      if (!pending || Date.now() - pending.at > verifierLife) { wait("ready", "That sign-in was started somewhere else or expired. Sign in again."); return true; }
      const {verifier} = pending;
      pending = null;
      wait("finishing");
      try {
        const response = await request(appOrigin + "/api/desktop/sign-in", {
          method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({code, verifier}),
          cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || typeof body.ticket !== "string") throw new Error(typeof body.error === "string" ? body.error : "Sign-in could not finish.");
        const window = getWindow();
        if (window && !window.isDestroyed()) await window.loadURL(appOrigin + "/desktop/ticket#t=" + encodeURIComponent(body.ticket));
      } catch (error) {
        wait("ready", error instanceof Error ? error.message.slice(0, 200) : "Sign-in could not finish.");
      }
      return true;
    },
    // Integration sign-ins (Google, Microsoft) started from the app open the same Pacifica page in the browser.
    async openInBrowser(url) {
      if (!isAppPage(url) || !new URL(url).pathname.startsWith("/dashboard")) return false;
      await shell.openExternal(url);
      return true;
    },
  };
}

export const protocolUrlFrom = argv => argv.find(value => typeof value === "string" && value.toLowerCase().startsWith(protocol + "://"));
