/** E.164 for US/Canada numbers typed in any format; other digits get a leading +. Empty when there are none. */
export function normalizePhone(value:string){
  const digits=value.replace(/\D/g,"");
  if(!digits)return "";
  return `+${digits.length===10?`1${digits}`:digits}`;
}
