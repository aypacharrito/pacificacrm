"use client";

import {ClerkFailed, ClerkLoading, SignIn, useUser} from "@clerk/nextjs";
import {useEffect} from "react";
import AccessFrame from "../components/AccessFrame";
import styles from "./login.module.css";

export default function ClerkLogin({destination = "/dashboard"}: {destination?: "/desktop" | "/dashboard"}) {
  const {isSignedIn} = useUser();
  useEffect(() => { if (isSignedIn) window.location.replace(destination); }, [isSignedIn, destination]);
  return <AccessFrame title="Sign in to Pacifica" intro={destination === "/desktop" ? "Continue to your Windows app download." : "Open your agency workspace."}>
    <ClerkLoading><p role="status" className={styles.note}>Loading sign-in…</p></ClerkLoading>
    <ClerkFailed><p role="alert" className={styles.note}>Sign-in could not load. Check your connection and <a href={destination === "/desktop" ? "/login?next=%2Fdesktop" : "/login"}>try again</a>.</p></ClerkFailed>
    <SignIn routing="hash" forceRedirectUrl={destination} signUpForceRedirectUrl={destination} appearance={{
      variables: {colorPrimary:"var(--link)",colorPrimaryForeground:"var(--base)",colorBackground:"var(--surface)",colorForeground:"var(--ink)",colorMutedForeground:"var(--muted)",colorInput:"var(--control)",colorInputForeground:"var(--ink)",borderRadius:"12px",fontFamily:"Inter, system-ui, sans-serif"},
      elements: {rootBox:{width:"100%",maxWidth:"100%"},cardBox:{width:"100%",boxShadow:"none",background:"transparent"},card:{width:"100%",boxShadow:"none",border:0,padding:0,background:"transparent"},headerTitle:{display:"none"},headerSubtitle:{display:"none"},socialButtonsBlockButton:{minHeight:"48px",color:"var(--ink)",border:0,boxShadow:"none",borderRadius:"999px",background:"var(--control)"},formFieldLabel:{color:"var(--ink)"},formFieldInput:{minHeight:"48px",background:"var(--control)",color:"var(--ink)",border:0,boxShadow:"none",borderRadius:"12px"},formButtonPrimary:{minHeight:"48px",borderRadius:"999px",boxShadow:"none",textTransform:"none"},footer:{background:"transparent"}}
    }}/>
  </AccessFrame>;
}
