import { isUF,STAGES,type Stage,type UF } from "./domain";
export type View="federal"|"state"|"sources";
export interface Selection { view:View;year:number;uf:UF;period:number;version:string;function:string;account:string;page:number;stage:Stage }
function numberIn(value:string|null,min:number,max:number,fallback:number) {
  if(value===null || !/^\d+$/.test(value))return fallback;
  const n=Number(value);return Number.isSafeInteger(n)&&n>=min&&n<=max?n:fallback;
}
export function readSelection(search:string):Selection {
  const p=new URLSearchParams(search);
  const view=p.get("view"),uf=p.get("uf")??"",stage=p.get("stage")??"",version=p.get("version")??"",fn=p.get("function")??"";
  return {view:view==="state"||view==="sources"?view:"federal",year:numberIn(p.get("year"),2000,2200,2027),uf:isUF(uf)?uf:"PR",
    period:numberIn(p.get("period"),1,6,6),version:/^[A-Za-z0-9_-]{1,160}$/.test(version)?version:"",
    function:/^\d{2}$/.test(fn)?fn:"",account:(p.get("account")??"").slice(0,128),page:numberIn(p.get("page"),0,2000,0),
    stage:STAGES.some(s=>s.key===stage)?stage as Stage:"paid"};
}
export function selectionSearch(s:Selection) {
  const p=new URLSearchParams({view:s.view,year:String(s.year)});
  if(s.view==="state") { p.set("uf",s.uf);p.set("period",String(s.period));if(s.account)p.set("account",s.account);if(s.page)p.set("page",String(s.page)); }
  if(s.view==="federal") {if(s.function)p.set("function",s.function);if(s.stage!=="paid")p.set("stage",s.stage);}
  if(s.version&&s.view!=="sources")p.set("version",s.version);
  return "?"+p.toString();
}
export function changeSelection(s:Selection,patch:Partial<Selection>):Selection {
  const changed=["view","year","uf","period"].some(k=>k in patch && patch[k as keyof Selection]!==s[k as keyof Selection]);
  const updated={...s,...(changed?{version:"",function:"",account:"",page:0}:{}),...patch};
  if("account" in patch || "version" in patch)updated.page=patch.page??0;
  return updated;
}
