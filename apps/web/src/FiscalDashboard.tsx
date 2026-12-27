// SPDX-License-Identifier: AGPL-3.0-only
import {PositionSwitch,PriceSwitch} from "./PriceSwitch";
import {type ReactNode} from "react";
import {formatBRL,parseCents,percent,barWidth,STATES,type Money,type UF} from "./domain";
import {IPCA_SOURCE,priceSeries,reprice,sumYtd} from "./monthlyIpca";
import {PROPOSAL_IPCA} from "./federalComparison";
import quality from "../../../docs/audits/fiscal-quality-2026.json";
import {optionState,type Selection} from "./selection";
type Query={selection:Selection;go:(p:Partial<Selection>)=>void};
type FiscalQuery=Query & {real:boolean};
import {useRemote} from "./hooks";
export type FiscalView="revenues"|"fiscal-result"|"debt";
export const isFiscalView=(v:string):v is FiscalView=>["revenues","fiscal-result","debt"].includes(v);
type Values=Record<string,Money>;
type Source={url:string;sha256:string;bytes:number;revenue_page?:number;fiscal_page?:number;series?:number;rows?:number;sheet?:string};
type Monthly={months:Record<string,Values>;source:Source};
type MonthlyBCB={months:Record<string,Values>;sources:Source[]};
type Proposal={revenue:Values;tax:Values;fiscal:Values;source:Source};
type State={revenue:Record<string,Values>;fiscal:Values;debt:Record<string,Values>;debtReconciled:Record<string,boolean|null>;sources:Record<string,Source>};
type Snapshot={schema:number;date:string;proposals:Record<"2026"|"2027",Proposal>;rtn:Monthly;central:MonthlyBCB;debt:Monthly;macroDebt:MonthlyBCB;states:Record<UF,State>};
type Item=[string,string];
const current:Item[]=[["tax","Impostos, taxas e contribuições de melhoria"],["contrib","Contribuições"],["patrimonial","Receita patrimonial"],["agro","Agropecuária"],["industrial","Industrial"],["services","Serviços"],["transfers","Transferências correntes"],["other","Outras receitas correntes"]];
const capital:Item[]=[["credit","Operações de crédito"],["sales","Alienação de bens"],["loans","Amortização de empréstimos"],["capitalTransfers","Transferências de capital"],["capitalOther","Outras receitas de capital"]];
const taxes:Item[]=[["import","Imposto de importação"],["ipi","IPI"],["ir","Imposto de renda"],["iof","IOF"],["selective","Imposto Seletivo"],["cbs","CBS"],["cofins","COFINS"],["pis","PIS/Pasep"],["csll","CSLL"],["cide","CIDE combustíveis"],["otherRfb","Demais administradas pela RFB"]];
const fiscal:Item[]=[["grossRevenue","Receita primária total"],["netRevenue","Receita primária líquida"],["primaryExpense","Despesa primária"],["primary","Resultado primário"],["compensation","Compensações · linha IX"],["adjusted","Resultado após compensações"],["target","Meta fiscal"],["interest","Juros nominais (competência)"],["nominal","Resultado nominal"]];
const debtFlows:Item[]=[["budgetInterest","Juros e encargos orçamentários"],["amortization","Amortização da dívida"],["refinancing","Refinanciamento (receita)"]];
const stateDebt:Item[]=[["gross","Dívida consolidada (DC)"],["deductions","Deduções"],["net","Dívida consolidada líquida (DCL)"],["rcl","RCL ajustada"],["limit","Limite publicado"],["ratio","DCL / RCL ajustada"]];
const actualRevenue:Item[]=[["grossRevenue","Receita primária total"],["rfb","Receita administrada pela RFB"],...taxes.filter(([k])=>!["selective","cbs"].includes(k)),["incentives","Incentivos fiscais"],["rgps","Arrecadação líquida RGPS"],["otherRevenue","Receitas não administradas pela RFB"],["concessions","Concessões e permissões"],["dividends","Dividendos e participações"],["server","Contribuições do servidor"],["resources","Exploração de recursos naturais"],["own","Receitas próprias"],["education","Salário-educação"],["fgts","Complemento FGTS · linha 27"],["otherNonRfb","Demais não administradas"],["transfers","Transferências por repartição"],["netRevenue","Receita primária líquida"]];
const toMoney=(n:bigint):Money=>(n<0n?"-":"")+String((n<0n?-n:n)/100n)+"."+String((n<0n?-n:n)%100n).padStart(2,"0");
const get=(obj:Values|undefined,key:string):Money=>obj?.[key]??null;
const diff=(a:Money,b:Money):Money=>{const x=parseCents(a),y=parseCents(b);return x===null||y===null?null:toMoney(y-x)};
const adjusted=(v:Money):Money=>{const n=parseCents(v);if(n===null)return null;const {numerator,denominator}=PROPOSAL_IPCA;return toMoney((n<0n?-1n:1n)*(((n<0n?-n:n)*numerator+denominator/2n)/denominator))};
const change=(a:Money,b:Money)=>{const x=parseCents(a),y=parseCents(b);if(x===null||y===null||x<=0n)return "—";const d=y-x,n=((d<0n?-d:d)*10000n+x/2n)/x;if(n===0n&&d!==0n)return d<0n?"Queda inferior a 0,01%":"Alta inferior a 0,01%";return (d<0n?"−":d>0n?"+":"")+String(n/100n)+","+String(n%100n).padStart(2,"0")+"%"};
const pct=(v:Money)=>v===null?"Não disponível":v.replace(".",",")+"%";
const monthLabel=(m:string)=>m.slice(5)+"/"+m.slice(0,4);
function Select({label,value,onChange,children}:{label:string;value:string;onChange:(v:string)=>void;children:ReactNode}){
  return <label className="field"><span>{label}</span><select aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>{children}</select></label>;
}
function Card({label,value,caption}:{label:string;value:ReactNode;caption?:string}){return <article className="metric"><h3>{label}</h3><strong className="amount">{value}</strong>{caption&&<p>{caption}</p>}</article>}
function Table({title,caption,heads,rows}:{title:string;caption?:string;heads:string[];rows:{key:string;label:ReactNode;cells:ReactNode[]}[]}){
 return <section className="panel fiscal-panel"><div className="section-heading"><div><h2>{title}</h2>{caption&&<p>{caption}</p>}</div></div><div className="table-wrap" role="region" tabIndex={0} aria-label={title}><table className="responsive-table" role="table"><thead role="rowgroup"><tr role="row"><th scope="col">Indicador</th>{heads.map(h=><th scope="col" className="number-cell" key={h}>{h}</th>)}</tr></thead><tbody role="rowgroup">{rows.map(r=><tr key={r.key} role="row"><th scope="row" role="rowheader"><span className="mobile-label">Indicador</span><span className="cell-value">{r.label}</span></th>{r.cells.map((c,i)=><td role="cell" className="number-cell" key={i}><span className="mobile-label">{heads[i]}</span><span className="cell-value">{c}</span></td>)}</tr>)}</tbody></table></div></section>
}
function Sources({sources}:{sources:{label:string;source:Source}[]}){
 return <section className="panel"><h2>Fontes oficiais e rastreabilidade</h2><details><summary>Consultar arquivos, referências e SHA-256</summary><div className="capture">{sources.map(({label,source:s})=><div key={label} className="fiscal-source"><a href={s.url} rel="noreferrer" target="_blank">{label} ↗</a>{s.revenue_page&&<p>PDF, página {s.revenue_page} (receitas), página {s.fiscal_page} (resultado fiscal).</p>}{s.series&&<p>Série SGS {s.series} · Banco Central · ODbL 1.0.</p>}{s.sheet&&<p>Planilha {s.sheet}</p>}<p>{s.bytes.toLocaleString("pt-BR")} bytes{s.rows!==undefined&&" · "+s.rows+" células"}</p><code className="break">{s.sha256}</code></div>)}</div></details><p>Fotografia de 26/12/2026, com as competências indicadas nas tabelas; data de recuperação e verificação nos recibos. Sujeita a revisões pela fonte. <a href={import.meta.env.BASE_URL+"data/fiscal.json"} download>Baixar dados estruturados originais (JSON)</a> · <a href={import.meta.env.BASE_URL+"data/fiscal-quality-2026.json"}>Complementos da auditoria (JSON)</a> · <a href={import.meta.env.BASE_URL+"data/fiscal-evidence.json"}>Recibos de recuperação por hash</a> · <a href={import.meta.env.BASE_URL+"data/fiscal-originais.zip"}>Originais recuperados (ZIP)</a>. Arquivos cuja edição não foi recuperada constam no recibo.</p></section>
}
function proposalCaption(value:Money,real:boolean) {
  return (real?"PLOA 2026 corrigido · ":"PLOA 2026 nominal · ")+formatBRL(real?adjusted(value):value);
}
function PlanTable({title,caption,items,a,b,real}:{title:string;caption?:string;items:Item[];a:Values;b:Values;real:boolean}){
 return <Table title={title} caption={caption} heads={["PLOA 2026",...(real?["2026 em preços de ago/2026"]:[]),"PLOA 2027","Diferença "+(real?"real":"nominal"),"Variação "+(real?"real":"nominal")]} rows={items.map(([key,label])=>{const x=get(a,key),y=get(b,key),base=real?adjusted(x):x;return {key,label,cells:[formatBRL(x),...(real?[formatBRL(base)]:[]),formatBRL(y),formatBRL(diff(base,y)),change(base,y)]}})} />
}
function ActualTable({title,caption,items,data,month,real}:{title:string;caption:string;items:Item[];data:Record<string,Values>;month:string;real:boolean}){
 return <Table title={title} caption={caption+" "+priceLabel(real)} heads={[interval(month,"2025"),interval(month,"2026"),"Variação "+(real?"real":"nominal")]} rows={items.map(([key,label])=>{const a=sumYtd(data,"2025",month,key),b=sumYtd(data,"2026",month,key);return {key,label,cells:[formatBRL(a),formatBRL(b),change(a,b)]}})}/>
}
function TimeTable({title,caption,data,items,limit=24,year}:{title:string;caption:string;data:Record<string,Values>;items:Item[];limit?:number;year?:string}){
 return <Table title={title} caption={caption} heads={items.map(([,label])=>label)} rows={Object.keys(data).filter(m=>!year||m.startsWith(year)).sort().reverse().slice(0,limit).map(m=>({key:m,label:monthLabel(m),cells:items.map(([k])=>k==="ratio"||k.endsWith("GDP")?pct(get(data[m],k)):formatBRL(get(data[m],k)))}))}/>
}
const monthNames=["jan.","fev.","mar.","abr.","mai.","jun.","jul.","ago.","set.","out.","nov.","dez."];
function interval(month:string,year:string){
  return (month==="01"?"Jan.":"Jan.–"+monthNames[Number(month)-1])+"/"+year;
}
function priceLabel(real:boolean){
  return real?"A preços de agosto/2026.":"Em valores nominais.";
}
type Basis="stateForecast"|"report"|"stateDebt"|"stocks"|"proposals"|"flows"|"result";
function basisFor(mode:FiscalView,selection:Selection):Basis {
  if(selection.options?.scope==="state")return mode==="debt"?"stateDebt":mode==="revenues"?"stateForecast":"report";
  if(mode==="debt")return selection.options?.debt_view==="plan"?"proposals":"stocks";
  if(mode==="fiscal-result")return "result";
  return (selection.options?.fiscal_mode??"plan")==="plan"?"proposals":"flows";
}
function MonetaryControls({real,onChange,basis}:{real:boolean;onChange:(value:string)=>void;basis:Basis}){
  const stocks=basis==="stocks"||basis==="stateDebt";
  const proposal=basis==="proposals"||basis==="result";
  if(basis==="stateForecast")return <PositionSwitch month="2026-10" label="previsão atualizada" real={real} onChange={onChange}/>;
  if(basis==="report")return <p className="notice">Valores nominais. Para corrigir pelo IPCA, precisamos dos valores de cada mês. Para este indicador, a série estadual disponível traz apenas o acumulado até outubro.</p>;
  return <div className="year-ipca fiscal-ipca">
    <PriceSwitch real={real} onChange={onChange}/>
    <p>{!real?"Valores de cada época, sem correção pela inflação.":stocks?"Saldos da dívida a preços de agosto/2026. Os percentuais permanecem como publicados.":proposal?"Propostas a preços de agosto/2026. O IPCA entre as propostas foi de "+PROPOSAL_IPCA.rate+".":"Cada mês foi convertido para preços de agosto/2026 antes da soma."}
    {real&&basis==="result"&&" O realizado também é corrigido mês a mês."}
    {real&&basis==="stateDebt"&&" A receita corrente líquida (RCL) e o limite permanecem em valores nominais."}</p>
    <details><summary>Como aplicamos o IPCA</summary>
      {proposal&&<p>O PLOA 2026 recebe o fator 1,0422 de agosto/2025 a agosto/2026. A proposta de 2027 já está no mês de referência. O cálculo usa a inflação observada entre as propostas. <a href={PROPOSAL_IPCA.table} target="_blank" rel="noreferrer">IBGE · SIDRA 1737 ↗</a></p>}
      {(!proposal||basis==="result")&&<p>Multiplicamos cada {stocks?"saldo":"valor mensal"} por 7.633,23 (índice de agosto/2026) e dividimos pelo índice do mês de origem. Arredondamos cada valor ao centavo. {stocks?"Um saldo em agosto/2026 permanece igual.":"A soma usa os meses já corrigidos. A proposta de 2027 tem como referência agosto/2026."} <a href={IPCA_SOURCE} target="_blank" rel="noreferrer">IBGE · IPCA mensal, pág. 15 ↗</a></p>}
    </details>
  </div>
}
function FederalRevenues({d,selection,go,real}:{d:Snapshot}&FiscalQuery){
 const mode=selection.options?.fiscal_mode??"plan";
 const [category,setCategory]=optionState(selection,go,"revenue_category","all"),[month,setMonth]=optionState(selection,go,"fiscal_month","10");
 const flows=priceSeries(d.rtn.months,"flow",mode!=="plan"&&real);
 const a=d.proposals["2026"],b=d.proposals["2027"];
 const items:Item[]=category==="tax"?[current[0]!]:category==="other"?[...current.slice(1),...capital,["refinancing","Refinanciamento"]]:[["total","Receita total"],["current","Receitas correntes"],...current,["capital","Receitas de capital"],...capital,["refinancing","Refinanciamento da dívida"]];
 return <><div className="fiscal-controls">{mode==="plan"?<Select label="Categoria de receita" value={category} onChange={setCategory}><option value="all">Todas as receitas</option><option value="tax">Receita tributária</option><option value="other">Demais receitas</option></Select>:<Select label="Até o mês" value={month} onChange={setMonth}>{Array.from({length:10},(_,i)=>String(i+1).padStart(2,"0")).map(m=><option key={m} value={m}>{monthLabel("2026-"+m)}</option>)}</Select>}</div>
 {mode==="plan"?<><div className="metrics fiscal-metrics"><Card label="Receita total · PLOA 2027 (referência geral)" value={formatBRL(get(b.revenue,"total"))} caption={proposalCaption(get(a.revenue,"total"),real)}/><Card label="Tributária · PLOA 2027 (referência geral)" value={formatBRL(get(b.revenue,"tax"))} caption={proposalCaption(get(a.revenue,"tax"),real)}/><Card label="Refinanciamento · PLOA 2027" value={formatBRL(get(b.revenue,"refinancing"))} caption={proposalCaption(get(a.revenue,"refinancing"),real)}/></div><p className="notice">O refinanciamento da dívida é uma receita financeira. Em 2027, representa 30,19% dos OFSS; com outras operações de crédito, 47,76%. Receita tributária dos OFSS: R$ 1,274 trilhão; receitas administradas pela RFB: R$ 2,223 trilhões (incluem contribuições). Não são parcelas somáveis.</p><PlanTable title="Receitas dos orçamentos Fiscal e da Seguridade Social (OFSS)" caption="Anexo I, por categoria econômica e origem. Subtotais não são parcelas adicionais: não some linhas de diferentes níveis. Operações de crédito excluem refinanciamento." items={items} a={a.revenue} b={b.revenue} real={real}/>{category!=="other"&&<PlanTable title="Tributos e contribuições administrados pela Receita Federal" caption="Quadro 10-A (ótica financeira, receita primária), em valores arredondados a R$ 100 mil. CBS e Imposto Seletivo têm classificação própria em 2027; ausência de linha não é zero. Não some a esta tabela os totais do OFSS." items={taxes} a={a.tax} b={b.tax} real={real}/>}</>:<><div className="metrics fiscal-metrics"><Card label={"Receita primária total · "+interval(month,"2026")} value={formatBRL(sumYtd(flows,"2026",month,"grossRevenue"))}/><Card label={"Receita líquida · "+interval(month,"2026")} value={formatBRL(sumYtd(flows,"2026",month,"netRevenue"))}/><Card label={"Receitas RFB · "+interval(month,"2026")} value={formatBRL(sumYtd(flows,"2026",month,"rfb"))}/></div>{mode==="actual-plan"?<Table title="Realizado 2026 × PLOA 2027 · receita primária" caption={"O caixa até o mês escolhido cobre apenas parte de 2026. A proposta de 2027 cobre o ano inteiro. Os períodos distintos impedem calcular crescimento anual. Fontes RTN e Quadro 10-A. "+priceLabel(real)} heads={["Realizado "+interval(month,"2026"),"PLOA 2027 anual"]} rows={([["grossRevenue","Receita primária total"],["netRevenue","Receita primária líquida"],...taxes] as Item[]).map(([key,label])=>({key,label,cells:[formatBRL(sumYtd(flows,"2026",month,key)),formatBRL(get({...b.fiscal,...b.tax},key))]}))}/>:<ActualTable real={real} title="Arrecadação efetiva e receitas primárias" caption="Tesouro Nacional (RTN), Governo Central, regime de caixa. Mesmo intervalo dos dois anos. Não equivale à receita total OFSS, que inclui receitas financeiras e intraorçamentárias." items={actualRevenue} data={flows} month={month}/>}<TimeTable title="Série mensal de receita primária" caption={"Valores de cada mês. "+priceLabel(real)+" "+(flows["2025-11"]&&flows["2025-12"]?"Jan.–dez. de 2025 e jan.–out. de 2026.":"Jan.–out. de cada ano; novembro e dezembro de 2025 ainda não carregados.")} items={[["grossRevenue","Receita total"],["netRevenue","Receita líquida"],["rfb","Administrada pela RFB"]]} data={flows}/></>}
 <Sources sources={[{label:"PLOA 2026 · Volume I",source:a.source},{label:"PLOA 2027 · Volume I",source:b.source},{label:"Resultado do Tesouro Nacional · outubro 2026",source:d.rtn.source}]}/></>
}
function FederalResult({d,selection,go,real}:{d:Snapshot}&FiscalQuery){
 const [month,setMonth]=optionState(selection,go,"fiscal_month","10");
 const treasury=priceSeries(d.rtn.months,"flow",real);
 const central=priceSeries(d.central.months,"flow",real);
 const a=d.proposals["2026"],b=d.proposals["2027"];
 return <><div className="metrics fiscal-metrics"><Card label="Primário previsto · PLOA 2027" value={formatBRL(get(b.fiscal,"primary"))} caption={proposalCaption(get(a.fiscal,"primary"),real)}/><Card label="Nominal previsto · PLOA 2027" value={formatBRL(get(b.fiscal,"nominal"))} caption={proposalCaption(get(a.fiscal,"nominal"),real)}/><Card label="Primário após compensações · 2027" value={formatBRL(get(b.fiscal,"adjusted"))} caption={proposalCaption(get(a.fiscal,"adjusted"),real)}/></div><p className="notice">A linha IX explica a passagem ao primário após compensações. Em 2026, a fórmula impressa VII − IX não reproduz o valor publicado (a soma aproxima R$ 34,5415 bi); preservamos o valor oficial. Meta e resultado não são a mesma coisa. Valores do Quadro 10-A têm precisão de R$ 100 mil.</p><PlanTable title="Resultado fiscal projetado" caption="Quadro 10-A, Governo Central. Positivo: superávit; negativo: déficit. Resultado nominal inclui juros. A meta e o resultado após compensações são conceitos distintos do primário sem ajustes." items={fiscal} a={a.fiscal} b={b.fiscal} real={real}/><div className="fiscal-controls"><Select label="Até o mês" value={month} onChange={setMonth}>{Array.from({length:10},(_,i)=>String(i+1).padStart(2,"0")).map(m=><option key={m} value={m}>{monthLabel("2026-"+m)}</option>)}</Select></div><div className="metrics fiscal-metrics"><Card label={"Resultado primário realizado · "+interval(month,"2026")} value={formatBRL(sumYtd(central,"2026",month,"primary"))}/><Card label={"Juros nominais realizados · "+interval(month,"2026")} value={formatBRL(sumYtd(central,"2026",month,"interest"))}/><Card label={"Resultado nominal realizado · "+interval(month,"2026")} value={formatBRL(sumYtd(central,"2026",month,"nominal"))}/></div><ActualTable real={real} title="Realizado abaixo da linha · Banco Central" caption="Governo Federal e Banco Central; NFSP sem desvalorização cambial. Sinal convertido para superávit positivo / déficit negativo." items={[["primary","Primário"],["interest","Juros"],["nominal","Nominal"]]} data={central} month={month}/><Table title="Realizado 2026 × PLOA 2027 · resultado fiscal" caption={"Realizado parcial até o mês selecionado e proposta anual de 2027. Conceitos abaixo da linha. "+priceLabel(real)} heads={["Realizado "+interval(month,"2026"),"PLOA 2027 anual"]} rows={([["primary","Resultado primário"],["interest","Juros nominais"],["nominal","Resultado nominal"]] as Item[]).map(([key,label])=>({key,label,cells:[formatBRL(sumYtd(central,"2026",month,key)),formatBRL(get(b.fiscal,key==="primary"?"primaryBelow":key))]}))}/><p className="notice">Diferença entre primário BCB e Tesouro no recorte: {formatBRL(diff(sumYtd(treasury,"2026",month,"primary"),sumYtd(central,"2026",month,"primary")))} (BCB menos Tesouro). Os métodos diferem; a conciliação integral não está demonstrada.</p><ActualTable real={real} title="Realizado acima da linha · Tesouro Nacional" caption="Governo Central, regime de caixa; ajustes metodológicos podem explicar diferenças entre os dois critérios." items={[["grossRevenue","Receita primária total"],["netRevenue","Receita líquida"],["primaryExpense","Despesa primária"],["primary","Resultado primário"]]} data={treasury} month={month}/><TimeTable title="Resultado fiscal mensal · Banco Central" caption={"Fluxos mensais. "+priceLabel(real)+" Nos dados originais, sete fechamentos diferem em R$ 10 mil entre primário + juros e nominal."} data={central} items={[["primary","Primário"],["interest","Juros"],["nominal","Nominal"]]}/><Sources sources={[{label:"PLOA 2026 · Quadro 10-A",source:a.source},{label:"PLOA 2027 · Quadro 10-A",source:b.source},{label:"RTN",source:d.rtn.source},...d.central.sources.map(s=>({label:"BCB · SGS "+s.series,source:s}))]}/></>
}
function FederalDebt({d,selection,go,real}:{d:Snapshot}&FiscalQuery){
  const [month,setMonth]=optionState(selection,go,"debt_month",Object.keys(d.debt.months).sort().at(-1)??"2026-10");
  const view=selection.options?.debt_view??"stock";
  const a=d.proposals["2026"],b=d.proposals["2027"];
  if(view==="plan")return <>
    <PlanTable title="Fluxos orçamentários da dívida" caption="Juros/encargos e amortização (Quadro 10-A) e receita de refinanciamento (Anexo I). Amortização inclui rolagem. Refinanciamento é receita financeira. Juros por competência diferem da dotação e do pagamento orçamentário. O grupo 6 soma R$ 2.658.836.445.323 em 2027. O Quadro 10-A é arredondado a R$ 100 mil. A fonte 1443 abrange mais subfunções que 841 e 842." items={debtFlows} a={{...a.fiscal,...a.revenue}} b={{...b.fiscal,...b.revenue}} real={real}/>
    <Sources sources={[{label:"PLOA 2026 · Volume I",source:a.source},{label:"PLOA 2027 · Volume I",source:b.source}]}/>
  </>;
  const debt=priceSeries(d.debt.months,"dpf",real),macroDebt=priceSeries(d.macroDebt.months,"macro",real);
  const x=debt[month],macro=macroDebt[month],original=d.debt.months[month];
  const historic=month.startsWith("2026")?debt["2025-"+month.slice(5)]:undefined;
  const sources=[{label:"Tesouro · Estoque da DPF em mercado",source:d.debt.source},...d.macroDebt.sources.map(s=>({label:"BCB · SGS "+s.series,source:s}))];
  return <>
    {view==="history"?<>
      <TimeTable title="Evolução da DPF" caption={"Estoque no encerramento de cada mês. "+priceLabel(real)} data={debt} items={[["total","DPF total"],["internal","Interna"],["external","Externa"]]}/>
      <TimeTable title="Indicadores de endividamento nacional" caption={"Valores do Banco Central. "+priceLabel(real)+" Percentuais do PIB conforme a publicação."} data={macroDebt} items={[["dbgg","DBGG"],["dbggGDP","DBGG / PIB"],["dlsp","DLSP"],["dlspGDP","DLSP / PIB"]]}/>
    </>:<>
      <div className="fiscal-controls"><Select label="Mês de posição da dívida" value={month} onChange={setMonth}>{Object.keys(debt).sort().reverse().map(m=><option key={m} value={m}>{monthLabel(m)}</option>)}</Select></div>
      <div className="metrics fiscal-metrics">
        <Card label="Dívida Pública Federal (DPF)" value={formatBRL(get(x,"total"))} caption={historic?"Variação "+(real?"real":"nominal")+" em 12 meses de "+change(get(historic,"total"),get(x,"total")):monthLabel(month)}/>
        <Card label="DPF interna" value={formatBRL(get(x,"internal"))}/>
        <Card label="DPF externa" value={formatBRL(get(x,"external"))}/>
      </div>
      <section className="panel"><h2>Composição da DPF em mercado</h2>
        {([["internal","Interna"],["external","Externa"]] as Item[]).map(([k,l])=><div className="stage-row" key={k}><strong>{l}</strong><div className="bar-track" aria-hidden="true"><span style={{width:barWidth(get(original,k),get(original,"total"))+"%"}}/></div><strong>{percent(get(original,k),get(original,"total"))??"—"}</strong></div>)}
        <p>Estoque no fim do mês. {priceLabel(real)} Exclui a carteira do Banco Central. Não some estoques mensais.</p>
      </section>
      <div className="metrics fiscal-metrics">
        <Card label="Dívida bruta do governo geral (DBGG)" value={formatBRL(get(macro,"dbgg"))} caption={pct(get(macro,"dbggGDP"))+" do PIB"}/>
        <Card label="Dívida líquida do setor público (DLSP)" value={formatBRL(get(macro,"dlsp"))} caption={pct(get(macro,"dlspGDP"))+" do PIB"}/>
      </div>
    </>}
    <p className="notice">A DBGG abrange as esferas federal, estadual e municipal. A DLSP considera ativos e passivos do setor público não financeiro e do Banco Central. Não some esses valores à DPF. Em outubro de 2026, as séries do SGS informam DBGG de 83,28% e DLSP de 69,34% do PIB. A nota de outubro informa 83,7% e 69,7%. As diferenças de versão ainda não foram conciliadas. <a href="https://www.bcb.gov.br/estatisticas/estatisticasfiscais">Nota e séries oficiais</a>.</p>
    <Sources sources={sources}/>
  </>;
}
function StateData({d,mode,uf,selection,go,real}:{d:Snapshot;mode:FiscalView;uf:UF}&FiscalQuery){
 const s=d.states[uf], [period,setPeriod]=optionState(selection,go,"state_debt_month","2026-08"),[category,setCategory]=optionState(selection,go,"revenue_category","all");
 const updated=(v:Money)=>real?reprice(v,"2026-10"):v;
 const forecast=real?"Previsão atualizada · IPCA":"Previsão atualizada";
 const isRevenue=mode==="revenues",isDebt=mode==="debt";
 const debt=priceSeries(s.debt,"rgf",real), v=debt[period];
 const stateDebtItems:Item[]=real?stateDebt.map(([k,label]):Item=>[k,["rcl","limit"].includes(k)?label+" (nominal)":label]):stateDebt;
 const stock=(u:UF,key:"gross"|"net")=>{
   const value=get(d.states[u].debt[period],key);
   return formatBRL(real?reprice(value,period):value);
 };
 const revenueItems:Item[]=category==="tax"?[current[0]!,["taxes","Impostos"],["fees","Taxas"],["improvement","Contribuição de melhoria"]]:category==="other"?[...current.slice(1),...capital]:[["total","Receitas exceto intraorçamentárias"],["current","Receitas correntes"],...current,["taxes","Impostos (parcela da tributária)"],["fees","Taxas (parcela da tributária)"],["improvement","Contribuição de melhoria (parcela da tributária)"],["capital","Receitas de capital"],...capital];
 const name=STATES[uf], sort=Object.keys(STATES).sort() as UF[];
 return <>{isRevenue?<><div className="metrics fiscal-metrics"><Card label="Receitas realizadas · jan.–out. 2026" value={formatBRL(get(s.revenue.total,"actual"))}/><Card label="Receitas tributárias realizadas · jan.–out." value={formatBRL(get(s.revenue.tax,"actual"))}/><Card label={forecast} value={formatBRL(updated(get(s.revenue.total,"updated")))}/></div><div className="fiscal-controls"><Select label="Categoria de receita" value={category} onChange={setCategory}><option value="all">Todas as receitas</option><option value="tax">Receita tributária</option><option value="other">Demais receitas</option></Select></div><Table title={"Receitas de "+name} caption={"RREO Anexo 01 · até outubro de 2026. "+(real?"Apenas a previsão atualizada está a preços de agosto de 2026. ":"Valores nominais. ")+"Receitas exceto intraorçamentárias. Não some subtotais aos componentes. Célula ausente não significa zero."} heads={["Previsão inicial",forecast,"Realizado Jan–Out","% da previsão nominal"]} rows={revenueItems.map(([k,label])=>{const r=s.revenue[k],a=get(r,"actual"),b=get(r,"updated");return {key:k,label,cells:[formatBRL(get(r,"initial")),formatBRL(updated(b)),formatBRL(a),percent(a,b)??"—"]}})}/><Table title="Comparação entre UFs" caption="Receitas realizadas em valores nominais, de janeiro a outubro de 2026." heads={["Receita total realizada","Receita tributária realizada"]} rows={sort.map(u=>({key:u,label:<><a href={d.states[u].sources[isRevenue?"revenue":isDebt?"debt":"fiscal"]?.url} target="_blank" rel="noreferrer">{STATES[u]} · fonte oficial</a></>,cells:[formatBRL(get(d.states[u].revenue.total,"actual")),formatBRL(get(d.states[u].revenue.tax,"actual"))]}))}/></>:isDebt?<><div className="fiscal-controls"><Select label="Posição do RGF" value={period} onChange={setPeriod}>{Object.keys(s.debt).sort().reverse().map(m=><option key={m} value={m}>{monthLabel(m)}</option>)}</Select></div><div className="metrics fiscal-metrics"><Card label="Dívida consolidada" value={formatBRL(get(v,"gross"))}/><Card label="Dívida consolidada líquida" value={formatBRL(get(v,"net"))}/><Card label="DCL / RCL ajustada" value={pct(get(v,"ratio"))} caption={"Percentual publicado pelo ente · "+monthLabel(period)}/></div><p className="notice">Limite publicado em valores nominais de {formatBRL(get(v,"limit"))}. Referência de 2 × RCL ajustada: {formatBRL(parseCents(get(v,"rcl"))===null?null:toMoney(2n*parseCents(get(v,"rcl"))!))}. {parseCents(get(v,"limit"))!==null&&parseCents(get(v,"rcl"))!==null&&parseCents(get(v,"limit"))!==2n*parseCents(get(v,"rcl"))!?"Divergência de referência: limite ainda não verificado; não é parecer jurídico.":"Conferência numérica da referência."} RGF Anexo 02 · Poder Executivo. {s.debtReconciled[period]===true?"DC − deduções = DCL nos dados originais.":"Reconciliação não confirmada; consulte o demonstrativo."} Uma DCL negativa significa deduções superiores à dívida consolidada, não ausência de dívida.</p><TimeTable title={"Posições da dívida · "+name} caption={"RGF do 2º quadrimestre de 2026. DC, deduções e DCL "+(real?"a preços de agosto/2026.":"em valores nominais.")} data={debt} items={stateDebtItems}/><Table title="Comparação das 27 UFs" caption={"RGF · posição "+monthLabel(period)+". "+priceLabel(real)+" Percentuais publicados pelas UFs."} heads={["DC","DCL","DCL / RCL ajustada"]} rows={sort.map(u=>({key:u,label:<><a href={d.states[u].sources[isRevenue?"revenue":isDebt?"debt":"fiscal"]?.url} target="_blank" rel="noreferrer">{STATES[u]} · fonte oficial</a></>,cells:[stock(u,"gross"),stock(u,"net"),pct(get(d.states[u].debt[period],"ratio"))]}))}/></>:<><div className="metrics fiscal-metrics"><Card label="Resultado primário sem RPPS" value={formatBRL(get(s.fiscal,"primary"))}/><Card label="Resultado nominal sem RPPS · acima da linha" value={formatBRL(get(s.fiscal,"nominal"))}/><Card label="Nominal sem RPPS · abaixo da linha ajustado" value={formatBRL(get(s.fiscal,"nominalBelow"))} caption="Método da variação da dívida e ajustes"/><Card label="Resultado primário com RPPS" value={formatBRL(get(s.fiscal,"primaryRPPS"))}/></div><p className="notice">Diferença entre métodos (abaixo menos acima): {formatBRL(diff(get(s.fiscal,"nominal"),get(s.fiscal,"nominalBelow")))}. {["AP","RR"].includes(uf)?"Os sinais se invertem: não classifique o ente por um único método. ":""} A conciliação das parcelas de ajuste é incompleta em 25 UFs; BA, MA, MT e RS requerem revisão. {uf==="PE"?"Parcela Pagos (c) não informada no primário com/sem RPPS.":uf==="DF"?"Saldo anterior rotulado 31/12/2024 na fonte, competência pendente de confirmação.":""}</p><Table title={"Resultado fiscal · "+name} caption="RREO Anexo 06, acumulado de janeiro a outubro de 2026. Acima da linha, exceto linha identificada. RPPS: regime próprio de previdência social." heads={["Realizado até o 5º bimestre"]} rows={([["primary","Primário sem RPPS (acima da linha)"],["nominal","Nominal sem RPPS (acima da linha)"],["primaryRPPS","Primário com RPPS (acima da linha)"],["nominalBelow","Nominal sem RPPS (abaixo da linha, ajustado)"]] as Item[]).map(([k,label])=>({key:k,label,cells:[formatBRL(get(s.fiscal,k))]}))}/><Table title="Comparação das 27 UFs" caption="Resultados sem RPPS (nominal pelos dois métodos); valores nominais acumulados no mesmo período." heads={["Primário","Nominal acima da linha","Nominal abaixo da linha ajustado"]} rows={sort.map(u=>({key:u,label:<><a href={d.states[u].sources[isRevenue?"revenue":isDebt?"debt":"fiscal"]?.url} target="_blank" rel="noreferrer">{STATES[u]} · fonte oficial</a></>,cells:[formatBRL(get(d.states[u].fiscal,"primary")),formatBRL(get(d.states[u].fiscal,"nominal")),formatBRL(get(d.states[u].fiscal,"nominalBelow"))]}))}/></>}<Sources sources={[{label:name+" · "+(isRevenue?"RREO Anexo 01":isDebt?"RGF Anexo 02":"RREO Anexo 06"),source:s.sources[isRevenue?"revenue":isDebt?"debt":"fiscal"]!}]}/></>
}
export function FiscalDashboard({mode,selection,go}:{mode:FiscalView}&Query){
 const state=selection.options?.scope==="state",uf=selection.uf,setUF=(uf:UF)=>go({uf});
 const [prices,setPrices]=optionState(selection,go,"prices",mode==="debt"||state?"nominal":"real");
 const basis=basisFor(mode,selection);
 const real=prices==="real"&&basis!=="report";
 const [remote,retry]=useRemote("fiscal-snapshot",async signal=>{const r=await fetch(import.meta.env.BASE_URL+"data/fiscal.json",{signal});if(!r.ok)throw Error("Dados ainda não disponíveis");const d=await r.json() as Snapshot;if(d.schema!==1||Object.keys(d.states).length!==27)throw Error("Snapshot incompatível");if(d.date!==quality.date)throw Error("Versão não conciliada com a auditoria"); for(const [m,v] of Object.entries(quality.FGTS))if(d.rtn.months[m]&&!("fgts" in d.rtn.months[m]!))d.rtn.months[m]!.fgts=v;for(const [u,v] of Object.entries(quality.contributions))d.states[u as UF].revenue.improvement=v;for(const y of ["2026","2027"] as const)d.proposals[y].fiscal.compensation=quality.adjustments[y];return d});
 if(remote.kind==="loading")return <div className="message" role="status">Carregando dados oficiais…</div>;
 if(remote.kind==="error")return <div className="message error-state" role="alert"><div><h2>Dados fiscais indisponíveis</h2><p>Nenhum valor substituído por estimativas.</p><button className="button secondary" onClick={retry}>Tentar novamente</button></div></div>;
 const d=remote.data;
 return <>
   {state&&<div className="fiscal-controls"><Select label="Unidade federativa" value={uf} onChange={v=>setUF(v as UF)}>{Object.entries(STATES).sort((a,b)=>a[1].localeCompare(b[1],"pt-BR")).map(([u,n])=><option key={u} value={u}>{n} ({u})</option>)}</Select></div>}
   <MonetaryControls real={real} onChange={setPrices} basis={basis}/>
   {state?<StateData key={mode+uf} d={d} mode={mode} uf={uf} selection={selection} go={go} real={real}/>:
     mode==="revenues"?<FederalRevenues d={d} selection={selection} go={go} real={real}/>:
     mode==="fiscal-result"?<FederalResult d={d} selection={selection} go={go} real={real}/>:
     <FederalDebt d={d} selection={selection} go={go} real={real}/>}
 </>
}
