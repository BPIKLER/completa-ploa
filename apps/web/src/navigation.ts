// SPDX-License-Identifier: AGPL-3.0-only
import type {Selection,View} from "./selection";

export const topics = [
  ["revenues","Receitas"], ["expenses","Despesas"], ["pib","PIB"], ["reserves","Reservas"], ["debt","Dívida"]
] as const;
export type Topic = typeof topics[number][0];
export type Scope = "federal" | "state";
export type Destination = {label:string; patch:Partial<Selection>; active:boolean};

export function scopeFor(s:Selection):Scope {
  if(["state","states","history","compare","legal"].includes(s.view))return "state";
  if(["federal","federal-compare"].includes(s.view))return "federal";
  return s.options?.scope==="state"?"state":"federal";
}
export function topicFor(s:Selection):Topic {
  switch(s.view){
    case "revenues":case "fiscal-result":return "revenues";
    case "debt":case "reserves":case "pib":return s.view;
    case "compare":case "history":return s.measure.includes("revenue")?"revenues":"expenses";
    case "legal":return s.options?.legal_side==="revenue"?"revenues":"expenses";
    default:return "expenses";
  }
}
export function destination(s:Selection,topic:Topic,scope:Scope,staticMode:boolean):Partial<Selection> {
  const sameTopic=topic===topicFor(s)&&s.view!=="sources";
  if(sameTopic&&scope===scopeFor(s))return {};
  if(topic==="pib"){
    const tab=s.options?.pib_view??"production";
    const valid=scope==="state"?tab!=="expenditure":tab!=="compare";
    return {view:"pib",options:{scope,pib_view:valid?tab:"production"},year:2026,period:5};
  }
  if(scope==="state"&&(topic==="expenses"||topic==="revenues")){
    const revenue=topic==="revenues";
    if(s.view==="compare"||s.view==="history"){
      const measure=s.measure.endsWith("_updated")?(revenue?"revenue_updated":"expense_updated"):
        s.measure.endsWith("_initial")?(revenue?"revenue_initial":"expense_initial"):
        s.measure.startsWith("pct_")?(revenue?"pct_revenue_realized":"pct_expense_paid"):
        revenue?"revenue_realized":"expense_paid";
      return {view:s.view,measure};
    }
    if(s.view==="legal")return {view:"legal",options:{legal_side:revenue?"revenue":"expense"}};
  }
  if(topic==="expenses"){
    if(scope==="federal")return {view:"federal"};
    return {view:scopeFor(s)==="state"&&s.view!=="states"?"state":"states",measure:"expense_paid"};
  }
  if(!staticMode&&topic==="revenues")return {view:"compare",measure:"revenue_realized"};
  const view=sameTopic&&s.view==="fiscal-result"?"fiscal-result":topic;
  return {view,options:{scope},period:5,year:2026};
}

export function subnav(s:Selection,staticMode:boolean):Destination[]{
  if(s.view==="sources")return [];
  const topic=topicFor(s),state=scopeFor(s)==="state",list:Destination[]=[];
  const add=(label:string,view:View,extra:Partial<Selection>={},selected=true)=>{
    const active=s.view===view&&selected;
    list.push({label,active,patch:active?{}:{view,...extra}});
  };
  const compare=(revenue:boolean)=>{
    const measure=s.measure.includes("revenue")===revenue?s.measure:revenue?"revenue_realized":"expense_paid";
    add("Comparar UFs","compare",{measure});
    add("Evolução","history",{measure});
    if(s.uf==="PR"&&s.year===2026)add("Proposta e lei · PR","legal",{uf:"PR",year:2026,period:5,options:{legal_side:revenue?"revenue":"expense"}});
  };
  if(topic==="expenses"){
    if(state){
      add("Escolher UF","states");
      add("Despesas · "+s.uf,"state");
      compare(false);
    }else{
      const carry=s.year===2026?{function:s.function,classifications:s.classifications,group:s.group}:{};
      add("Visão geral","federal",carry);
      if(staticMode)add("Comparar 2026 e 2027","federal-compare",carry);
    }
  }else if(topic==="revenues"){
    if(state){
      if(staticMode)add("Arrecadação","revenues",{options:{scope:"state"}});
      compare(true);
    }else{
      const mode=s.options?.fiscal_mode??"plan";
      for(const [k,label] of [["plan","Propostas 2026 e 2027"],["actual","Arrecadação"],["actual-plan","Realizado × proposta"]] as const)
        add(label,"revenues",{options:{fiscal_mode:k,scope:"federal"}},mode===k);
    }
    if(staticMode)add("Resultado fiscal","fiscal-result",{options:{scope:state?"state":"federal"}});
  }else if(topic==="pib"){
    const tab=s.options?.pib_view??"production";
    const choices:[string,string][]=state?[["production","Produção"],["income","Renda · 2021"],["compare","Comparar UFs"]]:
      [["production","Produção"],["expenditure","Despesa"],["income","Renda · 2021"]];
    for(const [key,label] of choices)add(label,"pib",{options:{pib_view:key}},tab===key);
  }else if(topic==="debt"&&!state){
    const tab=s.options?.debt_view??"stock";
    for(const [k,label] of [["stock","Saldo e composição"],["history","Histórico"],["plan","Juros e amortização"]] as const)
      add(label,"debt",{options:{debt_view:k}},tab===k);
  }
  return list;
}
