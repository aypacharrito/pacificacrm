import InboundLanding,{inboundMetadata} from "../InboundLanding";

type Props={params:Promise<{slug:string}>};
export const dynamic="force-dynamic";
export async function generateMetadata({params}:Props){return inboundMetadata((await params).slug,"en")}
export default async function InboundPageEnglish({params}:Props){return <InboundLanding slug={(await params).slug} language="en"/>}
