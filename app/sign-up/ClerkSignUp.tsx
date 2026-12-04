"use client";

import {ClerkFailed, ClerkLoading, SignUp, useUser} from "@clerk/nextjs";
import {useEffect} from "react";
import AccessFrame from "../components/AccessFrame";
import {pacificaAuthAppearance} from "../lib/clerk-appearance";
import styles from "../login/login.module.css";

export default function ClerkSignUp({destination = "/dashboard"}: {destination?: "/desktop" | "/dashboard"}) {
  const {isSignedIn} = useUser();
  useEffect(() => { if (isSignedIn) window.location.replace(destination); }, [isSignedIn, destination]);
  const signIn = destination === "/desktop" ? "/login?next=%2Fdesktop" : "/login";
  return <AccessFrame title="Create your account" intro="Set up your Pacifica workspace.">
    <ClerkLoading><p role="status" className={styles.note}>Loading…</p></ClerkLoading>
    <ClerkFailed><p role="alert" className={styles.note}>Sign-up could not load. Check your connection and <a href={destination === "/desktop" ? "/sign-up?next=%2Fdesktop" : "/sign-up"}>try again</a>.</p></ClerkFailed>
    <SignUp routing="hash" signInUrl={signIn} forceRedirectUrl={destination} signInForceRedirectUrl={destination} appearance={pacificaAuthAppearance}/>
  </AccessFrame>;
}
