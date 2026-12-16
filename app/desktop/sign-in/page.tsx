import type {Metadata} from "next";
import {auth} from "@clerk/nextjs/server";
import {redirect} from "next/navigation";
import AccessFrame from "../../components/AccessFrame";
import {challengePattern} from "../../lib/desktop-handoff";
import OpenApp from "./OpenApp";
import styles from "../../login/login.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {title: "Sign in to the Pacifica app"};

export default async function DesktopSignIn({searchParams}: {searchParams: Promise<{challenge?: string | string[]}>}) {
  const challenge = String((await searchParams)?.challenge || "");
  if (!challengePattern.test(challenge)) return <AccessFrame title="This sign-in link is incomplete" intro="Open the Pacifica app and choose Sign in again."><p className={styles.note}>Nothing was changed.</p></AccessFrame>;
  const {userId} = await auth();
  if (!userId) redirect("/login?next=" + encodeURIComponent("/desktop/sign-in?challenge=" + challenge));
  return <AccessFrame title="Sign in to the Pacifica app?" intro="The Pacifica app on this PC asked to use the account you're signed in with here.">
    <OpenApp challenge={challenge}/>
  </AccessFrame>;
}
