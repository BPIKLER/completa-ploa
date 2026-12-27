// SPDX-License-Identifier: AGPL-3.0-only
import {useState} from "react";
import {ArrowDownToLine,ArrowUpFromLine,BookOpen,ChartColumnIncreasing,Check,ChevronDown,Landmark,Link2,MapPin,PiggyBank,Wallet} from "lucide-react";
import {changeSelection,selectionSearch,type Selection} from "./selection";
import {topics,topicFor,scopeFor,destination,subnav} from "./navigation";
import {STATES} from "./domain";

type Props={s:Selection;go:(patch:Partial<Selection>)=>void};
const icons={revenues:ArrowDownToLine,expenses:ArrowUpFromLine,pib:ChartColumnIncreasing,reserves:PiggyBank,debt:Wallet};
const snapshot=import.meta.env.VITE_STATIC_SNAPSHOT==="1";
export function BudgetNavigation({s,go}:Props){
  const topic=topicFor(s), scope=scopeFor(s), sources=s.view==="sources";
  const tabs=subnav(s,snapshot);
  const link=(patch:Partial<Selection>,active=false)=>({
    href:selectionSearch(changeSelection(s,patch)),
    "aria-current":active?"page" as const:undefined,
    onClick:(e:React.MouseEvent<HTMLAnchorElement>)=>{
      if(e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){e.preventDefault();go(patch);}
    }
  });
  return <header className="budget-header">
    <div className="budget-row identity-row">
      <a className="wordmark" {...link({view:"federal",function:"",group:"function",classifications:{},version:"",stage:"paid",page:0})} aria-label="Completa · Orçamento Aberto — Início">
        <span className="logo-bars" aria-hidden="true"><i/><i/><i/></span>
        <span>completa<span>.</span></span><small>Orçamento Aberto</small>
      </a>
      <nav className="topics" aria-label="Navegação principal">
        {topics.filter(([key])=>snapshot||key==="pib"||key==="expenses"||key==="reserves"||key==="revenues"&&scope==="state").map(([key,label])=>{
          const Icon=icons[key];
          return <a key={key} {...link(destination(s,key,scope,snapshot),!sources&&key===topic)}>
            <Icon size={19} aria-hidden="true"/>{label}
          </a>;
        })}
      </nav>
      <a className="source-link" {...link({view:"sources",options:{scope}},sources)}><BookOpen size={17} aria-hidden="true"/>Fontes</a>
    </div>
    {!sources&&<>
      <div className="scope-strip">
        <div className="budget-row">
          <nav className="scope-switch" aria-label={topic==="pib"?"Abrangência do PIB":"Esfera de governo"}>
            {topic==="revenues"&&!snapshot?<span className="scope-disabled">União indisponível na API local</span>:<a {...link(destination(s,topic,"federal",snapshot),scope==="federal")}><Landmark size={18} aria-hidden="true"/>{topic==="pib"?"Brasil":"União"}</a>}
            <a {...link(destination(s,topic,"state",snapshot),scope==="state")}><MapPin size={18} aria-hidden="true"/>Estados e DF</a>
          </nav>
          {topic==="pib"?<span className="data-date">IBGE · Contas {scope==="state"?"Regionais":"Nacionais"}</span>:snapshot&&<span className="data-date">Dados de 26/12/2026</span>}
        </div>
      </div>
      {tabs.length>1&&<div className="subnav-strip">
        <div className="budget-row">
          <nav aria-label="Consultas" className={"subnav"+(tabs.length>2?" has-select":"")}>
            {tabs.map(t=><a key={t.label} {...link(t.patch,t.active)}>{t.label}</a>)}
          </nav>
          {tabs.length>2&&<label className="subnav-select"><span>Consulta</span>
            <select aria-label="Consulta" value={tabs.findIndex(t=>t.active)} onChange={e=>go(tabs[Number(e.target.value)]!.patch)}>
              {tabs.map((t,i)=><option key={t.label} value={i}>{t.label}</option>)}
            </select><ChevronDown size={16} aria-hidden="true"/>
          </label>}
        </div>
      </div>}
    </>}
  </header>;
}

export function ShareLink({s}:{s:Selection}){
  const [copied,setCopied]=useState("");
  if(import.meta.env.VITE_OFFLINE_PREVIEW==="1")return null;
  const url=selectionSearch(s),done=copied===url;
  const copy=async()=>{
    try{await navigator.clipboard.writeText(location.href);setCopied(url)}
    catch{window.prompt("Copie o link desta consulta",location.href)}
  };
  return <button className="button secondary share-query" aria-label={done?"Link copiado":"Copiar link da consulta"} title="Copiar link da consulta" onClick={copy}>
    {done?<Check size={17} aria-hidden="true"/>:<Link2 size={17} aria-hidden="true"/>}<span aria-live="polite">{done?"Link copiado":"Copiar link"}</span>
  </button>;
}

export function pageIntro(s:Selection):[string,string]{
  const state=scopeFor(s)==="state",place=STATES[s.uf];
  switch(s.view){
    case "federal":return ["Orçamento federal","Despesas da União em "+s.year+" · Orçamentos Fiscal e da Seguridade Social"];
    case "federal-compare":return ["Despesas de 2026 e 2027","Compare a proposta de 2027 com o que foi planejado, aprovado ou pago em 2026."];
    case "revenues":return ["Receitas",state?place+" · De onde vieram os recursos de janeiro a outubro de 2026?":s.options?.fiscal_mode==="actual"?"Quanto o governo arrecadou no mesmo período de 2025 e 2026?":s.options?.fiscal_mode==="actual-plan"?"Arrecadação parcial de 2026 e previsão anual de 2027.":"Quanto a União prevê receber nas propostas de 2026 e 2027?"];
    case "fiscal-result":return ["Resultado fiscal",state?place+" · Receitas, despesas, juros e saldo fiscal.":"O que sobra ou falta após as despesas do Governo Central?"];
    case "debt":return ["Dívida pública",state?place+" · Dívida consolidada e limites estaduais.":s.options?.debt_view==="plan"?"Quanto a União prevê para juros, amortização e refinanciamento?":s.options?.debt_view==="history"?"Como o saldo da dívida mudou mês a mês?":"Quanto a União deve e como a dívida se divide?"];
    case "pib":return ["Produto Interno Bruto",s.options?.pib_view==="income"?"Como a renda gerada na produção se distribuiu em 2021?":s.options?.pib_view==="expenditure"?"Quem consumiu ou investiu e qual foi o saldo com o exterior?":s.options?.pib_view==="compare"?"Compare o tamanho e a composição das economias estaduais em 2024.":"O PIB mede o valor dos bens e serviços finais produzidos "+(state?"em cada estado e no DF.":"no Brasil.")];
    case "reserves":return ["Reservas",state?place+" · Valores reservados para imprevistos e previdência.":"Quanto a União reservou nas propostas de 2026 e 2027?"];
    case "states":return ["Orçamentos estaduais","Escolha um estado ou o Distrito Federal para consultar as despesas."];
    case "state":return [place,"Despesas acumuladas até o "+s.period+"º bimestre de "+s.year+"."];
    case "compare":return ["Comparar estados","Compare "+(topicFor(s)==="revenues"?"receitas":"despesas")+" das UFs no mesmo período."];
    case "history":return ["Evolução histórica",place+" · "+(topicFor(s)==="revenues"?"Receitas":"Despesas")+" acumuladas até cada bimestre."];
    case "legal":return ["Proposta e lei do Paraná","Compare os valores propostos e aprovados para 2026."];
    case "sources":return ["Fontes e publicações","Consulte os arquivos originais e confira como os valores foram calculados."];
  }
}
