"use client";

import Link from "next/link";
import type {ReactNode} from "react";
import { UserButton, useClerk, useUser } from "@clerk/nextjs";

export default function ClerkNavAuth({signedOut}: {signedOut:ReactNode}){
  const {isLoaded,isSignedIn}=useUser();
  const {signOut}=useClerk();
  if(!isLoaded || !isSignedIn)return <>{signedOut}</>;
  return <><UserButton/><Link href="/dashboard">Open CRM</Link><button className="nav-logout" onClick={()=>void signOut({redirectUrl:"/"})}>Log out</button></>;
}
