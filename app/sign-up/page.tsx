import type {Metadata} from "next";
import {redirect} from "next/navigation";
import {isClerkConfigured} from "../lib/clerk-config";
import ClerkSignUp from "./ClerkSignUp";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {title: "Create your account | Pacifica"};

/** Pacifica's own sign-up page, so "Sign up" no longer opens Clerk's hosted page. */
export default async function SignUpPage({searchParams}: {searchParams: Promise<{next?: string | string[]}>}) {
  const destination = (await searchParams)?.next === "/desktop" ? "/desktop" : "/dashboard";
  if (!isClerkConfigured()) redirect(destination === "/desktop" ? "/login?next=%2Fdesktop" : "/login");
  return <ClerkSignUp destination={destination}/>;
}
