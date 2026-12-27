import { isUF,STAGES,type Stage,type UF } from "./domain";
import {DIMENSIONS,isDimension,isCode,dimensionLabel,type Dimension,type Classifications} from "./classifications";
import {isMeasure,type Measure} from "./stateIndicators";
export type View="federal"|"states"|"state"|"sources"|"compare"|"history"|"legal"|"federal-compare"|"revenues"|"fiscal-result"|"debt"|"reserves"|"pib";
export interface Selection { view:View;year:number;uf:UF;period:number;version:string;function:string;account:string;page:number;stage:Stage;measure:Measure; classifications:Classifications; group:Dimension; functionVersion:string; options?:Record<string,string> }

const choices=(...values:string[])=>(v:string)=>values.includes(v);
const optionChecks:Record<string,(v:string)=>boolean>={
  pib_view:choices("production","expenditure","income","compare"),
  pib_period:choices("2026-Q3","2026-Q2","2026-Q1","2026-YTD","2025-Q4","2025-Q3","2025-Q2","2025-Q1","2025-YTD","2025","2024","2023","2022","2021"),
  pib_sector:choices("gdp","agriculture","industry","services","taxes"),
  base_stage:v=>STAGES.some(s=>s.key===v), prices:choices("real","nominal"), cmp_sort:choices("target","base","delta","decrease"),
  scope:choices("federal","state"), reserve_cut:choices("function","nature"), debt_view:choices("stock","history","plan"), fiscal_mode:choices("plan","actual","actual-plan"), revenue_category:choices("all","tax","other"),
  fiscal_month:v=>/^(0[1-9]|10)$/.test(v), debt_month:v=>/^202[56]-(0[1-9]|1[0-2])$/.test(v),
  state_debt_month:choices("2025-12","2026-04","2026-08"),
  state_breakdown:choices("function","nature"), state_stage:choices("approved","authorized","committed","liquidated","paid"), state_search:v=>v.length<=128,
  compare_region:v=>v.length<=40, compare_sort:choices("name","ascending","descending"), compare_search:v=>v.length<=128, compare_available:choices("0","1"),
  directory_search:v=>v.length<=128,directory_region:v=>v.length<=40,directory_available:choices("0","1"),
  legal_side:choices("expense","revenue"),legal_scope:choices("consolidated","fiscal","rpps","investment","fiscal_rpps"),
  snapshot:choices("2026-12-26")
};
export function optionState(s:Selection,go:(p:Partial<Selection>,replace?:boolean)=>void,key:string,fallback:string):[string,(v:string)=>void]{
  return [s.options?.[key]??fallback,v=>go({options:{[key]:v},page:0})];
}
const fiscalViews=["revenues","fiscal-result","debt","reserves"];
const stateViews=["states","state","compare","history"];

function numberIn(value:string|null,min:number,max:number,fallback:number) {
  if(value===null || !/^\d+$/.test(value))return fallback;
  const n=Number(value);return Number.isSafeInteger(n)&&n>=min&&n<=max?n:fallback;
}
export function readSelection(search:string):Selection {
  const p=new URLSearchParams(search);
  const view=p.get("view")??(import.meta.env.VITE_OFFLINE_PREVIEW==="1"?"legal":null),uf=p.get("uf")??"",stage=p.get("stage")??"",version=p.get("version")??"",fn=p.get("function")??"",measure=p.get("measure")??"";
  return {options:Object.fromEntries(Object.entries(optionChecks).flatMap(([k,check])=>{const v=p.get(k);return v!==null&&check(v)?[[k,v]]:[]})),view:view==="states"||view==="state"||view==="sources"||view==="compare"||view==="history"||view==="legal"||view==="federal-compare"||view==="revenues"||view==="fiscal-result"||view==="debt"||view==="reserves"||view==="pib"?view:"federal",year:view==="legal"?2026:numberIn(p.get("year"),2000,2200,2026),uf:view==="legal"?"PR":isUF(uf)?uf:"PR",
    period:view==="legal"?5:numberIn(p.get("period"),1,6,5),version:/^[A-Za-z0-9_-]{1,160}$/.test(version)?version:"",
    classifications:Object.fromEntries(DIMENSIONS.filter(d=>d.key!=="function").flatMap(d=>{const v=p.get(d.key);return v&&isCode(v)?[[d.key,v]]:[];})),
    group:isDimension(p.get("group")??"")?p.get("group") as Dimension:"function",
    functionVersion:/^[A-Za-z0-9_-]{1,160}$/.test(p.get("functionVersion")??"")?p.get("functionVersion")!:"",
    function:isCode(fn)?fn:"",account:(p.get("account")??"").slice(0,128),page:numberIn(p.get("page"),0,2000,0),
    stage:STAGES.some(s=>s.key===stage)?stage as Stage:"paid",measure:isMeasure(measure)?measure:"expense_paid"};
}
export function selectionSearch(s:Selection) {
  const p=new URLSearchParams({view:s.view,year:String(s.view==="legal"?2026:s.year)});
  if(s.view==="pib"){
    p.delete("year");
    if(s.options?.scope==="state"||s.uf!=="PR")p.set("uf",s.uf);
  }
  if(s.view==="states"||s.view==="compare"||s.view==="history")p.set("period",String(s.period));
  if(stateViews.includes(s.view)||fiscalViews.includes(s.view)||s.uf!=="PR"&&s.view!=="legal")p.set("uf",s.uf);
  if((s.view==="compare"||s.view==="history")&&s.measure!=="expense_paid")p.set("measure",s.measure);
  if(s.view==="state") { p.set("uf",s.uf);p.set("period",String(s.period));if(s.account)p.set("account",s.account);if(s.page)p.set("page",String(s.page));if(s.functionVersion)p.set("functionVersion",s.functionVersion); }
  if(s.view==="federal"||s.view==="federal-compare") {if(s.function)p.set("function",s.function);for(const d of DIMENSIONS){const v=s.classifications[d.key];if(v&&d.key!=="function")p.set(d.key,v);}if(s.stage!=="paid")p.set("stage",s.stage);if(s.group!=="function")p.set("group",s.group);if(s.page)p.set("page",String(s.page));}
  if(s.version&&(s.view==="state"||s.view==="federal"))p.set("version",s.version);
  for(const [k,v] of Object.entries(s.options??{})){
    if(k.startsWith("pib_")&&s.view!=="pib")continue;
    if(s.view==="pib"&&k!=="scope"&&!k.startsWith("pib_")&&k!=="prices")continue;
    if(optionChecks[k]?.(v)&&v!=="")p.set(k,v);
  }
  return "?"+p.toString();
}
export function changeSelection(s:Selection,patch:Partial<Selection>):Selection {
  const changed=["view","year","uf","period"].some(k=>k in patch && patch[k as keyof Selection]!==s[k as keyof Selection]);
  const updated={...s,...(changed?{version:"",function:"",account:"",page:0,classifications:{},group:"function" as Dimension,functionVersion:""}:{}),...patch};
  updated.options={...s.options,...patch.options};
  if(patch.view&&(fiscalViews.includes(patch.view)||patch.view==="pib")&&!patch.options?.scope){
    if(stateViews.includes(s.view))updated.options.scope="state";
    else if(["federal","federal-compare"].includes(s.view))updated.options.scope="federal";
  }
  if(patch.view&&["federal-compare",...fiscalViews].includes(patch.view)){updated.options.snapshot="2026-12-26";updated.year=2026;}
  if(patch.view&&["federal","federal-compare",...stateViews,"legal"].includes(patch.view))delete updated.options.scope;
  if(patch.view==="reserves")updated.period=5;
  if("account" in patch || "version" in patch||"classifications" in patch||"function" in patch||"group" in patch||"stage" in patch)updated.page=patch.page??0;
  return updated;
}

// Distingue parâmetros ausentes de links explicitamente inválidos. Não
// substituir uma versão histórica malformada pela publicação ativa.
export function selectionIssue(search:string):string|null {
  const p=new URLSearchParams(search);
  const within=(v:string,min:number,max:number)=>/^\d+$/.test(v)&&Number.isSafeInteger(Number(v))&&Number(v)>=min&&Number(v)<=max;
  const checks:Record<string,(v:string)=>boolean>={
    ...optionChecks,
    view:v=>["federal","states","state","sources","compare","history","legal","federal-compare","revenues","fiscal-result","debt","reserves","pib"].includes(v),
    measure:isMeasure,
    year:v=>within(v,2000,2200),
    uf:isUF,
    period:v=>within(v,1,6),
    version:v=>/^[A-Za-z0-9_-]{1,160}$/.test(v),
    function:v=>v===""||isCode(v),
    group:isDimension,
    functionVersion:v=>/^[A-Za-z0-9_-]{1,160}$/.test(v),
    ...Object.fromEntries(DIMENSIONS.filter(d=>d.key!=="function").map(d=>[d.key,isCode])),
    account:v=>v.length<=128,
    page:v=>within(v,0,2000),
    stage:v=>STAGES.some(s=>s.key===v),
  };
  for(const [key,check] of Object.entries(checks)){
    const values=p.getAll(key);
    if(values.length>1||values.length===1&&!check(values[0]!))return key;
  }
  if(["states","compare","history","legal","federal-compare","revenues","fiscal-result","debt","reserves","pib"].includes(p.get("view")??"")&&p.has("version"))return "version";
  if(["federal-compare",...fiscalViews].includes(p.get("view")??"")&&p.has("year")&&p.get("year")!=="2026")return "year";
  if(p.get("view")==="reserves"&&p.has("period")&&p.get("period")!=="5")return "period";
  if(p.get("view")==="pib"){
    const state=p.get("scope")==="state";
    if(p.get("pib_view")===(state?"expenditure":"compare"))return "pib_view";
    if(p.has("year")||p.has("period"))return "pib_period";
  }
  if(p.has("functionVersion")&&p.get("view")!=="state")return "functionVersion";
  if(p.get("view")==="legal"&&((p.has("year")&&p.get("year")!=="2026")||(p.has("uf")&&p.get("uf")!=="PR")||(p.has("period")&&p.get("period")!=="5")))return "legal";
  return null;
}


// Resumo do recorte visível mesmo quando os controles estão recolhidos no celular.
export function filterSummary(s:Selection):string {
  const parts=[String(s.year)];
  if(s.view==="state"||s.view==="history")parts.push(s.uf);
  if(["states","state","compare","history"].includes(s.view))parts.push(s.period+"º bimestre");
  if(s.view==="state"&&s.account)parts.push("Conta "+s.account);
  if(s.view==="federal"||s.view==="federal-compare"){if(s.function)parts.push("Função "+s.function);for(const d of DIMENSIONS){const v=s.classifications[d.key];if(v)parts.push(dimensionLabel(d.key)+" "+v);}}
  if((s.view==="federal"||s.view==="state")&&s.version)parts.push("Versão fixada");
  if(s.view==="state"&&s.functionVersion)parts.push("Anexo 02 fixado");
  return parts.join(" · ");
}
