// SPDX-License-Identifier: AGPL-3.0-only
import {useState} from "react";
import {DIMENSIONS,type Dimension,type Classifications} from "./classifications";
import {STAGES,formatBRL,formatCount,barWidth,parseCents,type Stage,type Money} from "./domain";
import {staticRequest} from "./pagesTransport";
import {useRemote} from "./hooks";
import {PROPOSAL_IPCA,type FederalComparisonResult,type FederalChange} from "./federalComparison";

function signed(v:Money){return v===null?"—":(parseCents(v)!>0n?"+":"")+formatBRL(v)}
function display(v:Money){return v===null?"—":formatBRL(v)}
function color(v:Money){return v!==null&&parseCents(v)!<0n?"change-negative":v!==null&&parseCents(v)!>0n?"change-positive":""}
export function FederalComparison(){
  const [stage,setStage]=useState<Stage>("paid"),[group,setGroup]=useState<Dimension>("function");
  const [filters,setFilters]=useState<Classifications>({}),[page,setPage]=useState(0),[sort,setSort]=useState("target"),[real,setReal]=useState(true);
  const params=new URLSearchParams({base_stage:stage,group_by:group});
  for(const {key} of DIMENSIONS){if(filters[key])params.set(key,filters[key]!);}
  const path="/api/v1/federal-comparison?"+params;
  const [result,retry]=useRemote(path,signal=>staticRequest(path,signal) as Promise<FederalComparisonResult>);
  const [savedFacets,setSavedFacets]=useState<FederalComparisonResult["facets"]>();
  // Keep controls mounted during recalculation; refresh options when the new result arrives.
  const facets=result.kind==="ready"?result.data.facets:savedFacets;
  if(result.kind==="ready"&&savedFacets!==result.data.facets)setSavedFacets(result.data.facets);
  const isProposal=stage==="proposed", adjusted=isProposal&&real;
  const nominalLabel="2026 · "+STAGES.find(s=>s.key===stage)!.label;
  const baseLabel=nominalLabel+(adjusted?" corrigida (IPCA)":""),targetLabel="2027 · Proposta (PLOA)";
  const baseValue=(r:FederalChange)=>adjusted?r.adjustedBase:r.base;
  const deltaValue=(r:FederalChange)=>adjusted?r.realDelta:r.delta;
  const rateValue=(r:FederalChange)=>adjusted?r.realPercent:r.percent;
  function update(key:Dimension,value:string){setFilters(f=>({...f,[key]:value||undefined}));setPage(0)}
  function setBase(value:Stage){setStage(value);setPage(0)}
  const keys=(row:FederalChange)=>sort==="delta"?parseCents(deltaValue(row)):sort==="base"?parseCents(baseValue(row)):parseCents(row.target);
  const groups=result.kind==="ready"?[...result.data.groups].sort((a,b)=>{
    const x=keys(a),y=keys(b);return x===null?y===null?0:1:y===null?-1:x===y?0:x>y?-1:1;
  }):[];
  const max=groups.reduce<Money>((m,r)=>[baseValue(r),r.target].reduce<Money>((v,n)=>n!==null&&(v===null||parseCents(n)!>parseCents(v)!)?n:v,m),null);
  return <>
    <section className="panel year-comparison-controls" aria-label="Filtros da comparação">
      <div className="section-heading"><div><h2>Compare o planejado e o realizado</h2><p>Orçamentos Fiscal e da Seguridade Social · {adjusted?"preços de agosto/2026":"valores nominais"}</p></div></div>
      <div className="comparison-actions">
        <button className={"button "+(stage==="paid"?"primary":"secondary")} onClick={()=>setBase("paid")} aria-pressed={stage==="paid"}>Realizado 2026 × PLOA 2027</button>
        <button className={"button "+(stage==="proposed"?"primary":"secondary")} onClick={()=>setBase("proposed")} aria-pressed={stage==="proposed"}>PLOA 2026 × PLOA 2027</button>
      </div>
      <div className="year-comparison-grid">
        <label className="field"><span>Base · 2026</span><select aria-label="Base · 2026" value={stage} onChange={e=>setBase(e.target.value as Stage)}>{STAGES.map(s=><option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
        <label className="field"><span>Comparação · 2027</span><select aria-label="Comparação · 2027" value="proposed" disabled><option value="proposed">Proposta original (PLOA)</option></select></label>
        <label className="field"><span>Agrupar por</span><select aria-label="Agrupar por" value={group} onChange={e=>{setGroup(e.target.value as Dimension);setPage(0)}}>{DIMENSIONS.map(d=><option value={d.key} key={d.key}>{d.label}</option>)}</select></label>
      </div>
      {isProposal&&<div className="year-ipca"><div className="comparison-actions" role="group" aria-label="Base monetária">
        <button className={"button "+(real?"primary":"secondary")} onClick={()=>{setReal(true);setPage(0)}} aria-pressed={real}>Valores reais · IPCA</button>
        <button className={"button "+(!real?"primary":"secondary")} onClick={()=>{setReal(false);setPage(0)}} aria-pressed={!real}>Valores nominais</button>
      </div><p>IPCA acumulado de set/2025 a ago/2026: <strong>{PROPOSAL_IPCA.rate}</strong> · fator 1,0422. Propostas publicadas em 29/08/2025 e 31/08/2026.</p><p>Correção retrospectiva por mês de referência; usa o IPCA de agosto/2026, divulgado posteriormente.</p></div>}
      <details className="year-comparison-filters" open>
        <summary>Filtros combináveis ({Object.values(filters).filter(Boolean).length} ativos)</summary>
        <div className="year-comparison-grid">{DIMENSIONS.map(d=>{
          const options=facets?.[d.key]??[],selected=filters[d.key]??"";
          return <label className="field" key={d.key}><span>{d.label}</span><select aria-label={d.label} value={selected} onChange={e=>update(d.key,e.target.value)} disabled={!facets}><option value="">Todos</option>{selected&&!options.some(o=>o.code===selected)&&<option value={selected}>{selected} · sem correspondência</option>}{options.map(o=><option value={o.code} key={o.code}>{o.code}{o.label?" — "+o.label:""}</option>)}</select></label>;
        })}</div>
        <button className="text-button" onClick={()=>{setFilters({});setGroup("function");setPage(0)}}>Limpar filtros</button>
      </details>
      <p className="year-note">Realizado = pago até a fotografia de 26/12/2026, não o encerramento do exercício. A proposta 2027 não é LOA sancionada nem execução. O ajuste pelo IPCA está disponível apenas entre as propostas; a execução exige datas dos pagamentos.</p>
    </section>
    {result.kind==="loading"?<section className="panel" role="status">Calculando comparação…</section>:result.kind==="error"?<section className="panel" role="alert"><h2>Comparação indisponível</h2><p>{result.error.message}</p><button className="button secondary" onClick={retry}>Tentar novamente</button></section>:<>
      <section className="metrics year-comparison-metrics" aria-label="Totais comparados">
        <div className="metric"><h3>{baseLabel}</h3><div className="amount">{display(baseValue(result.data.total))}</div><p>{formatCount(result.data.baseRows)} registros</p>{isProposal&&<p>{adjusted?"Original: "+display(result.data.total.base):"Corrigida: "+display(result.data.total.adjustedBase)}</p>}</div>
        <div className="metric"><h3>{targetLabel}</h3><div className="amount">{display(result.data.total.target)}</div><p>{formatCount(result.data.targetRows)} registros</p></div>
        <div className="metric"><h3>Diferença {adjusted?"real":"nominal"} (2027 − 2026)</h3><div className={"amount "+color(deltaValue(result.data.total))}>{signed(deltaValue(result.data.total))}</div><p>{rateValue(result.data.total)??"Variação percentual não calculável"}</p>{isProposal&&<p>{adjusted?"Nominal: "+signed(result.data.total.delta)+" ("+result.data.total.percent+")":"Real: "+signed(result.data.total.realDelta)+" ("+result.data.total.realPercent+")"}</p>}</div>
      </section>
      <section className="panel comparison-panel">
        <div className="section-heading"><div><h2>Detalhamento por {DIMENSIONS.find(d=>d.key===group)!.label.toLowerCase()}</h2><p>{formatCount(groups.length)} códigos · comparação pelo código oficial</p></div><label className="field"><span>Ordenar por</span><select aria-label="Ordenar por" value={sort} onChange={e=>{setSort(e.target.value);setPage(0)}}><option value="target">Maior valor 2027</option><option value="base">Maior valor 2026</option><option value="delta">Maior diferença</option></select></label></div>
        <div className="year-legend"><span><i/>2026{adjusted?" corrigida":""}</span><span><i/>2027</span></div>
        <div className="table-wrap"><table className="responsive-table comparison-table year-comparison-table"><thead><tr><th scope="col">Classificação</th><th scope="col">{baseLabel}</th><th scope="col">{targetLabel}</th><th scope="col">Diferença</th><th scope="col">Variação</th></tr></thead><tbody>{groups.slice(page*25,(page+1)*25).map(row=><tr key={row.code}>
          <th scope="row"><div>{row.code} · {row.targetLabel||row.baseLabel||"Sem descrição"}</div>{row.baseLabel&&row.targetLabel&&row.baseLabel!==row.targetLabel&&<small>2026: {row.baseLabel}</small>}<div className="year-bars" aria-hidden="true"><div style={{width:barWidth(baseValue(row),max)+"%"}}/><div style={{width:barWidth(row.target,max)+"%"}}/></div></th>
          <td className="number-cell"><span className="mobile-label">{baseLabel}</span><span className="cell-value">{display(baseValue(row))}</span></td>
          <td className="number-cell"><span className="mobile-label">{targetLabel}</span><span className="cell-value">{display(row.target)}</span></td>
          <td><span className="mobile-label">Diferença</span><span className={"cell-value "+color(deltaValue(row))}>{signed(deltaValue(row))}</span></td>
          <td><span className="mobile-label">Variação</span><span className="cell-value">{rateValue(row)??"—"}</span></td>
        </tr>)}</tbody></table></div>
        {!groups.length&&<p>Nenhum registro atende aos filtros.</p>}
        {groups.length>25&&<div className="comparison-actions year-pagination"><button className="button secondary" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Anterior</button><span>Página {page+1} de {Math.ceil(groups.length/25)}</span><button className="button secondary" disabled={(page+1)*25>=groups.length} onClick={()=>setPage(p=>p+1)}>Próxima</button></div>}
      </section>
    </>}
    <section className="panel"><h2>Fontes e critérios</h2><p>2026: fotografia auditada SIOP de 26/12/2026. 2027: proposta original do MPO, volumes III, IV (tomos 1 e 2) e V, conciliados com o total do Art. 3º; 420 UOs e 10.050 registros. O orçamento de investimento das estatais não integra essa comparação.</p><p>Os códigos unem as classificações dos exercícios; mudanças de descrição ou estrutura podem comprometer a equivalência de programas e ações. “—” indica ausência ou indisponibilidade, não zero. A variação é calculada sobre base positiva. Na visão real, multiplica-se a proposta de 2026 por 1,0422 e compara-se com a de 2027; todos os filtros e agrupamentos usam o mesmo fator, com arredondamento por agregado ao centavo. O IPCA é um índice geral de preços ao consumidor, não um deflator específico dos insumos públicos. Não representa inflação futura no exercício 2027.</p><p><a href={PROPOSAL_IPCA.source} target="_blank" rel="noreferrer">IBGE · IPCA acumulado</a> · <a href={PROPOSAL_IPCA.table} target="_blank" rel="noreferrer">SIDRA · tabela 1737</a> · <a href="https://www.gov.br/planejamento/pt-br/assuntos/orcamento/orcamentos-anuais/2026/ploa/projeto-de-lei-orcamentaria-anual-2026" target="_blank" rel="noreferrer">Data do PLOA 2026</a> · <a href="https://www.gov.br/planejamento/pt-br/assuntos/orcamento/orcamentos-anuais/2027/ploa-2027" target="_blank" rel="noreferrer">Data do PLOA 2027</a></p><p><a href={import.meta.env.BASE_URL+"data/proposal2027.audit.json"}>Auditoria 2027 · SHA-256, documentos e páginas por UO</a> · <a href={import.meta.env.BASE_URL+"data/fontes-2026.zip"}>Evidências 2026</a> · <a href="https://www.gov.br/planejamento/pt-br/assuntos/orcamento/orcamentos-anuais/2027" target="_blank" rel="noreferrer">PLOA 2027 oficial</a></p></section>
  </>;
}
