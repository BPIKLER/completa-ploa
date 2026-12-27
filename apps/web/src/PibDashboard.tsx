// SPDX-License-Identifier: AGPL-3.0-only
import {useState} from "react";
import {ChevronDown,ArrowRight,BookOpen} from "lucide-react";
import {STATES,shortBRL,type UF} from "./domain";
import {optionState,type Selection} from "./selection";
import {
  brazilBreakdown,incomeBreakdown,regionalBreakdown,regional,regionalIncome,national,income,
  periods,periodLabel,units,ranking,sectors,type PibPeriod,type Sector,type Breakdown,type Part
} from "./pibData";

type Props={s:Selection;go:(patch:Partial<Selection>)=>void};
const number=new Intl.NumberFormat("pt-BR");
const decimal=new Intl.NumberFormat("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2});
const money=(millions:number)=>"R$ "+number.format(millions)+" milhões";
const rate=(n:number)=>(n>0?"+":"")+decimal.format(n)+"%";
const share=(n:number,total:number)=>decimal.format(n*100/total)+"%";

function ShareBar({value,total}:{value:number;total:number}){
  return <span className="pib-share"><span aria-hidden="true"><i style={{width:Math.min(Math.abs(value/total)*100,100)+"%"}}/></span>{share(value,total)}</span>;
}

function Rubric({part,total,volume,child=false}:{part:Part;total:number;volume:boolean;child?:boolean}){
  const [open,setOpen]=useState(false);
  const {children,label,value,growth}=part;
  return <>
    <tr className={(child?"pib-child ":"")+(value<0?"pib-minus":"")}>
      <th scope="row">{children?<button className="pib-expand" aria-expanded={open} onClick={()=>setOpen(!open)}>
        <ChevronDown aria-hidden="true" size={17}/>{label}
      </button>:label}</th>
      <td><span className="pib-mobile">R$ milhões</span>{number.format(value)}</td>
      <td><span className="pib-mobile">Peso no PIB</span><ShareBar value={value} total={total}/></td>
      {volume&&<td><span className="pib-mobile">Variação real</span>{growth===undefined?"—":rate(growth)}</td>}
    </tr>
    {open&&children?.map(item=><Rubric key={item.label} part={item} total={total} volume={volume} child/>)}
  </>;
}

function Composition({data,title,explanation}:{data:Breakdown;title:string;explanation:string}){
  const {total,rows}=data,volume=rows.some(row=>row.growth!==undefined);
  const residual=total-rows.reduce((sum,r)=>sum+r.value,0);
  return <section className="panel pib-panel">
    <h2>{title}</h2>
    <p>{explanation}</p>
    <table className="pib-table" aria-label={title}>
      <thead><tr><th scope="col">Rubrica</th><th scope="col">R$ milhões</th><th scope="col">Peso no PIB</th>{volume&&<th scope="col">Variação real</th>}</tr></thead>
      <tbody>{rows.map(row=><Rubric key={row.label} part={row} total={total} volume={volume}/>)}</tbody>
    </table>
    <div className="pib-total"><strong>PIB a preços de mercado</strong><strong>{money(total)}</strong></div>
    {volume&&<p className="pib-foot">Base de comparação da variação real · {data.previous?.toLocaleLowerCase("pt-BR")}. {rows.some(r=>r.growth===undefined)&&"Não há taxa de volume para a variação de estoques nesta tabela. A taxa de importações mede a mudança no volume importado."}</p>}
    {!!residual&&<p className="pib-foot">Por arredondamento, a soma das rubricas principais difere do total em R$ {Math.abs(residual)} {Math.abs(residual)===1?"milhão":"milhões"}.</p>}
  </section>;
}

function Summary({data,place,nationalTotal}:{data:Breakdown;place:string;nationalTotal?:number}){
  const {total,growth,period,previous}=data;
  return <section className="pib-summary" aria-label="Resumo do PIB">
    <div><span>PIB · {place}</span><strong>{shortBRL(String(total*1_000_000))??money(total)}</strong><small>{period} · preços correntes</small></div>
    {growth!==undefined&&<div><span>Variação real</span><strong>{rate(growth)}</strong><small>Base de comparação · {previous?.toLocaleLowerCase("pt-BR")}</small></div>}
    {nationalTotal!==undefined&&<div><span>Participação no Brasil</span><strong>{share(total,nationalTotal)}</strong><small>Do PIB nacional no mesmo ano</small></div>}
  </section>;
}

function CompareStates({s,go}:Props){
  const [sector,setSector]=optionState(s,go,"pib_sector","gdp"),key=sector as Sector;
  const rows=ranking(key),total=regional.brazil[key];
  return <>
    <div className="pib-filters">
      <label className="field"><span>Indicador</span><select aria-label="Indicador" value={key} onChange={e=>setSector(e.target.value)}>
        {Object.entries(sectors).map(([k,label])=><option key={k} value={k}>{label}</option>)}
      </select></label>
    </div>
    <section className="panel pib-panel">
      <h2>{sectors[key]} · 2024</h2>
      <p>Brasil · {money(total)}. A participação mostra quanto cada UF representa no total nacional deste indicador.</p>
      <table className="pib-table" aria-label="PIB das 27 UFs">
        <thead><tr><th scope="col">Estado ou DF</th><th scope="col">R$ milhões</th><th scope="col">Participação no Brasil</th></tr></thead>
        <tbody>{rows.map(row=><tr key={row.uf} className={row.uf===s.uf?"pib-selected":""}>
          <th scope="row"><button className="pib-expand" onClick={()=>go({uf:row.uf,options:{pib_view:"production"}})}>{row.label}<ArrowRight aria-hidden="true" size={15}/></button></th>
          <td><span className="pib-mobile">R$ milhões</span>{number.format(row.value)}</td>
          <td><span className="pib-mobile">Participação no Brasil</span><ShareBar value={row.value} total={total}/></td>
        </tr>)}</tbody>
      </table>
    </section>
  </>;
}

function Sources({state,renda}:{state:boolean;renda:boolean}){
  return <details className="methodology pib-sources"><summary><BookOpen size={17} aria-hidden="true"/> Fontes e cálculo do PIB</summary>
    <div>
      <p>O IBGE mede o mesmo PIB por diferentes óticas. Não some produção, despesa e renda. Os valores estão em reais correntes, arredondados para o milhão mais próximo. As participações usam o PIB do próprio período.</p>
      {!renda&&<p>Para medir o crescimento real, usamos a variação do volume de bens e serviços calculada pelo IBGE. O IPCA mede os preços de consumo das famílias e não cobre toda a produção.</p>}
      {renda?<p><a href={regionalIncome.source}>IBGE · PIB pela ótica da renda, por UF (XLS)</a> · <a href={income.source}>Anuário Estatístico, tabela 7.5.1.1, parte C</a>. A abertura desta edição refere-se a 2021.</p>:
        state?<p><a href={regional.source}>IBGE · Contas Regionais 2024</a>. As tabelas especiais informam o PIB e os índices de volume de 2023 e 2024. Os impostos líquidos correspondem ao PIB menos o valor adicionado bruto. Os detalhes vêm da Conta da Produção.</p>:
        <p><a href={national.report}>IBGE · Contas Nacionais Trimestrais, tabela III.1</a> · <a href={national.source}>Tabelas completas (ZIP)</a>. Edição do 3º trimestre de 2026. As taxas comparam períodos iguais de anos consecutivos, sem ajuste sazonal. Os acumulados de janeiro a setembro somam os três trimestres antes do arredondamento.</p>}
      <a href="https://github.com/BPIKLER/completa-ploa/tree/main/docs/audits">Dados e referências usados no aplicativo</a>
    </div>
  </details>;
}

export function PibDashboard({s,go}:Props){
  const state=s.options?.scope==="state",tab=s.options?.pib_view??"production";
  const [key,setPeriod]=optionState(s,go,"pib_period","2026-Q3");
  if(tab==="compare")return <><CompareStates s={s} go={go}/><Sources state renda={false}/></>;
  const renda=tab==="income",expenditure=tab==="expenditure";
  const data=renda?incomeBreakdown(state?s.uf:undefined):state?regionalBreakdown(s.uf):brazilBreakdown(key as PibPeriod,expenditure);
  const title=renda?"Como a renda foi distribuída":expenditure?"O que compõe a despesa":"De onde vem o PIB";
  const explanation=renda?(state?"O IBGE reúne o excedente operacional e o rendimento misto na abertura estadual.":"O rendimento misto reúne renda do trabalho e do capital de quem atua por conta própria."):
    expenditure?"Somamos consumo, investimento, variação de estoques e exportações. Deduzimos as importações porque foram produzidas no exterior.":
    "O PIB soma o valor adicionado pelos setores aos impostos líquidos de subsídios. Abra Indústria ou Serviços para ver as atividades.";
  return <div className="pib-dashboard">
    <div className="pib-filters">
      {state?<label className="field"><span>Unidade federativa</span><select aria-label="Unidade federativa" value={s.uf} onChange={e=>go({uf:e.target.value as UF})}>
        {units.map(uf=><option key={uf} value={uf}>{STATES[uf]} ({uf})</option>)}
      </select></label>:!renda?<label className="field"><span>Período do PIB</span><select aria-label="Período do PIB" value={key} onChange={e=>setPeriod(e.target.value)}>
        {["2026","2025","Anos completos"].map(group=><optgroup key={group} label={group}>
          {periods.filter(k=>group==="Anos completos"?k.length===4:k.startsWith(group+"-")).map(k=><option key={k} value={k}>{periodLabel(k)}</option>)}
        </optgroup>)}
      </select></label>:null}
      {renda?<p>Dados de 2021. A série de renda desta edição termina antes das séries de produção e despesa.</p>:state?<p>Contas Regionais de 2024 · 26 estados e Distrito Federal.</p>:null}
    </div>
    <Summary data={data} place={state?STATES[s.uf]:"Brasil"} nationalTotal={state?(renda?income.gdp:regional.brazil.gdp):undefined}/>
    <Composition key={tab+(state?s.uf:"BR")} data={data} title={title} explanation={explanation}/>
    {expenditure&&<p className="notice">O consumo do governo inclui serviços públicos das três esferas. Transferências de renda e amortizações da dívida ficam fora desse consumo.</p>}
    <Sources state={state} renda={renda}/>
  </div>;
}
