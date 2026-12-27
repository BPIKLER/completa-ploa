// SPDX-License-Identifier: AGPL-3.0-only
import national from "../../../docs/audits/pib-brasil.json";
import regional from "../../../docs/audits/pib-estados.json";
import income from "../../../docs/audits/pib-renda.json";
import regionalIncome from "../../../docs/audits/pib-renda-estados.json";
import {STATES,type UF} from "./domain";

export {national, regional, income, regionalIncome};
export type PibPeriod=keyof typeof national.periods;
export const periods=Object.keys(national.periods).sort((a,b)=>b.localeCompare(a)) as PibPeriod[];
export function periodLabel(key:string){
  const year=key.slice(0,4);
  if(key.endsWith("-YTD"))return "Jan–set de "+year;
  if(key.includes("-Q"))return key.slice(-1)+"º trimestre de "+year;
  return "Ano de "+year;
}
export const sectors={gdp:"PIB total",agriculture:"Agropecuária",industry:"Indústria",services:"Serviços",taxes:"Impostos líquidos sobre produtos"};
export type Sector=keyof typeof sectors;
export interface Part {
  label:string;
  value:number;
  growth?:number;
  children?:Part[];
}
export type Breakdown={total:number;rows:Part[];growth?:number;period:string;previous?:string};
type Totals=Record<Sector,number>;
function production(values:Totals,industry:Part[],services:Part[],growth?:Totals):Part[]{
  const part=(key:Exclude<Sector,"gdp">,children?:Part[])=>({
    label:sectors[key],value:values[key],growth:growth?.[key],children
  });
  return [part("agriculture"),part("industry",industry),part("services",services),part("taxes")];
}
export function brazilBreakdown(period:PibPeriod,expenditure:boolean):Breakdown{
  const {amounts:a,volume:v}=national.periods[period];
  function part(key:keyof typeof v,label:string):Part{
    // Deduzimos a importação uma vez. A taxa é a variação das importações em si.
    return {label,value:key==="imports"?-a[key]:a[key],growth:v[key]};
  }
  const rows=expenditure?[
    part("households","Consumo das famílias"),part("government","Consumo do governo"),
    part("fixed","Investimento em capital fixo"),{label:"Variação de estoques",value:a.inventories},
    part("exports","Exportações"),part("imports","Importações (dedução)")
  ]:production(a,[
    part("extractive","Indústrias extrativas"),part("manufacturing","Indústrias de transformação"),
    part("utilities","Eletricidade, gás, água, esgoto e resíduos"),part("construction","Construção")
  ],[
    part("trade","Comércio"),part("transport","Transporte, armazenagem e correio"),
    part("communications","Informação e comunicação"),part("finance","Finanças e seguros"),
    part("housing","Atividades imobiliárias"),part("other","Outros serviços"),
    part("public","Administração, defesa, saúde e educação públicas e seguridade social")
  ],v);
  const previous=String(Number(period.slice(0,4))-1)+period.slice(4);
  return {rows,total:a.gdp,growth:v.gdp,period:periodLabel(period),previous:periodLabel(previous)};
}
export function regionalBreakdown(uf:UF):Breakdown{
  const a=regional.rows[uf],sub=regional.activities[uf];
  const parts=(items:Record<string,number>)=>Object.entries(items).map(([label,value])=>({label,value}));
  return {total:a.gdp,rows:production(a,parts(sub.industry),parts(sub.services)),growth:regional.growth[uf],
    period:"Ano de 2024",previous:"Ano de 2023"};
}
export function incomeBreakdown(uf?:UF):Breakdown{
  const a=uf?regionalIncome.rows[uf]:regionalIncome.brazil;
  const d=regionalIncome.details[uf??"BR"];
  const returns:Part[]=uf?[{label:"Excedente operacional e rendimento misto",value:a.mixedAndSurplus}]:
    income.rows.slice(1,3);
  return {total:a.gdp,period:"Ano de 2021",rows:[
    {label:"Remuneração dos empregados",value:a.wages,children:[
      {label:"Salários",value:d.salaries},{label:"Contribuições sociais",value:d.contributions}
    ]},...returns,
    {label:"Impostos líquidos de subsídios",value:a.taxes,children:[
      {label:"Sobre produtos",value:d.productTaxes},{label:"Outros impostos sobre a produção",value:d.otherTaxes}
    ]}
  ]};
}
export const units=(Object.keys(STATES) as UF[]).sort((a,b)=>STATES[a].localeCompare(STATES[b],"pt-BR"));
export function ranking(key:Sector){
  return units.map(uf=>({uf,label:STATES[uf],value:regional.rows[uf][key]})).sort((a,b)=>b.value-a.value);
}
