export const STAGES = [
  {key:"proposed", label:"Proposta (PLOA)", definition:"Valor proposto pelo Executivo."},
  {key:"congress_approved", label:"Autógrafo do Congresso", definition:"Valor aprovado pelo Congresso antes da sanção."},
  {key:"approved", label:"Dotação inicial (LOA)", definition:"Valor fixado na lei orçamentária inicial."},
  {key:"authorized", label:"Dotação autorizada", definition:"Dotação atualizada com as alterações orçamentárias."},
  {key:"committed", label:"Empenhado", definition:"Despesa com compromisso orçamentário registrado."},
  {key:"liquidated", label:"Liquidado", definition:"Despesa cujo direito do credor foi verificado."},
  {key:"paid", label:"Pago", definition:"Despesa cujo pagamento foi registrado."},
] as const;
export type Stage = typeof STAGES[number]["key"];
export type Money = string | null;
export type Amounts = Record<Stage,Money>;
export const STATES = {
  AC:"Acre", AL:"Alagoas", AP:"Amapá", AM:"Amazonas", BA:"Bahia", CE:"Ceará", DF:"Distrito Federal",
  ES:"Espírito Santo", GO:"Goiás", MA:"Maranhão", MT:"Mato Grosso", MS:"Mato Grosso do Sul", MG:"Minas Gerais",
  PA:"Pará", PB:"Paraíba", PR:"Paraná", PE:"Pernambuco", PI:"Piauí", RJ:"Rio de Janeiro", RN:"Rio Grande do Norte",
  RS:"Rio Grande do Sul", RO:"Rondônia", RR:"Roraima", SC:"Santa Catarina", SP:"São Paulo", SE:"Sergipe", TO:"Tocantins",
} as const;
export type UF = keyof typeof STATES;
export const REGIONS = [
  {name:"Norte", states:["AC","AP","AM","PA","RO","RR","TO"]},
  {name:"Nordeste", states:["AL","BA","CE","MA","PB","PE","PI","RN","SE"]},
  {name:"Centro-Oeste", states:["DF","GO","MT","MS"]},
  {name:"Sudeste", states:["ES","MG","RJ","SP"]},
  {name:"Sul", states:["PR","RS","SC"]},
] as const satisfies readonly {name:string;states:readonly UF[]}[];
export const isUF = (s:string):s is UF => Object.hasOwn(STATES,s);
const decimal=/^-?\d{1,24}(?:\.\d{1,2})?$/;
export function isMoney(value:unknown):value is Money {return value===null || typeof value==="string" && decimal.test(value);}
export function parseCents(value:Money):bigint|null {
  if(value===null || !decimal.test(value)) return null;
  const negative=value.startsWith("-");
  const [integer="0",fraction=""]=value.replace(/^-/,"").split(".");
  const cents=BigInt(integer)*100n+BigInt(fraction.padEnd(2,"0"));
  return negative ? -cents : cents;
}
const number=new Intl.NumberFormat("pt-BR",{maximumFractionDigits:0});
export function formatBRL(value:Money) {
  const cents=parseCents(value);
  if(cents===null) return "Não disponível";
  const absolute=cents<0n?-cents:cents;
  return (cents<0n?"-":"")+"R$ "+number.format(absolute/100n)+","+String(absolute%100n).padStart(2,"0");
}
export function percent(numerator:Money, denominator:Money) {
  const a=parseCents(numerator),b=parseCents(denominator);
  if(a===null||b===null||a<0n||b<=0n)return null;
  const tenths=(a*1000n+b/2n)/b;
  return number.format(tenths/10n)+","+String(tenths%10n)+"%";
}
export function barWidth(value:Money,max:Money) {
  const a=parseCents(value),b=parseCents(max);
  return a===null||b===null||a<=0n||b<=0n?0:Number((a>=b?b:a)*10000n/b)/100;
}
export const formatCount=(n:number)=>number.format(n);
export function formatDate(s:string | null | undefined) {
  if(!s)return "Não disponível";
  const d=new Date(s);
  return Number.isNaN(d.getTime())?"Não disponível":new Intl.DateTimeFormat("pt-BR",{dateStyle:"medium",timeStyle:"short",timeZone:"America/Sao_Paulo"}).format(d)+" (Brasília)";
}

// Short scale is a reading aid only. Original cents stay visible on the card.
export function shortBRL(value:Money){
  const cents=parseCents(value);
  if(cents===null)return null;
  const magnitude=cents<0n?-cents:cents;
  for(const [scale,name] of [[1000000000000n,"tri"],[1000000000n,"bi"],[1000000n,"mi"]] as const){
    if(magnitude<scale*100n)continue;
    const rounded=(magnitude+scale/2n)/scale;
    return (cents<0n?"−":"")+"R$ "+number.format(rounded/100n)+","+String(rounded%100n).padStart(2,"0")+" "+name;
  }
  return null;
}
