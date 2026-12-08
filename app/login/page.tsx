import type {Metadata} from "next";
import Link from "next/link";
import {isHostedRuntime} from "../lib/hosted-runtime";
import {chatGPTSignInPath, getChatGPTUser} from "../chatgpt-auth";
import {isClerkConfigured} from "../lib/clerk-config";
import AccessFrame from "../components/AccessFrame";
import ClerkLogin from "./ClerkLogin";
import styles from "./login.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {title:"Sign in | Pacifica"};

export default async function LoginPage({searchParams}: {searchParams: Promise<{next?: string | string[]}>}) {
  const next = (await searchParams)?.next;
  // The Windows app's browser sign-in comes back here with its one-time challenge.
  if (typeof next === "string" && /^\/desktop\/sign-in\?challenge=[A-Za-z0-9_-]{43}$/.test(next) && isClerkConfigured())
    return <ClerkLogin destination={next as `/desktop/sign-in?challenge=${string}`}/>;
  const destination = next === "/desktop" ? "/desktop" : "/dashboard";
  if (isClerkConfigured()) return <ClerkLogin destination={destination}/>;
  if (isHostedRuntime()) return <AccessFrame title="Sign-in is unavailable" intro="Please try again shortly. Your workspace requires a secure sign-in.">
    <Link className={styles.link} href={destination === "/desktop" ? "/login?next=%2Fdesktop" : "/login"}>Try again</Link>
  </AccessFrame>;
  const user = await getChatGPTUser();
  return <AccessFrame title={user ? "Welcome back" : "Sign in to Pacifica"} intro={destination === "/desktop" ? "Continue to your Windows app download." : "Open your agency workspace."}>
    <a className={styles.primary} href={user ? destination : chatGPTSignInPath(destination)}>{user ? "Continue" : "Sign in"}</a>
  </AccessFrame>;
}
