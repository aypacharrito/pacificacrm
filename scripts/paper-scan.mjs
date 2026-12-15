// node --import tsx scripts/paper-scan.mjs [feePercentPerLeg slippagePercentPerLeg]
import {scanBooks} from '../app/lib/paper-scan.ts';
const [fee='0.4',slip='0.05']=process.argv.slice(2);
try {
  if(![fee,slip].every(s=>/^\d+(\.\d+)?$/.test(s)))throw Error('Invalid percentage.');
  const scan=await scanBooks(Number(fee),Number(slip));
  console.log(JSON.stringify({mode:'Paper only. Illustrative costs unless independently verified.',
    collected:new Date(scan.at).toISOString(),...scan},null,2));
} catch(e) {
  console.error(e.message);
  process.exitCode=1;
}
