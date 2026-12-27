// SPDX-License-Identifier: AGPL-3.0-only
import {PriceSwitch} from "./PriceSwitch";
import {useState} from "react";
import {DIMENSIONS,type Dimension,type Classifications} from "./classifications";
import {STAGES,formatBRL,formatCount,barWidth,parseCents,type Stage,type Money} from "./domain";
import {staticRequest} from "./pagesTransport";
import {useRemote} from "./hooks";
import {IPCA_SOURCE} from "./monthlyIpca";
import {optionState,type Selection} from "./selection";
import {PROPOSAL_IPCA,comparisonStatus,proposalReferences,type FederalComparisonResult,type FederalChange} from "./federalComparison";

function signed(v:Money){return v===null?"—":(parseCents(v)!>0n?"+":"")+formatBRL(v)}
function display(v:Money){return v===null?"—":formatBRL(v)}
function color(v:Money){return v!==null&&parseCents(v)!<0n?"change-negative":v!==null&&parseCents(v)!>0n?"change-positive":""}
export function FederalComparison({s,go}:{s:Selection;go:(patch:Partial<Selection>)=>void}){
  const [baseStage,setBaseStage]=optionState(s,go,"base_stage","proposed"),stage=baseStage as Stage;
  const group=s.group,setGroup=(group:Dimension)=>go({group});
  const filters:Classifications={...s.classifications,function:s.function};
  const page=s.page,setPage=(page:number)=>go({page});
  const [sort,setSort]=optionState(s,go,"cmp_sort","target"),[prices,setPrices]=optionState(s,go,"prices","real"),real=prices==="real";
  const [facetSearch,setFacetSearch]=useState("");
  const params=new URLSearchParams({base_stage:stage,group_by:group});
  for(const {key} of DIMENSIONS){if(filters[key])params.set(key,filters[key]!);}
  const path="/api/v1/federal-comparison?"+params;
  const [result,retry]=useRemote(path,signal=>staticRequest(path,signal) as Promise<FederalComparisonResult>);
  const [savedFacets,setSavedFacets]=useState<FederalComparisonResult["facets"]>();
  // Keep controls mounted during recalculation; refresh options when the new result arrives.
  const facets=result.kind==="ready"?result.data.facets:savedFacets;
  if(result.kind==="ready"&&savedFacets!==result.data.facets)setSavedFacets(result.data.facets);
  const isProposal=stage==="proposed", canAdjust=isProposal||stage==="approved"||stage==="congress_approved";
  const adjusted=canAdjust&&real;
  const referenceTitle=adjusted?"PLOA 2026 · preços de ago/2026":"PLOA 2026 nominal";
  const variationTitle=adjusted?"Variação real":"Variação nominal";
  const nominalLabel="2026 · "+STAGES.find(s=>s.key===stage)!.label+(canAdjust?"":" (até 26/12)");
  const baseLabel=nominalLabel+(adjusted?" · preços de ago/2026":""),targetLabel="2027 · Proposta (PLOA)";
  const baseValue=(r:FederalChange)=>adjusted?r.adjustedBase:r.base;
  const deltaValue=(r:FederalChange)=>r.classificationWarning?null:adjusted?r.realDelta:r.delta;
  const rateValue=(r:FederalChange)=>comparisonStatus(r,stage)?null:adjusted?r.realPercent:r.percent;
  function update(key:Dimension,value:string){if(key==="function")go({function:value});else go({classifications:{...s.classifications,[key]:value||undefined}})}
  function setBase(value:Stage){setBaseStage(value)}
  const advanced=DIMENSIONS.filter(d=>d.key!=="function");
  const applied=advanced.filter(d=>filters[d.key]).map(d=>d.label+" "+filters[d.key]);
  function facet(d:typeof DIMENSIONS[number]){
    const selected=filters[d.key]??"",norm=(v:string)=>v.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase();
    const options=(facets?.[d.key]??[]).filter(o=>d.key==="function"||o.code===selected||norm(o.code+" "+o.label).includes(norm(facetSearch)));
    return <label className="field" key={d.key}><span>{d.label}</span>
      <select aria-label={d.label} value={selected} onChange={e=>update(d.key,e.target.value)} disabled={!facets}>
        <option value="">Todos</option>
        {selected&&!options.some(o=>o.code===selected)&&<option value={selected}>{selected} · {facets?"sem correspondência":"carregando…"}</option>}
        {options.map(o=><option value={o.code} key={o.code}>{o.code}{o.label?" — "+o.label:""}</option>)}
      </select>
    </label>;
  }
  const keys=(row:FederalChange)=>["delta","decrease"].includes(sort)?parseCents(deltaValue(row)):sort==="base"?parseCents(baseValue(row)):parseCents(row.target);
  const groups=result.kind==="ready"?[...result.data.groups].sort((a,b)=>{
    const x=keys(a),y=keys(b);return x===null?y===null?0:1:y===null?-1:x===y?0:sort==="decrease"?(x<y?-1:1):x>y?-1:1;
  }):[];
  const max=groups.reduce<Money>((m,r)=>[baseValue(r),r.target].reduce<Money>((v,n)=>n!==null&&(v===null||parseCents(n)!>parseCents(v)!)?n:v,m),null);
  return <>
    <section className="panel year-comparison-controls" aria-label="Filtros da comparação">
      <div className="comparison-actions">
        <button className={"button "+(stage==="paid"?"primary":"secondary")} onClick={()=>setBase("paid")} aria-pressed={stage==="paid"}>Realizado 2026 × PLOA 2027</button>
        <button className={"button "+(stage==="proposed"?"primary":"secondary")} onClick={()=>setBase("proposed")} aria-pressed={stage==="proposed"}>PLOA 2026 × PLOA 2027</button>
      </div>
      <div className="year-comparison-grid">
        <label className="field"><span>Base · 2026</span><select aria-label="Base · 2026" value={stage} onChange={e=>setBase(e.target.value as Stage)}>{STAGES.map(s=><option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
        {facet(DIMENSIONS[0])}
        <label className="field"><span>Agrupar por</span><select aria-label="Agrupar por" value={group} onChange={e=>{setGroup(e.target.value as Dimension)}}>{DIMENSIONS.map(d=><option value={d.key} key={d.key}>{d.label}</option>)}</select></label>
      </div>
      <details className="year-comparison-filters">
        <summary>Mais filtros{applied.length>0?" · "+applied.join(" · "):""}</summary>
        <label className="field"><span>Buscar nos filtros adicionais</span><input type="search" value={facetSearch} onChange={e=>setFacetSearch(e.target.value)} placeholder="Código ou descrição"/></label>
        <div className="year-comparison-grid">{advanced.map(facet)}</div>
      </details>
      {(s.function||applied.length>0||facetSearch)&&<button className="text-button" onClick={()=>{setFacetSearch("");go({function:"",classifications:{},group:"function",page:0})}}>Limpar filtros</button>}
      <div className="year-ipca">
        {canAdjust?<><PriceSwitch real={real} onChange={setPrices}/>
        {adjusted?<p>{isProposal?<>IPCA de <strong>{PROPOSAL_IPCA.rate}</strong> entre as propostas, de setembro de 2025 a agosto de 2026.</>:<>Valores de 2026 corrigidos pelo IPCA desde {stage==="approved"?"a sanção da lei em janeiro de 2026":"a aprovação pelo Congresso em dezembro de 2025"} até agosto de 2026.</>}</p>
          :<p>Valores publicados em cada etapa, sem ajuste pela inflação.</p>}</>
          :<p>Valores nominais até 26/12/2026. {stage==="authorized"?"Ainda não há índice de dezembro para corrigir a dotação atualizada.":"A execução é parcial. A correção pelo IPCA exige os valores de cada mês, ausentes neste recorte."}</p>}
      </div>
      <p className="year-note">O PLOA 2027 é a proposta original para os Orçamentos Fiscal e da Seguridade Social.{stage==="paid"&&" Realizado indica o total pago até a coleta, antes do fechamento do ano."}</p>
    </section>
    {result.kind==="loading"?<section className="panel" role="status">Calculando comparação…</section>:result.kind==="error"?<section className="panel" role="alert"><h2>Comparação indisponível</h2><p>{result.error.message}</p><button className="button secondary" onClick={retry}>Tentar novamente</button></section>:<>
      <p role="status">Consulta atualizada · {formatCount(groups.length)} {groups.length===1?"classificação":"classificações"}.</p><section className="metrics year-comparison-metrics" aria-label="Totais comparados">
        <div className="metric"><h3>{baseLabel}</h3><div className="amount">{display(baseValue(result.data.total))}</div><p>{formatCount(result.data.baseRows)} linhas técnicas do arquivo (não programas)</p>{canAdjust&&<p>{adjusted?"Original: "+display(result.data.total.base):"Em preços de ago/2026: "+display(result.data.total.adjustedBase)}</p>}</div>
        <div className="metric"><h3>{targetLabel}</h3><div className="amount">{display(result.data.total.target)}</div><p>{formatCount(result.data.targetRows)} linhas técnicas do arquivo (não programas)</p></div>
        <div className="metric"><h3>{isProposal?"Diferença "+(adjusted?"real":"nominal"):"Diferença entre etapas"} (2027 − 2026)</h3><div className={"amount "+color(deltaValue(result.data.total))}>{signed(deltaValue(result.data.total))}</div><p>{rateValue(result.data.total)??comparisonStatus(result.data.total,stage)??"Variação percentual não calculável"}</p>{isProposal&&!result.data.total.classificationWarning&&<p>{adjusted?"Nominal: "+signed(result.data.total.delta)+(result.data.total.percent?" ("+result.data.total.percent+")":""):"Real: "+signed(result.data.total.realDelta)+(result.data.total.realPercent?" ("+result.data.total.realPercent+")":"")}</p>}</div>
      </section>
      <section className="panel comparison-panel">
        <div className="section-heading"><div><h2>Detalhamento por {DIMENSIONS.find(d=>d.key===group)!.label.toLowerCase()}</h2><p>{formatCount(groups.length)} {groups.length===1?"código":"códigos"} · comparação pelo código oficial</p></div><label className="field"><span>Ordenar por</span><select aria-label="Ordenar por" value={sort} onChange={e=>{setSort(e.target.value)}}><option value="target">Maior valor 2027</option><option value="base">Maior valor 2026</option><option value="delta">Maiores aumentos (diferença com sinal)</option><option value="decrease">Maiores reduções</option></select></label></div>
        <div className="year-legend"><span><i/>2026{adjusted?" · IPCA":""}</span><span><i/>2027</span></div>
        <div className="table-wrap"><table className="responsive-table comparison-table year-comparison-table"><thead><tr><th scope="col">Classificação</th><th scope="col">{baseLabel}</th><th scope="col">{targetLabel}</th><th scope="col">Diferença</th><th scope="col">Variação</th></tr></thead><tbody>{groups.slice(page*25,(page+1)*25).map(row=><tr key={row.code}>
          <th scope="row"><div>{row.code} · {row.targetLabel||row.baseLabel||"Sem descrição"}</div>{row.baseLabel&&row.targetLabel&&row.baseLabel!==row.targetLabel&&<small>2026: {row.baseLabel}</small>}<div className="year-bars" aria-hidden="true"><div style={{width:barWidth(baseValue(row),max)+"%"}}/><div style={{width:barWidth(row.target,max)+"%"}}/></div></th>
          <td className="number-cell"><span className="mobile-label">{baseLabel}</span><span className="cell-value">{display(baseValue(row))}</span></td>
          <td className="number-cell"><span className="mobile-label">{targetLabel}</span><span className="cell-value">{display(row.target)}</span></td>
          <td><span className="mobile-label">Diferença</span><span className={"cell-value "+color(deltaValue(row))}>{signed(deltaValue(row))}</span></td>
          <td><span className="mobile-label">Variação</span><span className="cell-value">{rateValue(row)??comparisonStatus(row,stage)??"—"}</span></td>
        </tr>)}</tbody></table></div>
        {!groups.length&&<p>Nenhum registro atende aos filtros.</p>}
        {groups.length>25&&<div className="comparison-actions year-pagination"><button className="button secondary" disabled={page===0} onClick={()=>setPage(page-1)}>Anterior</button><span>Página {page+1} de {Math.ceil(groups.length/25)}</span><button className="button secondary" disabled={(page+1)*25>=groups.length} onClick={()=>setPage(page+1)}>Próxima</button></div>}
      </section>
    </>}
    {isProposal&&<section className="panel">
      <h2>Três formas de ler o orçamento e a Saúde</h2>
      <p>Referências nacionais, independentes dos filtros. {adjusted?"Ambas as propostas estão em preços de agosto de 2026.":"Ambas as propostas estão em valores nominais."}</p>
      <div className="table-wrap"><table className="responsive-table">
        <thead><tr><th scope="col">Conceito</th><th scope="col">{referenceTitle}</th><th scope="col">PLOA 2027</th><th scope="col">{variationTitle}</th></tr></thead>
        <tbody>{proposalReferences(adjusted).map(row=><tr key={row.label}>
          <th scope="row">{row.label}</th>
          <td className="number-cell"><span className="mobile-label">{referenceTitle}</span><span className="cell-value">{display(row.base)}</span></td>
          <td className="number-cell"><span className="mobile-label">PLOA 2027</span><span className="cell-value">{display(row.target)}</span></td>
          <td><span className="mobile-label">{variationTitle}</span><span className="cell-value">{row.percent??"—"}</span></td>
        </tr>)}</tbody>
      </table></div>
      <p>Não some recortes sobrepostos. Função 99 (reservas) inclui outros tipos de despesa; natureza 9 tem outro universo. Fonte de recursos e esfera não estão disponíveis como filtros nesta fotografia.</p><p><a href="https://www.gov.br/planejamento/pt-br/assuntos/orcamento/orcamentos-anuais/2026/ploa/volume1ploa2026.pdf/@@display-file/file">Volume I 2026 (Quadro 8B, p. 339)</a> · <a href="https://www.gov.br/planejamento/pt-br/assuntos/orcamento/orcamentos-anuais/2027/volume1finalrev1ploa2027_momento5000_siopproducao202608281858.pdf/@@display-file/file">Volume I 2027 (Quadro 8B, p. 439)</a></p></section>}
    <details className="panel methodology"><summary>Fontes e critérios da comparação</summary><div><p>2026: fotografia auditada SIOP de 26/12/2026. 2027: proposta original do MPO, volumes III, IV (tomos 1 e 2) e V, conciliados com o total do Art. 3º; 420 UOs e 10.050 registros. O orçamento de investimento das estatais não integra essa comparação.</p><p>Os códigos unem as classificações dos exercícios; mudanças de descrição ou estrutura podem comprometer a equivalência de programas e ações. “—” indica ausência ou indisponibilidade, não zero. Exibimos a variação percentual apenas entre propostas comparáveis e com base positiva.</p>
      <p>O ajuste retrospectivo usa o IPCA de agosto de 2026, divulgado após a apresentação do PLOA 2027. Entre as propostas de 29/08/2025 e 31/08/2026, aplicamos o fator publicado de 1,0422. Para o autógrafo e a dotação inicial, dividimos o índice de agosto de 2026 pelo índice do mês da aprovação ou sanção. Arredondamos cada agregado ao centavo. O IPCA é um índice geral de preços ao consumidor, não um deflator específico dos insumos públicos. Não representa inflação futura no exercício 2027. A soma dos valores corrigidos linha a linha pode diferir do total corrigido por arredondamento.</p><p><a href={IPCA_SOURCE}>Índices mensais do IBGE</a> · <a href="https://www12.senado.leg.br/noticias/materias/2025/12/19/congresso-aprova-orcamento-de-r-6-5-trilhoes-e-r-61-bilhoes-em-emendas">Aprovação pelo Congresso, 19/12/2025</a> · <a href="https://www2.camara.leg.br/legin/fed/lei/2026/lei-15346-14-janeiro-2026-798659-publicacaooriginal-177794-pl.html">Lei 15.346, de 14/01/2026</a></p>
      <p><a href={PROPOSAL_IPCA.source} target="_blank" rel="noreferrer">IBGE · IPCA acumulado</a> · <a href={PROPOSAL_IPCA.table} target="_blank" rel="noreferrer">SIDRA · tabela 1737</a> · <a href="https://www.gov.br/planejamento/pt-br/assuntos/orcamento/orcamentos-anuais/2026/ploa/projeto-de-lei-orcamentaria-anual-2026" target="_blank" rel="noreferrer">Data do PLOA 2026</a> · <a href="https://www.gov.br/planejamento/pt-br/assuntos/orcamento/orcamentos-anuais/2027/ploa-2027" target="_blank" rel="noreferrer">Data do PLOA 2027</a></p><p><a href={import.meta.env.BASE_URL+"data/proposal2027.audit.json"}>Auditoria 2027 · SHA-256, documentos e páginas por UO</a> · <a href={import.meta.env.BASE_URL+"data/fontes-2026.zip"}>Evidências 2026</a> · <a href="https://www.gov.br/planejamento/pt-br/assuntos/orcamento/orcamentos-anuais/2027" target="_blank" rel="noreferrer">PLOA 2027 oficial</a></p></div></details>
  </>;
}
