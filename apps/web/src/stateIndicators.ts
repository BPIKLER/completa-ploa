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
export interface IndicatorMetric {status:IndicatorStatus; value:Money; code:string; account:string;column:string}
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
export function validIndicators(x:unknown,year:number):x is StateIndicators {
  if(!object(x)||x.methodology!=='rreo-anexo01-excluding-intra-v1'||x.mapping_year!==(supportedYears.some(y=>y===year)?year:null)||!object(x.metrics)||!object(x.percentages))return false;
  const metrics=x.metrics, ratios=x.percentages;
  for(const item of INDICATORS){
    const m=metrics[item.key];
    if(!object(m)||!statuses.includes(m.status as IndicatorStatus)||!isMoney(m.value)||!str(m.account)||!str(m.column)||
       m.code!==(item.group==='revenue'?'ReceitasExcetoIntraOrcamentarias':'DespesasExcetoIntraOrcamentarias')||
       (m.status==='available')!==(m.value!==null)||(m.status==='unsupported_year')!==(x.mapping_year===null))return false;
  }
  if(Object.keys(metrics).length!==INDICATORS.length||Object.keys(ratios).length!==Object.keys(denominators).length)return false;
  for(const [key,den] of Object.entries(denominators)){
    const a=metrics[key] as IndicatorMetric,b=metrics[den] as IndicatorMetric;
    if(ratios[key]!==percentageDecimal(a.value,b.value))return false;
  }
  return true;
}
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
