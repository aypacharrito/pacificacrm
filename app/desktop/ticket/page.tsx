import type {Metadata} from "next";
import Ticket from "./Ticket";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {title: "Signing in | Pacifica", referrer: "no-referrer"};

export default function DesktopTicketPage() {
  return <Ticket/>;
}
