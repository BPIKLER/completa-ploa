// SPDX-License-Identifier: AGPL-3.0-only
import {PriceSwitch} from "./PriceSwitch";
import {api} from "./api";
import {formatBRL, parseCents, STATES, type Amounts, type Money, type UF} from "./domain";
import {adjustStage, comparisonStatus, PROPOSAL_IPCA, type FederalComparisonResult} from "./federalComparison";
import {useRemote} from "./hooks";
import {IPCA_SOURCE, reprice} from "./monthlyIpca";
import {staticRequest} from "./pagesTransport";
import {pensionBalances, reconcileReserves, reserveBalances, reserveQuery, stateColumns} from "./reserveData";
import {optionState, type Selection} from "./selection";

type Query={s:Selection;go:(patch:Partial<Selection>)=>void};
const snapshot=import.meta.env.VITE_STATIC_SNAPSHOT==="1";
const orderedStates=Object.entries(STATES).sort((a,b)=>a[1].localeCompare(b[1],"pt-BR"));

function Unavailable({retry}:{retry:()=>void}){
  return <div className="notice" role="alert"><p>Não foi possível consultar as reservas deste período.</p>
    <button className="button secondary" onClick={retry}>Tentar novamente</button></div>;
}

function AmountsTable({title,first,second,rows}:{title:string;first:string;second:string;rows:[string,Money,Money][]}){
  return <div className="table-wrap"><table className="responsive-table" aria-label={title}>
    <thead><tr><th scope="col">{title}</th><th scope="col">{first}</th><th scope="col">{second}</th></tr></thead>
    <tbody>{rows.map(([label,x,y])=><tr key={label}>
      <th scope="row">{label}</th>
      <td className="number-cell"><span className="mobile-label" aria-hidden="true">{first}</span><span className="cell-value">{formatBRL(x)}</span></td>
      <td className="number-cell"><span className="mobile-label" aria-hidden="true">{second}</span><span className="cell-value">{formatBRL(y)}</span></td>
    </tr>)}</tbody>
  </table></div>;
}

function LegalAmounts({amounts,real}:{amounts:Amounts;real:boolean}){
  const display=(stage:"approved"|"congress_approved")=>real?adjustStage(stage,amounts[stage]):amounts[stage];
  return <>
    <p>{real?<>O <a href={IPCA_SOURCE}>IPCA</a> traz o valor aprovado pelo Congresso e a dotação inicial a preços de agosto de 2026.</>:"Valores nominais do Congresso e da lei sancionada."}</p>
    <AmountsTable title="Orçamento federal" first="Congresso · dez/2025" second="Lei inicial · jan/2026" rows={[
      [real?"Valores corrigidos":"Valores nominais",display("congress_approved"),display("approved")]
    ]}/>
    <div className="classification-total"><span>Dotação atualizada · nominal</span><strong>{formatBRL(amounts.authorized)}</strong></div>
    <p className="footnote">{real&&"A série do IPCA termina em novembro de 2026, antes da posição de dezembro. "}Uma redução da reserva, por si só, não comprova pagamento.</p>
  </>;
}

function FederalReserves({s,go}:Query) {
  const [cut,setCut]=optionState(s,go,"reserve_cut","function");
  const [prices,setPrices]=optionState(s,go,"prices","real");
  const real=prices==="real",byNature=cut==="nature";
  const {selection,path}=reserveQuery(s);
  const [budget,retryBudget]=useRemote(JSON.stringify([cut,s.year]),signal=>api.explore(selection,signal));
  const showComparison=snapshot&&s.year===2026;
  const [comparison,retryComparison]=useRemote(showComparison?path:null,signal=>staticRequest(path,signal) as Promise<FederalComparisonResult>);
  const first=real?"PLOA 2026 a preços de ago/2026":"PLOA 2026 nominal";
  const total=comparison.kind==="ready"?comparison.data.total:null;
  const delta=total&&!total.classificationWarning?(real?total.realDelta:total.delta):null;

  return <>
    <section className="panel fiscal-panel" aria-label="Critério de reserva">
      <div className="classification-tabs" role="group" aria-label="Classificação da reserva">
        <button className={"button "+(byNature?"secondary":"primary")} aria-pressed={!byNature} onClick={()=>setCut("function")}>Por finalidade · Função 99</button>
        <button className={"button "+(byNature?"primary":"secondary")} aria-pressed={byNature} onClick={()=>setCut("nature")}>Por natureza · GND 9</button>
      </div>
      <p>{byNature?"O grupo de natureza da despesa 9 exclui os valores classificados como pessoal ou investimentos.":"A função 99 reúne reservas com diferentes destinos, inclusive para pessoal e emendas."} Os dois recortes se sobrepõem. Não some os totais.</p>
      {showComparison&&<div className="year-ipca">
        <PriceSwitch real={real} onChange={setPrices}/>
        <p>{real?<>Proposta de 2026 corrigida pelo <a href={PROPOSAL_IPCA.source}>IPCA de {PROPOSAL_IPCA.rate}</a> de set/2025 a ago/2026, mês da proposta de 2027.</>:"As duas propostas aparecem pelos valores publicados, sem correção pela inflação."}</p>
      </div>}
    </section>
    {showComparison&&(comparison.kind==="loading"?<p role="status">Consultando propostas…</p>:comparison.kind==="error"?<Unavailable retry={retryComparison}/>:total&&<>
      <section className="metrics year-comparison-metrics fiscal-metrics" aria-label="Propostas de reserva">
        <article className="metric"><h3>{first}</h3><strong className="amount">{formatBRL(real?total.adjustedBase:total.base)}</strong></article>
        <article className="metric"><h3>PLOA 2027</h3><strong className="amount">{formatBRL(total.target)}</strong></article>
        <article className="metric"><h3>Diferença {real?"real":"nominal"}</h3><strong className="amount">{(parseCents(delta)??0n)>0n?"+":""}{formatBRL(delta)}</strong>
          <p>{comparisonStatus(total,"proposed")??(real?total.realPercent:total.percent)??"Variação indisponível"}</p></article>
      </section>
      <section className="panel fiscal-panel">
        <div className="section-heading"><h2>{byNature?"Ações incluídas na reserva":"Composição por natureza da despesa"}</h2></div>
        <AmountsTable title={byNature?"Ação":"Grupo de natureza"} first={first} second="PLOA 2027"
          rows={comparison.data.groups.map(r=>[r.code+" · "+(r.targetLabel||r.baseLabel)+(r.classificationWarning?" (descrição alterada)":""),real?r.adjustedBase:r.base,r.target])}/>
        <p className="footnote">“Não disponível” indica falta de valor ou de registro. {real&&"O arredondamento de cada linha pode gerar diferença de centavos no total."}</p>
      </section>
    </>)}
    {budget.kind==="loading"?<p role="status">Consultando orçamento…</p>:budget.kind==="error"?<Unavailable retry={retryBudget}/>:<section className="panel fiscal-panel">
      <div className="section-heading"><h2>Reserva no orçamento de {s.year}</h2></div>
      <LegalAmounts amounts={budget.data.amounts_brl} real={showComparison&&real}/>
      <button className="text-button" onClick={()=>go({view:"federal",function:selection.function,classifications:selection.classifications,group:"action",stage:"authorized"})}>Ver despesas por ação</button>
      <p className="footnote">Orçamentos Fiscal e da Seguridade Social · <a href="https://www1.siop.planejamento.gov.br/mto/doku.php?id=mto%3Acap4">Manual Técnico de Orçamento</a>
        {showComparison&&<> · <a href={import.meta.env.BASE_URL+"data/fontes-2026.zip"}>SIOP 2026</a> · <a href={import.meta.env.BASE_URL+"data/proposal2027.audit.json"}>Fontes do PLOA 2027</a></>}</p>
    </section>}
  </>;
}

function StateReserves({s,go}:Query){
  const [prices,setPrices]=optionState(s,go,"prices","nominal");
  const end=s.year+"-"+String(s.period*2).padStart(2,"0");
  const month=new Intl.DateTimeFormat("pt-BR",{month:"long",year:"numeric"}).format(new Date(s.year,s.period*2-1,1));
  const canAdjust=reprice("1",end)!==null;
  const real=canAdjust&&prices==="real";
  const first=real?"Atualizada · nominal":"Dotação inicial",second=real?"Atualizada · preços de ago/2026":"Dotação atualizada";
  const [result,retry]=useRemote(JSON.stringify([s.uf,s.year,s.period]),async signal=>{
    const [nature,functions]=await Promise.all([api.stateNature(s,signal),api.stateFunctions(s,signal)]);
    const pension=await api.state({...s,version:nature.version,account:"ReservaDoRPPS",page:0},signal);
    const contingency=reserveBalances(nature.groups,"9"),functional=reserveBalances(functions.functions,"99");
    return {contingency,functional,pension:pensionBalances(pension),check:reconcileReserves(contingency,functional)};
  });
  const data=result.kind==="ready"?result.data:null;
  const check=data?stateColumns(data.functional,end,real):null;
  return <>
    <section className="panel fiscal-controls" aria-label="Seleção de estado">
      <label className="field"><span>Unidade federativa</span><select aria-label="Unidade federativa" value={s.uf} onChange={e=>go({uf:e.target.value as UF})}>
        {orderedStates.map(([code,name])=><option key={code} value={code}>{name} ({code})</option>)}</select></label>
      <p>RREO · {s.period}º bimestre de {s.year}. {real?"Posição de "+month+".":"Dotações nominais, conforme publicadas."}</p>
    </section>
    {canAdjust?<div className="year-ipca">
      <PriceSwitch real={real} onChange={setPrices}/>
      {real&&<p>O <a href={IPCA_SOURCE}>IPCA do IBGE</a> converte a posição de {month} para preços de agosto de 2026. A dotação inicial fica na visão nominal porque o relatório não indica o mês da lei.</p>}
    </div>:<p className="footnote">IPCA indisponível para uma das datas de referência.</p>}
    {result.kind==="loading"?<p role="status">Consultando reservas…</p>:result.kind==="error"?<Unavailable retry={retry}/>:data&&<>
      <section className="panel fiscal-panel">
        <div className="section-heading"><div><h2>Reservas · {STATES[s.uf]}</h2>
          <p>O Anexo 01 separa a reserva para imprevistos da reserva do regime próprio de previdência dos servidores (RPPS).</p></div></div>
        <AmountsTable title="Reserva" first={first} second={second} rows={[
          ["Contingência",...stateColumns(data.contingency,end,real)],
          ["Previdência dos servidores (RPPS)",...stateColumns(data.pension,end,real)]
        ]}/>
        <p className="footnote">“Não disponível” significa que não há valor identificado com segurança. O Tesouro orienta deixar empenho, liquidação e pagamento em branco nessas linhas.</p>
        <details className="methodology"><summary>Conferir a reserva de contingência no Anexo 02</summary>
          <div><p>{data.check==="matched"?"As dotações iniciais e atualizadas conferem com as do Anexo 01.":data.check==="different"?"Há diferença entre os anexos. A tabela acima preserva os valores do Anexo 01.":"Faltam valores para conferir as duas dotações."} Não some os dois anexos.</p>
          {check&&<p>Função 99 · {first} {formatBRL(check[0])} · {second} {formatBRL(check[1])}</p>}</div>
        </details>
        <p className="footnote"><a href="https://siconfi.tesouro.gov.br/siconfi/pages/public/arquivo/conteudo/2026_Regras_Gerais_e_Instrucoes_de_preenchimento_RREO.pdf#page=28">Guia do Siconfi 2026, p. 28</a>
          {snapshot&&<> · <a href={import.meta.env.BASE_URL+"data/fontes-2026.zip"}>Demonstrativos originais</a></>}</p>
      </section>
    </>}
  </>;
}

export function Reserves(props:Query){
  return props.s.options?.scope==="state"?<StateReserves {...props}/>:<FederalReserves {...props}/>;
}
