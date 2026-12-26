import {isMoney,parseCents,formatBRL,type Money} from './domain';
export const INDICATORS=[
  {key:'revenue_initial',label:'Previsão inicial',group:'revenue'},
  {key:'revenue_updated',label:'Previsão atualizada',group:'revenue'},
  {key:'revenue_realized',label:'Receita realizada',group:'revenue'},
  {key:'expense_initial',label:'Dotação inicial',group:'expense'},
  {key:'expense_updated',label:'Dotação atualizada',group:'expense'},
  {key:'expense_committed',label:'Empenhado',group:'expense'},
  {key:'expense_liquidated',label:'Liquidado',group:'expense'},
  {key:'expense_paid',label:'Pago',group:'expense'},
] as const;
export type IndicatorKey=typeof INDICATORS[number]['key'];
const denominators={revenue_realized:'revenue_updated',expense_committed:'expense_updated',expense_liquidated:'expense_updated',expense_paid:'expense_updated'} as const;
export type PercentageKey=keyof typeof denominators;
const statuses=['available','missing','null_value','ambiguous','unexpected_identity','invalid_amount','unsupported_year'] as const;
export type IndicatorStatus=typeof statuses[number];
export interface CompactMetric {status:IndicatorStatus;value:Money}
export interface IndicatorMetric extends CompactMetric {code:string;account:string;column:string}
export interface CompactIndicators {mapping_year:number|null;metrics:Record<IndicatorKey,CompactMetric>;percentages:Record<PercentageKey,string|null>}
export interface StateIndicators {methodology:'rreo-anexo01-excluding-intra-v1';mapping_year:number|null;metrics:Record<IndicatorKey,IndicatorMetric>;percentages:Record<PercentageKey,string|null>}
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const str=(x:unknown):x is string=>typeof x==='string'&&x.length>0;
export const supportedYears=[2025,2026] as const;
export function percentageDecimal(numerator:Money,denominator:Money):string|null {
  const a=parseCents(numerator),b=parseCents(denominator);
  if(a===null||b===null||a<0n||b<=0n)return null;
  const t=(2n*a*1000n+b)/(2n*b);
  return `${t/10n}.${t%10n}`;
}
export function validCompactIndicators(x:unknown,year:number):x is CompactIndicators {
  if(!object(x)||x.mapping_year!==(supportedYears.some(y=>y===year)?year:null)||!object(x.metrics)||!object(x.percentages))return false;
  const metrics=x.metrics,ratios=x.percentages;
  for(const item of INDICATORS){
    const m=metrics[item.key];
    if(!object(m)||!statuses.includes(m.status as IndicatorStatus)||!isMoney(m.value)||
       (m.status==='available')!==(m.value!==null)||(m.status==='unsupported_year')!==(x.mapping_year===null))return false;
  }
  if(Object.keys(metrics).length!==INDICATORS.length||Object.keys(ratios).length!==Object.keys(denominators).length)return false;
  for(const [key,den] of Object.entries(denominators)){
    const a=metrics[key] as CompactMetric,b=metrics[den] as CompactMetric;
    if(ratios[key]!==percentageDecimal(a.value,b.value))return false;
  }
  return true;
}
export function validIndicators(x:unknown,year:number):x is StateIndicators {
  if(!object(x)||x.methodology!=='rreo-anexo01-excluding-intra-v1'||!validCompactIndicators(x,year))return false;
  return INDICATORS.every(item=>{
    const m=x.metrics[item.key] as unknown as Record<string,unknown>;
    return str(m.account)&&str(m.column)&&m.code===(item.group==='revenue'?'ReceitasExcetoIntraOrcamentarias':'DespesasExcetoIntraOrcamentarias');
  });
}
export const MEASURES=[...INDICATORS.map(i=>({key:i.key,label:i.label+' (R$)'})),
  {key:'pct_revenue_realized',label:'Realização da receita (%)'}, {key:'pct_expense_committed',label:'Empenhado / dotação atualizada (%)'},
  {key:'pct_expense_liquidated',label:'Liquidado / dotação atualizada (%)'}, {key:'pct_expense_paid',label:'Pago / dotação atualizada (%)'}] as const;
export type Measure=IndicatorKey|`pct_${PercentageKey}`;
export const isMeasure=(v:string):v is Measure=>MEASURES.some(m=>m.key===v);
export const measureValue=(summary:CompactIndicators|null,measure:Measure):string|null=>summary?(measure.startsWith('pct_')?summary.percentages[measure.slice(4) as PercentageKey]:summary.metrics[measure as IndicatorKey].value):null;
export const formatMeasure=(value:string|null,measure:Measure)=>value===null?'Não disponível':measure.startsWith('pct_')?value.replace('.',',')+'%':formatBRL(value);
// Percentuais podem exceder o limite de 24 dígitos da moeda; não converter em float.
export function measureInteger(value:string|null):bigint|null {
  if(value===null||!/^[-]?\d{1,30}(?:\.\d{1,2})?$/.test(value))return null;
  const [whole='0',frac='']=value.replace(/^-/,'').split('.');return (BigInt(whole)*100n+BigInt(frac.padEnd(2,'0')))*(value.startsWith('-')?-1n:1n);
}
export function measureBar(value:string|null,max:bigint){const amount=measureInteger(value);return amount===null||amount<=0n||max<=0n?0:Number((amount>=max?max:amount)*10000n/max)/100;}
export const unavailableReason:Record<Exclude<IndicatorStatus,'available'>,string>={
  missing:'Célula não encontrada na declaração.',null_value:'Célula sem valor informado.',ambiguous:'Mais de uma célula corresponde ao código e à coluna.',
  unexpected_identity:'Identidade da célula diverge do mapeamento.',invalid_amount:'Valor fora do formato monetário exato.',unsupported_year:'Mapeamento deste exercício ainda não validado.'
};
export const isReportValue=(x:unknown):x is string|null=>x===null||typeof x==='string'&&/^-?\d{1,101}(?:\.\d{1,200})?$/.test(x);
const percentageColumns=new Set(['% (b/a)','% (c/a)']);
const moneyColumns=new Set(['PREVISÃO INICIAL','PREVISÃO ATUALIZADA (a)','No Bimestre (b)','Até o Bimestre (c)','SALDO (a-c)',
  'DOTAÇÃO INICIAL (d)','DOTAÇÃO ATUALIZADA (e)','DESPESAS EMPENHADAS NO BIMESTRE','DESPESAS EMPENHADAS ATÉ O BIMESTRE (f)',
  'SALDO (g) = (e-f)','DESPESAS LIQUIDADAS NO BIMESTRE','DESPESAS LIQUIDADAS ATÉ O BIMESTRE (h)','SALDO (i) = (e-h)',
  'DESPESAS PAGAS ATÉ O BIMESTRE (j)','INSCRITAS EM RESTOS A PAGAR NÃO PROCESSADOS (k)']);
export function formatReportCell(value:string|null,column:string|null,year:number){
  if(value===null)return 'Não disponível';
  const mapped=supportedYears.some(y=>y===year),raw=value.replace('.',',');
  if(mapped&&column&&percentageColumns.has(column))return raw+'%';
  if(mapped&&column&&moneyColumns.has(column)&&isMoney(value))return formatBRL(value);
  return raw; // Coluna não homologada, ou precisão superior a centavos: não inventar unidade ou arredondar.
}
