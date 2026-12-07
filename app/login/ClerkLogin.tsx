"use client";

import {ClerkFailed, ClerkLoading, SignIn, useUser} from "@clerk/nextjs";
import {useEffect} from "react";
import AccessFrame from "../components/AccessFrame";
import styles from "./login.module.css";
import {pacificaAuthAppearance} from "../lib/clerk-appearance";

export default function ClerkLogin({destination = "/dashboard"}: {destination?: "/desktop" | "/dashboard" | `/desktop/sign-in?challenge=${string}`}) {
  const {isSignedIn} = useUser();
  useEffect(() => { if (isSignedIn) window.location.replace(destination); }, [isSignedIn, destination]);
  return <AccessFrame title="Sign in to Pacifica" intro={destination === "/desktop" ? "Continue to your Windows app download." : destination.startsWith("/desktop/sign-in") ? "Sign in here and Pacifica for Windows opens signed in." : "Open your agency workspace."}>
    <ClerkLoading><p role="status" className={styles.note}>Loading sign-in…</p></ClerkLoading>
    <ClerkFailed><p role="alert" className={styles.note}>Sign-in could not load. Check your connection and <a href={destination === "/desktop" ? "/login?next=%2Fdesktop" : "/login"}>try again</a>.</p></ClerkFailed>
    <SignIn routing="hash" signUpUrl={destination === "/desktop" ? "/sign-up?next=%2Fdesktop" : "/sign-up"} forceRedirectUrl={destination} signUpForceRedirectUrl={destination} appearance={pacificaAuthAppearance}/>
  </AccessFrame>;
}
