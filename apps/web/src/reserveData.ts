// SPDX-License-Identifier: AGPL-3.0-only
import type {State, StateFunctionAmounts} from "./api";
import {isMoney, parseCents, type Money} from "./domain";
import {reprice} from "./monthlyIpca";
import type {Selection} from "./selection";

// Keep the two intersecting universes separate. Passing both filters would
// show only their intersection, and adding their totals would count it twice.
export function reserveQuery(s:Selection) {
  const byNature=s.options?.reserve_cut==="nature";
  const filterKey=byNature?"nature":"function";
  const code=byNature?"9":"99";
  const group=byNature?"action":"nature";
  const comparison=new URLSearchParams({base_stage:"proposed",group_by:group});
  comparison.set(filterKey,code);
  const selection:Selection={...s,function:byNature?"":code,classifications:byNature?{nature:code}:{},
    stage:"authorized",group,page:0,version:""};
  return {selection,path:"/api/v1/federal-comparison?"+comparison};
}

type Balances=Pick<StateFunctionAmounts,"approved"|"authorized">;
export function reserveBalances(rows:{code:string;amounts_brl:Balances}[],code:string):Balances {
  const matches=rows.filter(r=>r.code===code);
  return matches.length===1?matches[0]!.amounts_brl:{approved:null,authorized:null};
}

// The RPPS reserve is a separate Anexo 01 account outside the GND table.
// Guard against duplicates, partial result pages and a changed row meaning.
export function pensionBalances({cells,row_count,offset}:Pick<State,"cells"|"row_count"|"offset">):Balances {
  const read=(column:string):Money=>{
    if(offset!==0||row_count!==cells.length)return null;
    const matches=cells.filter(c=>c.cod_conta==="ReservaDoRPPS"&&c.coluna===column);
    const c=matches[0];
    return matches.length===1&&c?.anexo==="RREO-Anexo 01"&&c.rotulo==="Padrão"&&
      c.conta==="RESERVA DO RPPS"&&isMoney(c.value)?c.value:null;
  };
  return {approved:read("DOTAÇÃO INICIAL (d)"),authorized:read("DOTAÇÃO ATUALIZADA (e)")};
}

export function reconcileReserves(a:Balances,b:Balances) {
  let incomplete=false;
  for(const key of ["approved","authorized"] as const){
    const x=parseCents(a[key]),y=parseCents(b[key]);
    if(x===null||y===null)incomplete=true;
    else if(x!==y)return "different";
  }
  return incomplete?"incomplete":"matched";
}

// The RREO gives a reporting date for the revised appropriation only.
// No assumed enactment month for the initial appropriation.
export function stateColumns(v:Balances,month:string,real:boolean):[Money,Money] {
  return real?[v.authorized,reprice(v.authorized,month)]:[v.approved,v.authorized];
}
