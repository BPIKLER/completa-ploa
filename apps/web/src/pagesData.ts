// SPDX-License-Identifier: AGPL-3.0-only
// Static snapshot query equivalent. All currency arithmetic uses integer cents.
import {compareFederal} from "./federalComparison";
import {STAGES,STATES,parseCents,type Amounts,type Money} from "./domain";
import {DIMENSIONS,isDimension,isCode} from "./classifications";
import {supportedYears} from "./stateIndicators";
import type {Publication,State,Comparison,StateAvailability,ComparisonEntry} from "./api";

type Pair=[string,string|null];
export interface FederalSnapshot {
  identity:Record<string,unknown>;
  dimensions:string[]; stages:string[]; dictionaries:Pair[][];
  labels:Record<string,Record<string,string>>;
  rows:(number|string|null)[][];
}
type Acc={count:number;sums:(bigint|null)[]};
const dims=DIMENSIONS.map(d=>d.key as string), stages=STAGES.map(s=>s.key as string);
const fresh=():Acc=>({count:0,sums:stages.map(()=>0n)});
const cents=(v:bigint|null):Money=>{if(v===null)return null;const a=v<0n?-v:v;return (v<0n?"-":"")+(a/100n)+"."+String(a%100n).padStart(2,"0");};
const amounts=(a:Acc):Amounts=>Object.fromEntries(stages.map((s,i)=>[s,a.count?cents(a.sums[i]??null):null])) as Amounts;
const lexical=(a:string,b:string)=>a<b?-1:a>b?1:0;
const normalize=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
// Some CDNs serve gzip as transfer encoding; fetch already decodes that.
export async function decodeSnapshotPayload(response:Response,compressed:boolean):Promise<unknown>{
  if(!compressed)return response.json();
  const raw=await response.arrayBuffer(),bytes=new Uint8Array(raw);
  if(bytes[0]===0x1f&&bytes[1]===0x8b){
    return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  }
  return JSON.parse(new TextDecoder("utf-8").decode(bytes));
}
export class SnapshotError extends Error {constructor(public status:number,message:string){super(message);}}
function missing():never {throw new SnapshotError(404,"Nenhuma publicação disponível para esta consulta.");}
function invalid():never {throw new SnapshotError(422,"Recorte ou classificação inválida.");}
function choice(dict:Map<string,Set<string>>,code:string,desc:string|null){
  if(!dict.has(code))dict.set(code,new Set());
  if(desc!==null)dict.get(code)!.add(desc);
}
function title(s:FederalSnapshot,d:string,c:string,desc:Set<string>){
  return (desc.size===1?[...desc][0]:"")||s.labels[d]?.[c]||"";
}
function add(a:Acc,money:(number|string|null)[]){
  a.count++;
  for(let i=0;i<stages.length;i++){
    const v=money[i],old=a.sums[i];
    a.sums[i]=old===null||old===undefined||v===null||v===undefined?null:old+BigInt(v);
  }
}
export function queryFederal(s:FederalSnapshot,p:URLSearchParams,kind:string){
  if(s.dimensions.join()!==dims.join()||s.stages.join()!==stages.join())throw new SnapshotError(502,"Snapshot incompatível.");
  if(p.get("version")&&p.get("version")!==s.identity.version)missing();
  const filters=Object.fromEntries(dims.flatMap(d=>p.has(d)?[[d,p.get(d)!]]:[]));
  if(Object.values(filters).some(v=>!isCode(v)))invalid();
  const group=p.get("group_by")||"function", stage=p.get("stage")||"paid", search=p.get("dimension")||"";
  if(!isDimension(group)||!stages.includes(stage)||kind==="options"&&!isDimension(search))invalid();
  const term=normalize((p.get("term")||"").trim());
  if(kind==="options"&&(term.length<2||term.length>80))invalid();
  const limit=Number(p.get("limit")||50),offset=Number(p.get("offset")||0);
  if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(offset)||offset<0||offset>100000)invalid();
  const total=fresh(), groups=new Map<string,{acc:Acc;descs:Set<string>}>();
  const facets=dims.map(()=>new Map<string,Set<string>>());
  const found=new Set<string>();const groupIdx=dims.indexOf(group),searchIdx=dims.indexOf(search);
  for(const row of s.rows){
    const pairs=dims.map((_,i)=>s.dictionaries[i]![row[i] as number]!);
    let mismatches=0,miss=-1;
    for(let i=0;i<dims.length;i++){const v=filters[dims[i]!];if(v!==undefined&&v!==pairs[i]![0]){mismatches++;miss=i;}}
    if(kind==="options"){
      if(mismatches===0||(mismatches===1&&miss===searchIdx)){
        const [code,desc]=pairs[searchIdx]!;
        choice(facets[searchIdx]!,code,desc);
        if(normalize(code).includes(term)||desc!==null&&normalize(desc).includes(term))found.add(code);
      }
      continue;
    }
    if(mismatches>1)continue;
    for(let i=0;i<dims.length;i++)if(!mismatches||miss===i){const [c,d]=pairs[i]!;choice(facets[i]!,c,d);}
    if(mismatches)continue;
    const [code,desc]=pairs[groupIdx]!;
    let g=groups.get(code);
    if(!g){g={acc:fresh(),descs:new Set()};groups.set(code,g);}
    if(desc!==null)g.descs.add(desc);
    const money=row.slice(dims.length);add(total,money);add(g.acc,money);
  }
  if(kind==="options"){
    const keys=[...found].sort(lexical);
    return {dimension:search,version:s.identity.version,truncated:keys.length>100,options:keys.slice(0,100).map(code=>({code,label:title(s,search,code,facets[searchIdx]!.get(code)!)}))};
  }
  const facetResult=Object.fromEntries(dims.map((d,i)=>{
    const entries=[...facets[i]!.keys()].sort(lexical),keys=entries.slice(0,100);
    const selected=filters[d];if(selected&&facets[i]!.has(selected)&&!keys.includes(selected))keys.push(selected);
    return [d,{truncated:entries.length>100,options:keys.map(code=>({code,label:title(s,d,code,facets[i]!.get(code)!)}))}];
  }));
  const all=[...groups].map(([code,{acc,descs}])=>({code,label:title(s,group,code,descs),row_count:acc.count,amounts_brl:amounts(acc)}));
  const measure=stage as keyof Amounts;
  all.sort((a,b)=>{
    if(kind==="overview")return lexical(a.code,b.code);
    const x=parseCents(a.amounts_brl[measure]),y=parseCents(b.amounts_brl[measure]);
    return x===null?(y===null?lexical(a.code,b.code):1):y===null?-1:x===y?lexical(a.code,b.code):x>y?-1:1;
  });
  const common={...s.identity,row_count:total.count,amounts_brl:amounts(total)};
  return kind==="overview"?{...common,functions:all}:{...common,group_by:group,stage,filters,group_count:all.length,limit,offset,facets:facetResult,groups:all.slice(offset,offset+limit)};
}

type StateData={cells:State;functions:{version:string};nature:{version:string}};
type Loader=<T>(file:string)=>Promise<T>;
const unavailable=(uf:keyof typeof STATES,year:number,period:number):ComparisonEntry=>({uf,year,period,status:"unavailable",version:null,row_count:null,published_at:null,synthetic:null,indicators:null});
const availableSlice=(year:number,period:number)=>year===2026&&period===5;
function scoped<T extends {version:string}>(data:T,p:URLSearchParams):T {if(p.get("version")&&p.get("version")!==data.version)missing();return data;}
export async function routeSnapshot(path:string,load:Loader){
  const u=new URL(path,"https://snapshot.invalid"),segments=u.pathname.split("/").filter(Boolean);
  const i=segments.lastIndexOf("v1");
  if(i<0)missing();const a=segments.slice(i+1),p=u.searchParams;
  if(a[0]==="status")return load("status.json");
  if(a[0]==="publications"){
    const rows=await load<Publication[]>("publications.json");
    if(a.length===2){const found=rows.find(r=>r.version===decodeURIComponent(a[1]!));if(!found)missing();return found;}
    const limit=Number(p.get("limit")||50),offset=Number(p.get("offset")||0);
    return {total:rows.length,limit,offset,items:rows.slice(offset,offset+limit)};
  }
  if(a[0]==="federal-comparison"){
    const [base,target]=await Promise.all([load<FederalSnapshot>("federal.json.gz"),load<FederalSnapshot>("proposal2027.json.gz")]);
    return compareFederal(base,target,p);
  }
  if(a[0]==="federal"){
    if(a[1]!=="2026"||!["explore","options","overview"].includes(a[2]!))missing();
    return queryFederal(await load<FederalSnapshot>("federal.json.gz"),p,a[2]!);
  }
  if(a[0]!=="states")missing();
  const isList=a[2]==="rreo";
  const uf=a[1] as keyof typeof STATES,year=Number(isList?a[1]:a[2]),period=Number(isList?a[3]:a[4]);
  const action=isList?a[4]:a[5];
  if(isList&&(action==="comparison"||action==="coverage")){
    if(availableSlice(year,period))return load(action+".json");
    const states=Object.keys(STATES).sort().map(uf=>unavailable(uf as keyof typeof STATES,year,period));
    const common={year,period,annex:"RREO-Anexo 01",available_count:0};
    if(action==="comparison")return {...common,methodology:"rreo-anexo01-excluding-intra-v1",states};
    return {...common,states:states.map(({year:_,period:__,indicators:___,...s})=>s as StateAvailability)};
  }
  if(!Object.hasOwn(STATES,uf))missing();
  if(action==="history"){
    const comparison=await load<Comparison>("comparison.json");
    const row=(y:number,b:number)=>availableSlice(y,b)?comparison.states.find(e=>e.uf===uf)!:unavailable(uf,y,b);
    return {uf,year,period,annex:"RREO-Anexo 01",methodology:comparison.methodology,
        bimesters:Array.from({length:6},(_,i)=>row(year,i+1)),years:supportedYears.map(y=>row(y,period))};
  }
  if(!availableSlice(year,period))missing();
  const data=await load<StateData>("states/"+uf+".json");
  if(action==="functions")return scoped(data.functions,p);
  if(action==="nature")return scoped(data.nature,p);
  if(action==="cells"){
    const original=scoped(data.cells,p),account=p.get("account"),limit=Number(p.get("limit")||50),offset=Number(p.get("offset")||0);
    const cells=account?original.cells.filter(c=>c.cod_conta===account):original.cells;
    return {...original,row_count:cells.length,limit,offset,cells:cells.slice(offset,offset+limit)};
  }
  missing();
}
