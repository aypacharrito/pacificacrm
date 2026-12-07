import type {Metadata} from "next";
import {auth} from "@clerk/nextjs/server";
import {redirect} from "next/navigation";
import AccessFrame from "../../components/AccessFrame";
import {challengePattern, mintHandoff} from "../../lib/desktop-handoff";
import OpenApp from "./OpenApp";
import styles from "../../login/login.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {title: "Sign in to the Pacifica app"};

export default async function DesktopSignIn({searchParams}: {searchParams: Promise<{challenge?: string | string[]}>}) {
  const challenge = String((await searchParams)?.challenge || "");
  if (!challengePattern.test(challenge)) return <AccessFrame title="This sign-in link is incomplete" intro="Open the Pacifica app and choose Sign in again."><p className={styles.note}>Nothing was changed.</p></AccessFrame>;
  const {userId} = await auth();
  if (!userId) redirect("/login?next=" + encodeURIComponent("/desktop/sign-in?challenge=" + challenge));
  const code = await mintHandoff(userId, challenge);
  return <AccessFrame title="You're signed in" intro="Pacifica is opening on this PC. If your browser asks, choose Open Pacifica.">
    <OpenApp href={"pacifica://signed-in?code=" + code}/>
    <p className={styles.note}>You can close this tab once the app opens. This link works once and expires in two minutes.</p>
  </AccessFrame>;
}
