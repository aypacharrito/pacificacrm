import type {Metadata} from "next";
import Link from "next/link";
import AccessFrame from "../components/AccessFrame";
import styles from "../login/login.module.css";

export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Workspace access | Pacifica",robots:{index:false,follow:false}};

export default function AccessRequiredPage(){
  return <AccessFrame title="Your workspace needs a plan." intro="You’re signed in, but this account doesn’t have an active plan, a current trial, or access from a workspace owner. Choose a plan with the same email you signed in with, or ask your workspace owner to check your access.">
    <div className={styles.actions}>
      <Link className={styles.primary} href="/#pricing">Choose a plan</Link>
      <Link className={styles.secondary} href="/">Pacifica home</Link>
    </div>
  </AccessFrame>;
}
