import {optionState,type Selection} from "./selection";
import audit from "../../../docs/audits/pr-2026-legal-reconciliation.json";
import {barWidth,formatBRL,formatCount,formatDate,percent} from "./domain";

// Fonte estática já auditada no repositório. Não é uma publicação ativa da API.
type Side="expense"|"revenue";
type Scope=keyof typeof audit.result.comparison.proposed_brl;
const {comparison,documents}=audit.result;
const scopes:[Scope,string][]=[
  ["fiscal","Orçamento fiscal"],["rpps","RPPS"],["investment","Investimentos das estatais"],
  ["fiscal_rpps","Fiscal + RPPS"],["consolidated","Consolidado"]
];
const executionMetrics=comparison.execution.indicators.metrics;
const executionOptions={
  expense:[
    ["expense_initial","Dotação inicial"],["expense_updated","Dotação atualizada"],["expense_committed","Empenhado"],
    ["expense_liquidated","Liquidado"],["expense_paid","Pago"]
  ],
  revenue:[["revenue_initial","Previsão inicial"],["revenue_updated","Previsão atualizada"],["revenue_realized","Realizada"]]
} as const;
const officialAudit="https://github.com/BPIKLER/completa-ploa/blob/main/docs/audits/pr-2026-legal-reconciliation.json";
const labels={PLOA:"Proposta orçamentária",LOA:"Lei nº 22.952/2025",RREO:"RREO · 5º bimestre"} as const;

export function LegalPilot({selection,go}:{selection:Selection;go:(p:Partial<Selection>)=>void}){
  const [sideValue,setSide]=optionState(selection,go,"legal_side","expense"),side=sideValue as Side;
  const [scopeValue,setScope]=optionState(selection,go,"legal_scope","consolidated"),scope=scopeValue as Scope;
  const proposed=comparison.proposed_brl[scope][side],approved=comparison.approved_brl[scope][side],delta=comparison.difference_brl[scope][side];
  const updated=side==="expense"?executionMetrics.expense_updated.value:executionMetrics.revenue_updated.value;
  const realized=side==="expense"?executionMetrics.expense_paid.value:executionMetrics.revenue_realized.value;
  const ratio=percent(realized,updated);
  return <section className="legal-pilot" aria-label="Prévia documental Paraná 2026">
    <div className="pilot-context"><div><span className="status-tag pilot-tag">Prévia documental · revisada no aplicativo</span><h2>Paraná <span>· 2026</span></h2><p>Valores extraídos dos documentos oficiais em 26/12/2026. Amostra fixa, não atualizada automaticamente.</p></div><a className="button secondary" href={officialAudit} target="_blank" rel="noreferrer">Recibos da auditoria ↗</a></div>
    <div className="local-filters pilot-filters">
      <fieldset className="segmented-field"><legend>Tipo de orçamento</legend><div className="segmented-options"><button type="button" aria-pressed={side==="expense"} onClick={()=>setSide("expense")}>Despesas</button><button type="button" aria-pressed={side==="revenue"} onClick={()=>setSide("revenue")}>Receitas</button></div></fieldset>
      <label className="field"><span>Recorte legal dos cartões</span><select value={scope} onChange={e=>setScope(e.target.value as Scope)}>{scopes.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <button className="text-button" onClick={()=>{setSide("expense");setScope("consolidated");}}>Restaurar filtros</button>
    </div>
    <div className="metrics legal-metrics">
      <article className="metric metric-proposed"><h3>Proposta (PLOA)</h3><strong className="amount">{formatBRL(proposed)}</strong><p>{scopes.find(([k])=>k===scope)?.[1]}</p></article>
      <article className="metric metric-approved"><h3>Lei aprovada (LOA)</h3><strong className="amount">{formatBRL(approved)}</strong><p>{scopes.find(([k])=>k===scope)?.[1]}</p></article>
      <article className="metric"><h3>Variação entre os documentos</h3><strong className="amount">{formatBRL(delta)}</strong><p>LOA menos PLOA</p></article>
    </div>
    <div className="legal-grid">
      <section className="panel"><div className="section-heading"><div><h2>Composição da lei aprovada</h2><p>{side==="expense"?"Despesas":"Receitas"} por componente, sem somar subtotais.</p></div></div>
        <div className="composition-stack" aria-hidden="true">{scopes.slice(0,3).map(([key])=><span key={key} className={"composition-"+key} style={{width:barWidth(comparison.approved_brl[key][side],comparison.approved_brl.consolidated[side])+"%"}}/>)}</div>
        {scopes.slice(0,3).map(([key,label])=><div className="composition-row" key={key}><span className={"composition-swatch composition-"+key}/><div><strong>{label}</strong><span>{percent(comparison.approved_brl[key][side],comparison.approved_brl.consolidated[side])??"Não disponível"}</span></div><strong>{formatBRL(comparison.approved_brl[key][side])}</strong></div>)}
        <p className="footnote">Consolidado: {formatBRL(comparison.approved_brl.consolidated[side])}.</p>
      </section>
      <section className="panel"><div className="section-heading"><div><h2>Execução informada no RREO</h2><p>Acumulado no 5º bimestre · perímetro próprio.</p></div></div>
        <div className="execution-summary"><div><strong>{ratio??"Não disponível"}</strong><p>{side==="expense"?"Pago":"Realizada"} / {side==="expense"?"dotação":"previsão"} atualizada</p></div><div className="metric-progress" aria-hidden="true"><span style={{width:barWidth(realized,updated)+"%"}}/></div></div>
        {executionOptions[side].map(([key,label])=><div className="execution-row" key={key}><span>{label}</span><strong>{formatBRL(executionMetrics[key].value)}</strong></div>)}
        <p className="footnote">O RREO exclui receitas e despesas intra-orçamentárias e refinanciamento. Não constitui percentual de execução da LOA acima.</p>
      </section>
    </div>
    <section className="panel"><div className="section-heading"><div><h2>Reconciliação por recorte</h2><p>Valores exatos em reais. Fiscal + RPPS e consolidado são subtotais, não novas dotações.</p></div></div>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Reconciliação PLOA e LOA"><table className="responsive-table legal-table" role="table"><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Recorte</th><th scope="col" role="columnheader" className="number-cell">PLOA</th><th scope="col" role="columnheader" className="number-cell">LOA</th><th scope="col" role="columnheader" className="number-cell">Diferença</th></tr></thead><tbody role="rowgroup">{scopes.map(([key,label])=><tr key={key} role="row" className={key==="consolidated"?"total-row":undefined}><th scope="row" role="rowheader">{label}</th>{(["proposed_brl","approved_brl","difference_brl"] as const).map((column,i)=><td role="cell" className="number-cell" key={column}><span className="mobile-label" aria-hidden="true">{["PLOA","LOA","Diferença"][i]}</span><span className="cell-value">{formatBRL(comparison[column][key][side])}</span></td>)}</tr>)}</tbody></table></div>
      <p className="footnote">A igualdade dos totais não prova igualdade das dotações individuais. Capturas em validação, sem aprovação no catálogo.</p>
    </section>
    <section className="panel"><div className="section-heading"><div><h2>Documentos e proveniência</h2><p>Os arquivos brutos não são incluídos nesta prévia; os recibos preservam o identificador de cada captura.</p></div></div>
      <div className="document-grid">{(Object.keys(labels) as (keyof typeof labels)[]).map(key=>{const d=documents[key];return <article className="document-card" key={key}><span className="document-label">{key}</span><h3>{labels[key]}</h3><p>{d.locator}</p>{d.captures.map(c=><details key={c.sha256}><summary>Dados da captura</summary><p>{formatDate(c.captured_at)} · {formatCount(c.bytes)} bytes</p><code className="break">{c.sha256}</code></details>)}<a href={d.captures[0]!.url} target="_blank" rel="noreferrer">Abrir fonte oficial ↗</a></article>})}</div>
    </section>
  </section>;
}
