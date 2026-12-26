import {isMoney,isUF,STAGES,STATES,type Amounts,type Money,type UF} from "./domain";
import {validIndicators,validCompactIndicators,isReportValue,supportedYears,type StateIndicators,type CompactIndicators} from "./stateIndicators";
import {isDimension,isCode,DIMENSIONS,type Dimension,type Classifications} from "./classifications";
import type {Selection} from "./selection";
export interface Identity { id:string;jurisdiction:string;fiscal_year:number;source_uri:string }
export interface Capture {url:string;sha256:string;bytes:number;captured_at:string}
export interface Publication {source:"SIOP"|"SICONFI";scope:string;publication:Identity;row_count:number;period:number|null;annex:string|null;checksum_verified:boolean|null;version:string;status:"published";synthetic:boolean;reviewed_at:string;published_at:string;manifest_sha256:string;review_reference:string;active:boolean;last_activated_at:string|null;captures:Capture[]}
export interface PublicationPage {total:number;limit:number;offset:number;items:Publication[]}
interface Result {status:"published";version:string;publication:Identity;scope:string;synthetic:boolean;published_at:string;provenance:string;row_count:number}
export interface Federal extends Result {amounts_brl:Amounts;functions:{code:string;label:string;row_count:number;amounts_brl:Amounts}[]}
export interface Option {code:string;label:string}
export interface Facet {truncated:boolean;options:Option[]}
export interface FederalExplore extends Result {
  amounts_brl:Amounts;group_by:Dimension;stage:string;filters:Classifications;group_count:number;limit:number;offset:number;
  facets:Partial<Record<Dimension,Facet>>;groups:Federal["functions"];
}
export type StateStage="approved"|"authorized"|"committed"|"liquidated";
export type StateFunctionAmounts=Record<StateStage,Money>;
export interface StateSubfunction {label:string;amounts_brl:StateFunctionAmounts}
export interface StateFunction extends StateSubfunction {code:string;subfunctions:StateSubfunction[];subfunctions_reconciled:Record<StateStage,boolean>}
export interface StateFunctions extends Result {methodology:"rreo-anexo02-excluding-intra-v1";totals_brl:StateFunctionAmounts;functions:StateFunction[]}
export interface StateNature extends Result {methodology:"rreo-anexo01-gnd-excluding-intra-v1";groups:{code:string;label:string;amounts_brl:StateFunctionAmounts&{paid:Money}}[]}
export interface Cell {anexo:string|null;rotulo:string|null;coluna:string|null;cod_conta:string|null;conta:string|null;value:Money}
export interface State extends Result {limit:number;offset:number;cells:Cell[];indicators:StateIndicators}
export type StateAvailability = {uf:UF;status:"available";version:string;row_count:number;published_at:string;synthetic:boolean}
  | {uf:UF;status:"unavailable";version:null;row_count:null;published_at:null;synthetic:null};
export interface Coverage {year:number;period:number;annex:"RREO-Anexo 01";available_count:number;states:StateAvailability[]}
export type ComparisonEntry=StateAvailability & {year:number;period:number;indicators:CompactIndicators|null};
export interface Comparison {year:number;period:number;annex:"RREO-Anexo 01";methodology:"rreo-anexo01-excluding-intra-v1";available_count:number;states:ComparisonEntry[]}
export interface History {uf:UF;year:number;period:number;annex:"RREO-Anexo 01";methodology:"rreo-anexo01-excluding-intra-v1";bimesters:ComparisonEntry[];years:ComparisonEntry[]}
export interface Status {status:"ready"|"awaiting_publication"|"not_configured";active_publications:number;last_publication_at:string|null;last_activation_at:string|null}
export class ApiError extends Error {
  constructor(public readonly status:number, message:string){super(message);this.name="ApiError";}
}
type Obj=Record<string,unknown>;
function object(v:unknown):asserts v is Obj {if(!v||typeof v!=="object"||Array.isArray(v))invalid();}
function invalid():never {throw new ApiError(502,"Resposta incompatível com o contrato de dados.");}
const str=(x:unknown):x is string=>typeof x==="string";
const nullableStr=(x:unknown)=>x===null||str(x);
const count=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;
function fields(v:Obj,keys:string[],check:(x:unknown)=>boolean){if(!keys.every(k=>check(v[k])))invalid();}
function identity(v:unknown){object(v);fields(v,["id","jurisdiction","source_uri"],str);if(!count(v.fiscal_year))invalid();}
function shared(v:unknown,allowSynthetic:boolean):asserts v is Obj {
  object(v);identity(v.publication);
  fields(v,["version","scope","published_at"],str);
  if(!count(v.row_count)||v.status!=="published"||typeof v.synthetic!=="boolean")invalid();
  if(v.synthetic&&!allowSynthetic)throw new ApiError(404,"Nenhuma publicação oficial disponível para esta consulta.");
}
function amounts(v:unknown){object(v);fields(v,STAGES.map(x=>x.key),isMoney);}
export function decodeFederal(v:unknown,allowSynthetic:boolean):Federal {
  shared(v,allowSynthetic);amounts(v.amounts_brl);
  if(!str(v.provenance)||!Array.isArray(v.functions))invalid();
  for(const f of v.functions){object(f);fields(f,["code","label"],str);if(!count(f.row_count))invalid();amounts(f.amounts_brl);}
  return v as unknown as Federal;
}
export function decodeExplore(v:unknown,allowSynthetic:boolean):FederalExplore {
  shared(v,allowSynthetic);amounts(v.amounts_brl);
  if(!str(v.provenance)||!str(v.group_by)||!isDimension(v.group_by)||!STAGES.some(s=>s.key===v.stage)||
     !count(v.group_count)||!count(v.limit)||!count(v.offset)||!Array.isArray(v.groups)||v.groups.length>v.limit)invalid();
  object(v.facets);object(v.filters);
  for(const [key,val] of Object.entries(v.filters))if(!isDimension(key)||!str(val)||!isCode(val))invalid();
  for(const [key,facet] of Object.entries(v.facets)){
    object(facet);if(!isDimension(key)||typeof facet.truncated!=="boolean"||!Array.isArray(facet.options)||facet.options.length>101)invalid();
    for(const option of facet.options){object(option);if(!str(option.code)||!str(option.label))invalid();}
  }
  for(const row of v.groups){object(row);fields(row,["code","label"],str);if(!count(row.row_count))invalid();amounts(row.amounts_brl);}
  return v as unknown as FederalExplore;
}
const stateStages=["approved","authorized","committed","liquidated"] as const;
function stateAmounts(v:unknown,paid=false){object(v);fields(v,paid?[...stateStages,"paid"]:[...stateStages],isMoney);}
function decodeStateFunctions(v:unknown,allowSynthetic:boolean):StateFunctions{
  shared(v,allowSynthetic);if(v.methodology!=="rreo-anexo02-excluding-intra-v1"||!str(v.provenance)||!Array.isArray(v.functions))invalid();
  stateAmounts(v.totals_brl);
  for(const f of v.functions){
    object(f);fields(f,["code","label"],str);stateAmounts(f.amounts_brl);object(f.subfunctions_reconciled);
    fields(f.subfunctions_reconciled,[...stateStages],x=>typeof x==="boolean");if(!Array.isArray(f.subfunctions))invalid();
    for(const sub of f.subfunctions){object(sub);if(!str(sub.label))invalid();stateAmounts(sub.amounts_brl);}
  }
  return v as unknown as StateFunctions;
}
function decodeNature(v:unknown,allowSynthetic:boolean):StateNature{
  shared(v,allowSynthetic);if(v.methodology!=="rreo-anexo01-gnd-excluding-intra-v1"||!str(v.provenance)||!Array.isArray(v.groups))invalid();
  for(const g of v.groups){object(g);fields(g,["code","label"],str);stateAmounts(g.amounts_brl,true);}
  return v as unknown as StateNature;
}
export function decodeState(v:unknown,allowSynthetic:boolean):State {
  shared(v,allowSynthetic);
  if(!str(v.provenance)||!count(v.limit)||v.limit<1||!count(v.offset)||!Array.isArray(v.cells))invalid();
  for(const c of v.cells){object(c);fields(c,["anexo","rotulo","coluna","cod_conta","conta"],nullableStr);if(!isReportValue(c.value))invalid();}
  if(!validIndicators(v.indicators,(v.publication as Identity).fiscal_year))invalid();
  return v as unknown as State;
}
export function decodePublication(v:unknown,allowSynthetic:boolean):Publication {
  shared(v,allowSynthetic);
  fields(v,["reviewed_at","manifest_sha256","review_reference"],str);
  if(!["SIOP","SICONFI"].includes(String(v.source))||typeof v.active!=="boolean"||!Array.isArray(v.captures)
     ||!nullableStr(v.annex)||!nullableStr(v.last_activated_at)||v.period!==null&&!count(v.period)
     ||v.checksum_verified!==null&&typeof v.checksum_verified!=="boolean")invalid();
  for(const c of v.captures){object(c);fields(c,["url","sha256","captured_at"],str);if(!count(c.bytes))invalid();}
  return v as unknown as Publication;
}
export function decodePublications(v:unknown,allowSynthetic:boolean):PublicationPage {
  object(v);if(!count(v.total)||!count(v.limit)||!count(v.offset)||!Array.isArray(v.items))invalid();
  // Nunca mostrar candidatos. Um back-end com modo sintético por engano não habilita a UI pública.
  const items=v.items.map(item=>decodePublication(item,allowSynthetic));
  return {total:v.total,limit:v.limit,offset:v.offset,items};
}
export function decodeCoverage(v:unknown,allowSynthetic:boolean):Coverage {
  object(v);
  if(!count(v.year)||v.year<2000||v.year>2200||!count(v.period)||v.period<1||v.period>6||
    v.annex!=="RREO-Anexo 01"||!count(v.available_count)||!Array.isArray(v.states)||v.states.length!==Object.keys(STATES).length)invalid();
  const seen=new Set<UF>();let available=0;
  for(const item of v.states){
    object(item);
    if(!str(item.uf)||!isUF(item.uf)||seen.has(item.uf))invalid();seen.add(item.uf);
    if(item.status==="unavailable"){
      if(item.version!==null||item.row_count!==null||item.published_at!==null||item.synthetic!==null)invalid();
    }else if(item.status==="available"){
      if(!str(item.version)||!(/^[A-Za-z0-9_-]{1,160}$/).test(item.version)||!count(item.row_count)||item.row_count<1||
         !str(item.published_at)||typeof item.synthetic!=="boolean"||item.synthetic&&!allowSynthetic)invalid();
      available++;
    }else invalid();
  }
  if(available!==v.available_count)invalid();
  return v as unknown as Coverage;
}
function comparisonBase(v:unknown):asserts v is Obj {
  object(v);if(!count(v.year)||v.year<2000||v.year>2200||!count(v.period)||v.period<1||v.period>6||v.annex!=="RREO-Anexo 01"||v.methodology!=="rreo-anexo01-excluding-intra-v1")invalid();
}
function decodeEntry(v:unknown,allowSynthetic:boolean):ComparisonEntry {
  object(v);if(!str(v.uf)||!isUF(v.uf)||!count(v.year)||v.year<2000||v.year>2200||!count(v.period)||v.period<1||v.period>6)invalid();
  if(v.status==="unavailable"){
    if(v.version!==null||v.row_count!==null||v.published_at!==null||v.synthetic!==null||v.indicators!==null)invalid();
  }else if(v.status==="available"){
    if(!str(v.version)||!(/^[A-Za-z0-9_-]{1,160}$/).test(v.version)||!count(v.row_count)||v.row_count<1||!str(v.published_at)||typeof v.synthetic!=="boolean"||v.synthetic&&!allowSynthetic||!validCompactIndicators(v.indicators,v.year))invalid();
  }else invalid();
  return v as unknown as ComparisonEntry;
}
export function decodeComparison(v:unknown,allowSynthetic:boolean):Comparison {
  comparisonBase(v);if(!count(v.available_count)||!Array.isArray(v.states)||v.states.length!==Object.keys(STATES).length)invalid();
  const states=v.states.map(e=>decodeEntry(e,allowSynthetic));
  if(new Set(states.map(e=>e.uf)).size!==states.length||states.some(e=>e.year!==v.year||e.period!==v.period)||states.filter(e=>e.status==="available").length!==v.available_count)invalid();
  return v as unknown as Comparison;
}
export function decodeHistory(v:unknown,allowSynthetic:boolean):History {
  comparisonBase(v);if(!str(v.uf)||!isUF(v.uf)||!Array.isArray(v.bimesters)||v.bimesters.length!==6||!Array.isArray(v.years)||v.years.length!==supportedYears.length)invalid();
  const b=v.bimesters.map(e=>decodeEntry(e,allowSynthetic)),y=v.years.map(e=>decodeEntry(e,allowSynthetic));
  if(b.some((e,i)=>e.uf!==v.uf||e.year!==v.year||e.period!==i+1)||y.some((e,i)=>e.uf!==v.uf||e.year!==supportedYears[i]||e.period!==v.period))invalid();
  const overlapping=y.find(e=>e.year===v.year);if(overlapping&&JSON.stringify(overlapping)!==JSON.stringify(b[(v.period as number)-1]))invalid();
  return v as unknown as History;
}
export function decodeStatus(v:unknown):Status {
  object(v);if(!["ready","awaiting_publication","not_configured"].includes(String(v.status))||!count(v.active_publications)||
    !nullableStr(v.last_publication_at)||!nullableStr(v.last_activation_at))invalid();
  return v as unknown as Status;
}
const allowSynthetic=import.meta.env.VITE_TEST_ALLOW_SYNTHETIC==="1";
const apiRoot=import.meta.env.BASE_URL+"api/v1/";
function url(path:string,params:Record<string,string>={}) {
  const p=new URLSearchParams(Object.entries(params).filter(([,v])=>v!==""));
  return apiRoot+path+(p.size?"?"+p:"");
}
async function get<T>(path:string,decoder:(data:unknown)=>T,signal:AbortSignal) {
  if(import.meta.env.VITE_STATIC_SNAPSHOT==="1"){
    const {staticRequest}=await import("./pagesTransport");
    let data:unknown;
    try{data=await staticRequest(path,signal);}
    catch(error){if(error instanceof DOMException&&error.name==="AbortError")throw error;
      if(error instanceof Error&&"status" in error&&typeof error.status==="number")throw new ApiError(error.status,error.message);
      throw new ApiError(502,"Não foi possível consultar o snapshot.");}
    return decoder(data);
  }
  const response=await fetch(path,{signal,credentials:"omit",headers:{Accept:"application/json"}});
  if(!response.ok)throw new ApiError(response.status,response.status===404?"Nenhuma publicação disponível para esta consulta.":response.status===429?"Limite temporário de consultas. Aguarde antes de tentar novamente.":response.status===503?"Dados temporariamente indisponíveis.":"Não foi possível carregar a consulta.");
  let data:unknown;try{data=await response.json();}catch{throw new ApiError(502,"Resposta de dados inválida.");}
  return decoder(data);
}
export const PAGE_SIZE=25;
export const api={
  status:(signal:AbortSignal)=>get(url("status"),decodeStatus,signal),
  publications:(page:number,signal:AbortSignal)=>get(url("publications",{limit:String(PAGE_SIZE),offset:String(page*PAGE_SIZE)}),v=>decodePublications(v,allowSynthetic),signal),
  publication:(version:string,signal:AbortSignal)=>get(url("publications/"+encodeURIComponent(version)),v=>decodePublication(v,allowSynthetic),signal),
  coverage:(s:Selection,signal:AbortSignal)=>get(url("states/"+s.year+"/rreo/"+s.period+"/coverage"),v=>{
    const data=decodeCoverage(v,allowSynthetic);
    if(data.year!==s.year||data.period!==s.period)invalid();
    return data;
  },signal),
  comparison:(s:Selection,signal:AbortSignal)=>get(url("states/"+s.year+"/rreo/"+s.period+"/comparison"),v=>{const d=decodeComparison(v,allowSynthetic);if(d.year!==s.year||d.period!==s.period)invalid();return d;},signal),
  history:(s:Selection,signal:AbortSignal)=>get(url("states/"+s.uf+"/"+s.year+"/rreo/"+s.period+"/history"),v=>{const d=decodeHistory(v,allowSynthetic);if(d.uf!==s.uf||d.year!==s.year||d.period!==s.period)invalid();return d;},signal),
  options:(s:Selection,dimension:Dimension,term:string,signal:AbortSignal)=>get(url("federal/"+s.year+"/options",{version:s.version,...s.classifications,function:s.function,dimension,term}),v=>{
    object(v);if(v.dimension!==dimension||!str(v.version)||s.version&&v.version!==s.version||typeof v.truncated!=="boolean"||!Array.isArray(v.options)||v.options.length>100)invalid();
    for(const o of v.options){object(o);if(!str(o.code)||!str(o.label))invalid();}
    return v as unknown as Facet;
  },signal),
  explore:(s:Selection,signal:AbortSignal)=>get(url("federal/"+s.year+"/explore",{version:s.version,...s.classifications,function:s.function,group_by:s.group,stage:s.stage,limit:String(PAGE_SIZE),offset:String(s.page*PAGE_SIZE)}),v=>{
    const d=decodeExplore(v,allowSynthetic);
    const wanted={...s.classifications,...(s.function?{function:s.function}:{})};
    if(d.publication.fiscal_year!==s.year||d.publication.jurisdiction!=="BR"||s.version&&d.version!==s.version||
      d.group_by!==s.group||d.stage!==s.stage||d.offset!==s.page*PAGE_SIZE||Object.keys(d.filters).length!==Object.keys(wanted).length||
      Object.entries(wanted).some(([k,val])=>d.filters[k as Dimension]!==val))invalid();
    return d;
  },signal),
  stateFunctions:(s:Selection,signal:AbortSignal)=>get(url("states/"+s.uf+"/"+s.year+"/rreo/"+s.period+"/functions",{version:s.functionVersion}),v=>{
    const d=decodeStateFunctions(v,allowSynthetic);
    if(d.publication.fiscal_year!==s.year||d.publication.jurisdiction!=="BR-"+s.uf||s.functionVersion&&d.version!==s.functionVersion)invalid();
    return d;
  },signal),
  stateNature:(s:Selection,signal:AbortSignal)=>get(url("states/"+s.uf+"/"+s.year+"/rreo/"+s.period+"/nature",{version:s.version}),v=>{
    const d=decodeNature(v,allowSynthetic);
    if(d.publication.fiscal_year!==s.year||d.publication.jurisdiction!=="BR-"+s.uf||s.version&&d.version!==s.version)invalid();
    return d;
  },signal),
  federal:(s:Selection,signal:AbortSignal)=>get(url("federal/"+s.year+"/overview",{version:s.version,function:s.function}),v=>decodeFederal(v,allowSynthetic),signal),
  state:(s:Selection,signal:AbortSignal)=>get(url("states/"+s.uf+"/"+s.year+"/rreo/"+s.period+"/cells",{version:s.version,account:s.account,limit:String(PAGE_SIZE),offset:String(s.page*PAGE_SIZE)}),v=>{
    const data=decodeState(v,allowSynthetic);
    if(data.publication.jurisdiction!=="BR-"+s.uf||data.publication.fiscal_year!==s.year||s.version&&data.version!==s.version||data.offset!==s.page*PAGE_SIZE||data.scope!=="report_cells_not_additive")invalid();
    return data;
  },signal),
};
export const testMode=allowSynthetic;
