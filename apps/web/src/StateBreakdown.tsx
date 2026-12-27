import {closingMonth,reprice} from "./monthlyIpca";
import quality from "../../../docs/audits/fiscal-quality-2026.json";
import {api,ApiError,type StateStage} from "./api";
import {useRemote} from "./hooks";
import {formatBRL,STAGES,barWidth,parseCents,type Money} from "./domain";
import {optionState,type Selection} from "./selection";

const FUNCTION_STAGES=["approved","authorized","committed","liquidated"] as const;
const stageLabel=(key:string)=>STAGES.find(s=>s.key===key)?.label??key;
function ErrorNotice({error,retry}:{error:Error;retry:()=>void}){
  return <div className="notice" role="status">{error instanceof ApiError&&error.status===404?<p>Não há publicação revisada para este recorte.</p>:<><p>Não foi possível consultar o demonstrativo.</p><button className="button secondary" onClick={retry}>Tentar novamente</button></>}</div>;
}
export function StateBreakdown({selection:s,onChange,onEvidence}:{selection:Selection;onChange:(patch:Partial<Selection>)=>void;onEvidence:(v:string)=>void}){
  const [tab,setTab]=optionState(s,onChange,"state_breakdown","function");
  const [stageValue,setStage]=optionState(s,onChange,"state_stage","liquidated"),stage=stageValue as StateStage|"paid";
  const [filter,setFilter]=optionState(s,onChange,"state_search","");
  const [functional,retryFunction]=useRemote(tab==="function"?JSON.stringify([s.uf,s.year,s.period,s.functionVersion]):null,signal=>api.stateFunctions(s,signal));
  const [nature,retryNature]=useRemote(tab==="nature"?JSON.stringify([s.uf,s.year,s.period,s.version]):null,signal=>api.stateNature(s,signal));
  const activeStage=tab==="function"&&stage==="paid"?"liquidated":stage;
  const month=closingMonth(s.year,s.period);
  const adjusted=month&&s.options?.prices==="real"&&activeStage==="authorized";
  const display=(amount:Money)=>formatBRL(adjusted?reprice(amount,month!):amount);
  const active=tab==="function"?functional:nature;
  const rows=tab==="function"?(functional.kind==="ready"?functional.data.functions:[]):(nature.kind==="ready"?nature.data.groups:[]);
  const normalize=(v:string)=>v.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase();
  const filtered=rows.filter(r=>normalize(r.code+" "+r.label).includes(normalize(filter)));
  const value=(r:typeof rows[number]):Money=>(r.amounts_brl as Partial<Record<StateStage|"paid",Money>>)[activeStage]??null;
  const bridge=(quality.annexBridge as Record<string,Record<string,{a01:Money;a02:Money;difference:Money;reason:string}>>)[s.uf]?.[activeStage];
  const vals=filtered.map(value),known=vals.filter(v=>v!==null),sum=known.reduce<bigint>((n,v)=>n+(parseCents(v)??0n),0n);
  const abs=sum<0n?-sum:sum,subtotal=(sum<0n?"-":"")+String(abs/100n)+"."+String(abs%100n).padStart(2,"0");
  const max=rows.reduce<Money>((best,r)=>{const a=value(r);return a!==null&&(best===null||(parseCents(a)??0n)>(parseCents(best)??0n))?a:best;},null);
  return <section className="panel state-classification" aria-label="Classificações da despesa estadual">
    <div className="section-heading"><div><h2>Classificações da despesa</h2><p>Escolha área de atuação ou natureza econômica.</p></div></div>
    <div className="classification-tabs" role="group" aria-label="Classificação orçamentária">
      <button aria-pressed={tab==="function"} className={tab==="function"?"button primary":"button secondary"} onClick={()=>{setTab("function");setFilter("");}}>Função / subfunção</button>
      <button aria-pressed={tab==="nature"} className={tab==="nature"?"button primary":"button secondary"} onClick={()=>{setTab("nature");setFilter("");}}>Natureza da despesa</button>
    </div>
    <p className="footnote">{tab==="function"?"RREO Anexo 02 · exclui intra-orçamentárias; não informa pagamento. Subfunções aparecem somente quando conciliam com a função na etapa selecionada.":"RREO Anexo 01 · grupos de natureza, exceto intra-orçamentárias e refinanciamento. Não permite cruzamento com função/subfunção."}</p>
    {tab==="function"&&stage==="paid"&&<p className="notice" role="status">Pago não é informado por função no Anexo 02. Exibindo liquidado (direito do credor verificado), não pago. Sua escolha será restaurada na natureza.</p>}<div className="local-filters">
      <label className="field search-field"><span>Buscar classificação</span><input type="search" value={filter} onChange={e=>setFilter(e.target.value)} placeholder={tab==="function"?"Ex.: Saúde, Educação":"Ex.: Investimentos"}/></label>
      <label className="field"><span>Etapa da despesa</span><select value={activeStage} onChange={e=>setStage(e.target.value as StateStage|"paid")}>{[...FUNCTION_STAGES,...(tab==="nature"?["paid" as const]:[])].map(key=><option key={key} value={key}>{stageLabel(key)}</option>)}</select></label>
    </div>
    <p className="footnote">{adjusted?"Dotação atualizada a preços de agosto de 2026. O arredondamento de cada linha pode gerar diferenças de centavos.":"Valores nominais."}</p>
    {active.kind==="loading"&&<p className="notice" role="status">Consultando classificação…</p>}
    {active.kind==="error"&&<ErrorNotice error={active.error} retry={tab==="function"?retryFunction:retryNature}/>}
    {active.kind==="ready"&&<>
      <div className="classification-source"><span>{tab==="function"?"Anexo 02":"Anexo 01"} · {s.year} · {s.period}º bimestre {active.data.synthetic?"· Sintético":""}</span>
        <button className="text-button" onClick={()=>onEvidence(active.data.version)}>Evidências</button>
        {tab==="function"&&<button className="text-button" onClick={()=>onChange({functionVersion:s.functionVersion?"":active.data.version})}>{s.functionVersion?"Consultar versão ativa":"Fixar esta versão"}</button>}</div>
      {tab==="function"&&functional.kind==="ready"&&<div className="classification-total"><span>Total declarado · {stageLabel(activeStage)}</span><strong>{display(functional.data.totals_brl[activeStage as StateStage])}</strong></div>}
      {import.meta.env.VITE_STATIC_SNAPSHOT==="1"&&s.year===2026&&s.period===5&&bridge&&<p className="notice">Conferência em valores nominais · Anexo 01 {formatBRL(bridge.a01)} · Anexo 02 {formatBRL(bridge.a02)} · diferença {formatBRL(bridge.difference)}. {bridge.reason==="Sem explicação comprovada"?"Diferença sem explicação comprovada; aguardando revisão.":"Coincide com "+bridge.reason.toLowerCase()+"; verificação de composição, não causa comprovada."}</p>}
      {import.meta.env.VITE_STATIC_SNAPSHOT==="1"&&s.uf==="PR"&&s.year===2026&&s.period===5&&<details className="notice"><summary>Da lei à execução: por que o total muda?</summary><p>Lei consolidada R$ 81.565.933.314 − estatais R$ 2.689.028.924 − reserva RPPS R$ 1.309.787.373 − intraorçamentárias R$ 4.721.571.453 = Anexo 02 R$ 72.845.545.564. Menos refinanciamento R$ 240.795.758 = Anexo 01 R$ 72.604.749.806. Não representa corte na lei.</p></details>}
      {filter&&<p role="status">Subtotal das linhas informadas: {known.length?display(subtotal):"Não disponível"} · {filtered.length} classificações · {vals.length-known.length} valores não informados; total geral acima não muda.</p>}
      {!filtered.length?<p className="notice">Nenhuma classificação disponível nesse recorte.</p>:<div className="classification-results">
        {filtered.map(r=><article key={r.code} className="classification-result">
          <div className="classification-result-head"><strong>{r.code} · {r.label}</strong><strong>{display(value(r))}</strong></div>
          <div className="function-bar" aria-hidden="true"><span style={{width:barWidth(value(r),max)+"%"}}/></div>
          {"subfunctions" in r&&<details><summary>Subfunções</summary>{r.subfunctions_reconciled[activeStage as StateStage]?<ul>{r.subfunctions.filter(sub=>sub.amounts_brl[activeStage as StateStage]!==null).map(sub=><li key={sub.label}><span>{sub.label}</span><strong>{display(sub.amounts_brl[activeStage as StateStage])}</strong></li>)}</ul>:<p>Detalhamento não conciliado ou não informado nesta etapa.</p>}</details>}
        </article>)}
      </div>}
      <p className="footnote">Não some funções com suas subfunções. Ausência não equivale a zero. Barras usam a referência do conjunto completo, não apenas a busca.</p>
    </>}
  </section>;
}
