/** Platform-wide switches only the platform owner can change. Miner and Industry Tools start off; Trading and
 * Arbitrage were already in the sidebar before they had switches, so they stay on until the owner turns them off. */
export type PlatformFeatures={miner:boolean;industryTools:boolean;trading:boolean;arbitrage:boolean};
export const defaultPlatformFeatures:PlatformFeatures={miner:false,industryTools:false,trading:true,arbitrage:true};
export const platformFeatureKeys=['miner','industryTools','trading','arbitrage'] as const;
export function cleanPlatformFeatures(value:unknown):PlatformFeatures{const v=value&&typeof value==='object'?value as Record<string,unknown>:{};return {miner:v.miner===true,industryTools:v.industryTools===true,trading:v.trading!==false,arbitrage:v.arbitrage!==false}}
