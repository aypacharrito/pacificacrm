/** Platform-wide switches only the platform owner can change. Miner and Industry Tools start off; Trading, Arbitrage,
 * Vyra and Finance were already in the sidebar before they had switches, so they stay on until the owner turns them off. */
export type PlatformFeatures={miner:boolean;industryTools:boolean;trading:boolean;arbitrage:boolean;vyra:boolean;finance:boolean};
export const defaultPlatformFeatures:PlatformFeatures={miner:false,industryTools:false,trading:true,arbitrage:true,vyra:true,finance:true};
export const platformFeatureKeys=['miner','industryTools','trading','arbitrage','vyra','finance'] as const;
/** Switches that start on; a save from an older app that leaves them out keeps their saved value. */
export const onByDefaultKeys=['trading','arbitrage','vyra','finance'] as const;
export function cleanPlatformFeatures(value:unknown):PlatformFeatures{const v=value&&typeof value==='object'?value as Record<string,unknown>:{};return {miner:v.miner===true,industryTools:v.industryTools===true,trading:v.trading!==false,arbitrage:v.arbitrage!==false,vyra:v.vyra!==false,finance:v.finance!==false}}
/** Sidebar tab id → the switch that controls it. Tabs not listed here have no switch. */
const tabSwitch:Record<string,keyof PlatformFeatures>={miner:'miner',quotes:'industryTools',trading:'trading',arbitrage:'arbitrage',vyra:'vyra',finance:'finance'};
/** The sidebar tabs whose switch is on. */
export function switchedOnTabs(features:Partial<PlatformFeatures>):string[]{return Object.keys(tabSwitch).filter(id=>platformToolOn(id,features,true))}
/** Whether a tab may show and open. Miner is also only ever for the platform owner. */
export function platformToolOn(id:string,features:Partial<PlatformFeatures>,isPlatformOwner:boolean):boolean{const key=tabSwitch[id];if(!key)return true;if(key==='miner'&&!isPlatformOwner)return false;return (onByDefaultKeys as readonly string[]).includes(key)?features[key]!==false:features[key]===true}
