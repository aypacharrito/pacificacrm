import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {runTen} from '../app/lib/cove-ten.ts';
const input=readFileSync(process.argv[2]);
const hash=createHash('sha256').update(input).digest('hex');
const windows=runTen(input.toString('utf8'));
console.log(JSON.stringify({version:1,mode:'historical paper only',hash,units:'USD cents / BTC satoshis',windows}));
