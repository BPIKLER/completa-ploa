// SPDX-License-Identifier: AGPL-3.0-only
import {parseCents, type Money} from "./domain";

// IBGE · IPCA Brasil, série histórica, dezembro de 1993 = 100.
// Caderno de novembro de 2026, p. 15. Índices em centésimos de ponto.
export const IPCA_SOURCE =
  "https://ftp.ibge.gov.br/Precos_Indices_de_Precos_ao_Consumidor/IPCA/Fasciculo_Indicadores_IBGE/ipca-inpc_202611caderno.pdf#page=15";
export const REFERENCE_MONTH = "2026-08";
const indices = new Map<string,bigint>([
  ["2025-01",711186n], ["2025-02",720503n], ["2025-03",724538n],
  ["2025-04",727654n], ["2025-05",729546n], ["2025-06",731297n],
  ["2025-07",733198n], ["2025-08",732391n], ["2025-09",735906n],
  ["2025-10",736568n], ["2025-11",737894n], ["2025-12",740329n],
  ["2026-01",742772n], ["2026-02",747971n], ["2026-03",754553n],
  ["2026-04",759609n], ["2026-05",764015n], ["2026-06",765237n],
  ["2026-07",765773n], ["2026-08",763323n], ["2026-09",769582n],
  ["2026-10",770659n], ["2026-11",773433n],
]);

function money(cents:bigint):string {
  const magnitude=cents<0n?-cents:cents;
  return (cents<0n?"-":"")+String(magnitude/100n)+"."+String(magnitude%100n).padStart(2,"0");
}

// Posições e fluxos mensais, nunca um acumulado sem as parcelas mensais.
// Arredondamento ao centavo mais próximo, com empate afastado do zero.
export function reprice(value:Money,month:string):Money {
  const cents=parseCents(value), source=indices.get(month), target=indices.get(REFERENCE_MONTH);
  if(cents===null||!source||!target)return null;
  const magnitude=cents<0n?-cents:cents;
  return money((cents<0n?-1n:1n)*((magnitude*target+source/2n)/source));
}

type Series=Record<string,Record<string,Money>>;
type SeriesKind="flow"|"dpf"|"macro"|"rgf";
// Os fluxos RTN/BCB contêm apenas valores monetários mensais. Nas demais
// séries a lista positiva evita indexar percentuais, RCL acumulada e limites.
const stocks:Record<Exclude<SeriesKind,"flow">,readonly string[]>={
  dpf:["total","internal","external"], macro:["dbgg","dlsp"], rgf:["gross","deductions","net"]
};
export function priceSeries(data:Series,kind:SeriesKind,real:boolean):Series {
  if(!real)return data;
  return Object.fromEntries(Object.entries(data).map(([month,values])=>[
    month,Object.fromEntries(Object.entries(values).map(([key,value])=>[
      key,kind==="flow"||stocks[kind].includes(key)?reprice(value,month):value
    ]))
  ]));
}

// Soma estritamente de janeiro ao mês de corte, após a eventual conversão.
// Uma lacuna no calendário ou no valor invalida o acumulado.
export function sumYtd(data:Series,year:string,month:string,key:string):Money {
  if(!/^(0[1-9]|1[0-2])$/.test(month))return null;
  let sum=0n;
  for(let i=1;i<=Number(month);i++){
    const period=year+"-"+String(i).padStart(2,"0");
    const cents=parseCents(data[period]?.[key]??null);
    if(cents===null)return null;
    sum+=cents;
  }
  return money(sum);
}

// Uma previsão ou dotação atualizada tem data de posição no encerramento
// do bimestre. Não estender esse índice a pagamentos ou receitas acumuladas.
export function closingMonth(year:number,period:number){
  const month=year+"-"+String(period*2).padStart(2,"0");
  return Number.isInteger(period)&&period>=1&&period<=6&&indices.has(month)?month:null;
}
export function isUpdatedPosition(key:string){
  return key==="expense_updated"||key==="revenue_updated";
}
