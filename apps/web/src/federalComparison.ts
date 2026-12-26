// SPDX-License-Identifier: AGPL-3.0-only
import {DIMENSIONS,isCode,isDimension,type Dimension} from "./classifications";
import {STAGES,type Money} from "./domain";
import type {FederalSnapshot} from "./pagesData";

const dims=DIMENSIONS.map(d=>d.key);
const stages=STAGES.map(s=>s.key as string);
// IPCA IBGE, 12 months ending August 2026 (monthly reference, retrospective).
// Use the published two-decimal rate; not a projection or transaction-date index.
export const PROPOSAL_IPCA={rate:"4,22%",numerator:10422n,denominator:10000n,
  baseMonth:"2025-08",targetMonth:"2026-08",
  source:"https://apisidra.ibge.gov.br/values/t/1737/n1/all/v/2265/p/202608",
  table:"https://sidra.ibge.gov.br/tabela/1737"} as const;
function adjust(v:bigint|null):bigint|null{
  if(v===null)return null;
  const {numerator,denominator}=PROPOSAL_IPCA;
  const abs=v<0n?-v:v;
  return (v<0n?-1n:1n)*((abs*numerator+denominator/2n)/denominator);
}
const money=(v:bigint|null):Money=>v===null?null:(v<0n?"-":"")+(v<0n?-v:v)/100n+"."+String((v<0n?-v:v)%100n).padStart(2,"0");
const delta=(a:bigint|null,b:bigint|null)=>a===null||b===null?null:b-a;
function rate(a:bigint|null,b:bigint|null):string|null{
  if(a===null||b===null||a<=0n)return null;
  const change=b-a,abs=change<0n?-change:change,n=(abs*10000n+a/2n)/a;
  return (change<0n?"−":change>0n?"+":"")+n/100n+","+String(n%100n).padStart(2,"0")+"%";
}
type Side={count:number;sum:bigint|null;labels:Set<string>};
type Option={code:string;label:string};
export interface FederalChange {code:string;baseLabel:string;targetLabel:string;base:Money;target:Money;delta:Money;percent:string|null;adjustedBase:Money;realDelta:Money;realPercent:string|null}
export interface FederalComparisonResult {total:FederalChange;groups:FederalChange[];facets:Record<Dimension,Option[]>;baseRows:number;targetRows:number}
const empty=():Side=>({count:0,sum:0n,labels:new Set()});
function value(s:Side|undefined){return s?.count?s.sum:null}
function label(s:Side|undefined){return s?[...s.labels].sort().join(" / "):""}
function change(code:string,a:Side|undefined,b:Side|undefined,correct:boolean):FederalChange{
  const x=value(a),y=value(b),adjusted=correct?adjust(x):null;
  return {code,baseLabel:label(a),targetLabel:label(b),base:money(x),target:money(y),
    delta:money(delta(x,y)),percent:rate(x,y),adjustedBase:money(adjusted),
    realDelta:money(delta(adjusted,y)),realPercent:rate(adjusted,y)};
}
function accumulate(s:Side,raw:string|number|null|undefined,description?:string){
  s.count++;s.sum=s.sum===null||raw==null?null:s.sum+BigInt(raw);
  if(description)s.labels.add(description);
}
export function compareFederal(base:FederalSnapshot,target:FederalSnapshot,p:URLSearchParams):FederalComparisonResult{
  const stage=p.get("base_stage")||"paid", group=p.get("group_by")||"function";
  if(!stages.includes(stage)||!isDimension(group))throw Error("Classificação ou etapa inválida.");
  const filters=dims.map(d=>p.get(d));
  if(filters.some(v=>v!==null&&!isCode(v)))throw Error("Código inválido.");
  const groupIdx=dims.indexOf(group);
  const facets=dims.map(()=>new Map<string,Set<string>>());
  function collect(s:FederalSnapshot,stage:string){
    if(s.dimensions.join()!==dims.join()||s.stages.join()!==stages.join())throw Error("Snapshot incompatível.");
    const total=empty(),groups=new Map<string,Side>(),stageIdx=dims.length+stages.indexOf(stage);
    for(const row of s.rows){
      const pairs=dims.map((_,i)=>s.dictionaries[i]![row[i] as number]!);
      let mismatch=0,miss=-1;
      filters.forEach((v,i)=>{if(v!==null&&v!==pairs[i]![0]){mismatch++;miss=i;}});
      if(mismatch>1)continue;
      pairs.forEach(([code,desc],i)=>{
        if(mismatch&&miss!==i)return;
        const f=facets[i]!;if(!f.has(code))f.set(code,new Set());
        const name=desc||s.labels[dims[i]!]?.[code];if(name)f.get(code)!.add(name);
      });
      if(mismatch)continue;
      const [code,desc]=pairs[groupIdx]!;
      if(!groups.has(code))groups.set(code,empty());
      accumulate(groups.get(code)!,row[stageIdx],desc||s.labels[group]?.[code]);
      accumulate(total,row[stageIdx]);
    }
    return {total,groups};
  }
  const a=collect(base,stage),b=collect(target,"proposed");
  const codes=new Set([...a.groups.keys(),...b.groups.keys()]);
  const groups=[...codes].map(code=>change(code,a.groups.get(code),b.groups.get(code),stage==="proposed"));
  groups.sort((x,y)=>{
    const ax=value(a.groups.get(x.code)),ay=value(a.groups.get(y.code)),bx=value(b.groups.get(x.code)),by=value(b.groups.get(y.code));
    const vx=bx??ax??0n,vy=by??ay??0n;
    return vx===vy?x.code.localeCompare(y.code):vx>vy?-1:1;
  });
  return {total:change("total",a.total,b.total,stage==="proposed"),groups,baseRows:a.total.count,targetRows:b.total.count,
    facets:Object.fromEntries(dims.map((d,i)=>[d,[...facets[i]!].sort(([a],[b])=>a.localeCompare(b)).map(([code,labels])=>({code,label:[...labels].sort().join(" / ")}))])) as FederalComparisonResult["facets"]};
}
