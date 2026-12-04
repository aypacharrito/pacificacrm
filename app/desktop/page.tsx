import type {Metadata} from "next";
import Link from "next/link";
import AccessFrame from "../components/AccessFrame";
import {requirePacificaWorkspacePage} from "../lib/clerk-access";
import styles from "../login/login.module.css";

export const metadata: Metadata = {title:"Download for Windows | Pacifica"};

export default async function DesktopDownloadPage() {
  await requirePacificaWorkspacePage("/desktop");
  return <AccessFrame title="Pacifica for Windows" intro="Open your agency workspace in its own window. Your contacts, conversations and appointments follow your account.">
    <a className={styles.primary} href="/api/desktop/download?platform=windows">Download the Windows installer</a>
    <ul className={styles.features}>
      <li>Run the installer, then open Pacifica from the Start menu and sign in.</li>
      <li>Keep native call controls in reach while you work in other windows.</li>
      <li>Pacifica checks for updates at launch. Use the update control to restart after your call and wrap-up are complete.</li>
    </ul>
    <p className={styles.note}>With a compatible local Qwen model installed, choose <strong>Fix grammar on this PC</strong> in a draft. You can review or discard its suggestion before applying it.</p>
    <Link className={styles.link} href="/dashboard">Continue in the browser</Link>
  </AccessFrame>;
}
