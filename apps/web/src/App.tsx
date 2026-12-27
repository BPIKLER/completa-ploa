import {FiscalDashboard,isFiscalView} from "./FiscalDashboard";
import {FederalComparison} from "./FederalComparison";
import {useEffect,useId,useRef,useState,type MouseEvent,type ReactNode} from "react";
import {api,ApiError,PAGE_SIZE,testMode,type Federal,type FederalExplore,type Publication,type PublicationPage,type State,type Coverage,type Comparison,type History,type ComparisonEntry} from "./api";
import {barWidth,formatBRL,formatCount,formatDate,parseCents,percent,STAGES,STATES,REGIONS,type Money,type Stage} from "./domain";
import {INDICATORS,formatReportCell,unavailableReason,MEASURES,measureValue,measureInteger,measureBar,formatMeasure,type Measure,type PercentageKey} from "./stateIndicators";
import {useRemote,useSelection,type Remote} from "./hooks";
import {changeSelection,selectionSearch,selectionIssue,filterSummary,optionState,type Selection} from "./selection";
import {ClassificationFilters} from "./ClassificationFilters";
import {StateBreakdown} from "./StateBreakdown";
import {DIMENSIONS,dimensionLabel,type Dimension} from "./classifications";
import {LegalPilot} from "./LegalPilot";

type Navigate=(patch:Partial<Selection>,replace?:boolean)=>void;
function follow(e:MouseEvent<HTMLAnchorElement>,navigate:Navigate,patch:Partial<Selection>){
  if(!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey&&e.button===0){e.preventDefault();navigate(patch);}
}
function Internal({s,patch,go,children,className,active}:{s:Selection;patch:Partial<Selection>;go:Navigate;children:ReactNode;className?:string;active?:boolean}){
  return <a className={className} href={selectionSearch(changeSelection(s,patch))} aria-current={active?"page":undefined} onClick={e=>follow(e,go,patch)}>{children}</a>;
}
const selectableYears=(selected:number)=>{if(import.meta.env.VITE_STATIC_SNAPSHOT==="1")return [...new Set([2026,selected])];const latest=Math.min(2200,Math.max(2027,new Date().getFullYear()+1));return [...new Set([selected,...Array.from({length:latest-1999},(_,i)=>latest-i)])].sort((a,b)=>b-a);};
const sortedStates=Object.entries(STATES).sort((a,b)=>a[1].localeCompare(b[1],"pt-BR"));
function Select({label,value,onChange,children}:{label:string;value:string|number;onChange:(v:string)=>void;children:ReactNode}){
  return <label className="field"><span>{label}</span><select value={value} onChange={e=>onChange(e.target.value)}>{children}</select></label>;
}
function FilterPanel({selection,children,onReset}:{selection:Selection;children:(close:()=>void)=>ReactNode;onReset:()=>void}){
  const [expanded,setExpanded]=useState(false), id=useId();
  const [copied,setCopied]=useState(false);
  const offline=import.meta.env.VITE_OFFLINE_PREVIEW==="1";
  const share=async()=>{
    try{await navigator.clipboard.writeText(location.href);setCopied(true);}
    catch{setCopied(false);window.prompt("Copie o link desta consulta:",location.href);}
  };
  useEffect(()=>setCopied(false),[selection]);
  return <section className="filter-panel" aria-label="Filtros da consulta" data-expanded={expanded}>
    <div className="filter-desktop-head"><div><h2>Filtros da consulta</h2><p>{filterSummary(selection)}</p></div><div className="toolbar-actions"><button className="text-button" onClick={onReset}>Limpar refinamentos</button>{!offline&&<button className="button secondary compact-button" onClick={()=>void share()}>{copied?"Link copiado":"Copiar link"}</button>}</div></div>
    <button type="button" className="filter-toggle" aria-label="Filtros da consulta" aria-expanded={expanded} aria-controls={id} aria-describedby={id+"-summary"} onClick={()=>setExpanded(value=>!value)}>
      <span className="filter-toggle-copy"><strong>Filtros da consulta</strong><span id={id+"-summary"}>{filterSummary(selection)}</span></span>
      <span className="filter-toggle-chevron" aria-hidden="true">{expanded?"−":"+"}</span>
    </button>
    <div className="filters" id={id}>{children(()=>{setExpanded(false);requestAnimationFrame(()=>document.getElementById("result-summary")?.focus())})}<div className="filter-mobile-actions"><button className="button secondary" onClick={onReset}>Limpar refinamentos</button>{!offline&&<button className="button secondary" onClick={()=>void share()}>{copied?"Link copiado":"Copiar link"}</button>}{selection.view!=="federal"&&<button className="button primary" onClick={()=>setExpanded(false)}>Fechar filtros</button>}</div></div>
  </section>;
}
function MobileLabel({children}:{children:ReactNode}){return <span className="mobile-label" aria-hidden="true">{children}</span>;}
function safeHttps(url:string){try{const value=new URL(url);return value.protocol==="https:"?value.href:null;}catch{return null;}}
function ExternalLink({url,children}:{url:string;children:ReactNode}){
  const href=safeHttps(url);return href?<a href={href} target="_blank" rel="noreferrer">{children} <span aria-hidden="true">↗</span></a>:<span className="break">{children}</span>;
}
function Loading(){return <div className="message" role="status"><span className="spinner" aria-hidden="true"/><div><strong>Carregando dados</strong><p>Consultando a versão selecionada.</p></div></div>;}
function Failure({error,retry,clearVersion}:{error:Error;retry:()=>void;clearVersion?:()=>void}){
  const missing=error instanceof ApiError&&error.status===404;
  return <div className="message error-state" role="status"><div className="message-symbol" aria-hidden="true">{missing?"—":"!"}</div><div>
    <h2>{missing?"Sem publicação para esta consulta":"Não foi possível consultar os dados"}</h2>
    <p>{error instanceof ApiError?error.message:"Não foi possível conectar ao serviço de dados."} {missing?"Nenhum valor foi substituído por estimativas ou dados de teste.":""}</p>
    {!missing&&<button className="button secondary" onClick={retry}>Tentar novamente</button>}
    {clearVersion&&<button className="button secondary" onClick={clearVersion}>Consultar versão ativa</button>}
  </div></div>;
}
function RemoteContent<T>({state,retry,clearVersion,children}:{state:Remote<T>;retry:()=>void;clearVersion?:()=>void;children:(value:T)=>ReactNode}){
  if(state.kind==="loading")return <Loading/>;
  if(state.kind==="error")return <Failure error={state.error} retry={retry} clearVersion={clearVersion}/>;
  return children(state.data);
}
function Evidence({version,onClose}:{version:string;onClose:()=>void}){
  const ref=useRef<HTMLDialogElement>(null), previous=useRef<HTMLElement|null>(null);
  const [state,retry]=useRemote("evidence:"+version,signal=>api.publication(version,signal));
  useEffect(()=>{
    const dialog=ref.current;
    if(dialog&&!dialog.open){previous.current=document.activeElement instanceof HTMLElement?document.activeElement:null;dialog.showModal();}
  },[]);
  const close=()=>{ref.current?.close();previous.current?.focus({preventScroll:true});onClose();};
  return <dialog ref={ref} className="evidence" aria-labelledby="evidence-title" onCancel={e=>{e.preventDefault();close();}}>
    <div className="dialog-head"><div><p className="eyebrow">Rastreabilidade</p><h2 id="evidence-title">Evidências da publicação</h2></div><button className="button secondary" onClick={close} autoFocus>Fechar evidências</button></div>
    <RemoteContent state={state} retry={retry}>{p=><PublicationDetails p={p}/>}</RemoteContent>
  </dialog>;
}
function PublicationDetails({p}:{p:Publication}){
  return <div className="evidence-body">
    {p.synthetic&&<p className="test-note">DADOS SINTÉTICOS — apenas homologação</p>}
    <dl className="details">
      <div><dt>Fonte</dt><dd>{p.source} · {p.scope}</dd></div>
      <div><dt>Publicação</dt><dd>{formatDate(p.published_at)}</dd></div>
      <div><dt>Revisão</dt><dd>{formatDate(p.reviewed_at)}</dd></div>
      <div><dt>Referência da revisão</dt><dd className="break">{safeHttps(p.review_reference)?<ExternalLink url={p.review_reference}>{p.review_reference}</ExternalLink>:p.review_reference}</dd></div>
      <div><dt>Versão</dt><dd><code className="break">{p.version}</code></dd></div>
      <div><dt>SHA-256 do manifesto</dt><dd><code className="break">{p.manifest_sha256}</code></dd></div>
      <div><dt>Arquivo / origem</dt><dd><ExternalLink url={p.publication.source_uri}>{p.publication.source_uri}</ExternalLink></dd></div>
      <div><dt>Checksum oficial</dt><dd>{p.checksum_verified===true?"Verificado na captura":p.checksum_verified===false?"Não verificado":"Não informado pela fonte"}</dd></div>
    </dl>
    <h3>Capturas de origem</h3>
    {p.captures.map((c,i)=><div className="capture" key={i}><ExternalLink url={c.url}>{c.url}</ExternalLink><p>{formatDate(c.captured_at)} · {formatCount(c.bytes)} bytes</p><code className="break">{c.sha256}</code></div>)}
  </div>;
}
function Context({data,onEvidence,versionLink,hasNew,onNew}:{data:Federal|FederalExplore|State;onEvidence:()=>void;versionLink:string;hasNew:boolean;onNew:()=>void}){
  return <section className="context" aria-label="Contexto da publicação">
    <div className="context-meta"><span className="status-tag"><span className="status-dot"/>{data.synthetic?"Homologação":"Publicação revisada"}</span><span>{data.publication.fiscal_year} · {data.publication.jurisdiction}</span><span>{data.scope==="OFSS"?"OFSS": "RREO · células"}</span><span>{formatDate(data.published_at)}</span></div>
    <div className="context-actions">{hasNew&&<button className="button secondary" onClick={onNew}>Há uma versão mais recente</button>}<a href={versionLink} className="subtle-link">Link desta versão</a><button className="button secondary" onClick={e=>{e.currentTarget.focus();onEvidence();}}>Ver evidências da publicação</button></div>
  </section>;
}
function Metric({label,value,stage,caption,progress}:{label:string;value:Money;stage:Stage;caption?:string;progress?:number}){
  return <article className={"metric metric-"+stage}><h3>{label}</h3><strong className="amount" data-testid={"amount-"+stage}>{formatBRL(value)}</strong>{progress!==undefined&&<div className="metric-progress" aria-hidden="true"><span style={{width:progress+"%"}}/></div>}{caption&&<p>{caption}</p>}</article>;
}
function FederalDashboard({data,s,go,onEvidence,hasNew}:{data:FederalExplore;s:Selection;go:Navigate;onEvidence:()=>void;hasNew:boolean}){
  const rate=percent(data.amounts_brl.paid,data.amounts_brl.authorized);
  const maxStage=STAGES.reduce<Money>((max,stage)=>(parseCents(data.amounts_brl[stage.key])??0n)>(parseCents(max)??0n)?data.amounts_brl[stage.key]:max,null);
  const sorted=[...data.groups].sort((a,b)=>(parseCents(b.amounts_brl[s.stage])??-1n)>(parseCents(a.amounts_brl[s.stage])??-1n)?1:(parseCents(b.amounts_brl[s.stage])??-1n)<(parseCents(a.amounts_brl[s.stage])??-1n)?-1:a.code.localeCompare(b.code));
  const maxFunction=data.amounts_brl[s.stage];
  const exceptions=(a:typeof data.amounts_brl)=> ([["committed","authorized","Empenhado acima do autorizado"],["paid","authorized","Pago acima do autorizado"],["paid","liquidated","Pago acima do liquidado"]] as const).flatMap(([x,y,label])=>{const xx=parseCents(a[x]),yy=parseCents(a[y]);if(xx===null||yy===null||xx<=yy)return [];const n=xx-yy;return [label+" em "+formatBRL(String(n/100n)+"."+String(n%100n).padStart(2,"0"))]});
  const effective={...s,version:data.version};
  return <>
    <Context data={data} onEvidence={onEvidence} versionLink={selectionSearch(effective)} hasNew={hasNew} onNew={()=>go({version:""})}/>
    <div className="section-heading"><div><h2 id="result-summary" tabIndex={-1}>Visão geral da despesa · {s.function?data.facets.function?.options.find(o=>o.code===s.function)?.label??s.function:"Todas as áreas"} · União · {s.year}</h2><p role="status">{formatCount(data.row_count)} linhas técnicas · Orçamentos Fiscal e da Seguridade Social</p></div></div>
    {data.row_count===0?<p className="notice">Nenhum registro corresponde à combinação de filtros selecionada.</p>:<>
      {exceptions(data.amounts_brl).length>0&&<p className="notice" role="status">{exceptions(data.amounts_brl).join(" · ")}. Valores preservados do SIOP; diferença a investigar, não prova de irregularidade.</p>}
      <div className="metrics">
        <Metric label="Proposta (PLOA)" value={data.amounts_brl.proposed} stage="proposed"/>
        <Metric label="Dotação inicial (LOA)" value={data.amounts_brl.approved} stage="approved"/>
        <Metric label="Dotação autorizada" value={data.amounts_brl.authorized} stage="authorized"/>
        <Metric label="Pago" value={data.amounts_brl.paid} stage="paid" caption={rate===null?"Percentual indisponível":rate+" da dotação autorizada"} progress={rate===null||exceptions(data.amounts_brl).length?undefined:barWidth(data.amounts_brl.paid,data.amounts_brl.authorized)}/>
      </div>
      <section className="panel stages" aria-labelledby="stages-heading"><div className="section-heading"><div><h2 id="stages-heading">Etapas da despesa</h2><p>Valores nominais em reais, das fases publicadas neste exercício. As etapas não devem ser somadas.</p></div></div>
        {STAGES.map(stage=><div className="stage-row" key={stage.key}><div><strong>{stage.label}</strong><span>{stage.definition}</span></div><div className="bar-track" aria-hidden="true"><span style={{width:barWidth(data.amounts_brl[stage.key],maxStage)+"%"}}/></div><strong className="stage-amount">{formatBRL(data.amounts_brl[stage.key])}</strong></div>)}
      </section>
      {(data.group_count>0)&&<section className="panel functions"><div className="section-heading"><div><h2>Despesas por {dimensionLabel(s.group).toLocaleLowerCase("pt-BR")}</h2><p>Selecione uma classificação para refinar o recorte.</p></div><Select label="Agrupar por" value={s.group} onChange={group=>go({group:group as Dimension,page:0})}>{DIMENSIONS.filter(d=>data.facets[d.key]).map(d=><option value={d.key} key={d.key}>{d.label}</option>)}</Select><Select label="Medida da tabela" value={s.stage} onChange={value=>go({stage:value as Stage})}>{STAGES.map(stage=><option key={stage.key} value={stage.key}>{stage.label}</option>)}</Select></div>
        <div className="table-wrap" tabIndex={0} role="region" aria-label={"Tabela de despesas por "+dimensionLabel(s.group)}><table className="responsive-table" role="table"><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">{dimensionLabel(s.group)}</th><th scope="col" role="columnheader" className="number-cell">Registros</th><th scope="col" role="columnheader" className="number-cell">{STAGES.find(stage=>stage.key===s.stage)?.label} (R$)</th></tr></thead><tbody role="rowgroup">
          {sorted.map(f=><tr role="row" key={f.code}><th role="rowheader" scope="row"><MobileLabel>{dimensionLabel(s.group)}</MobileLabel><button className="text-button" onClick={()=>go(s.group==="function"?{function:f.code}:{classifications:{...s.classifications,[s.group]:f.code}})}>{f.code} · {f.label||"Sem descrição"}</button><div className="function-bar" aria-hidden="true"><span style={{width:barWidth(f.amounts_brl[s.stage],maxFunction)+"%"}}/></div></th><td role="cell" className="number-cell"><MobileLabel>Registros</MobileLabel><span className="cell-value">{formatCount(f.row_count)}</span></td><td role="cell" className="number-cell"><MobileLabel>{STAGES.find(stage=>stage.key===s.stage)?.label} (R$)</MobileLabel><span className="cell-value">{formatBRL(f.amounts_brl[s.stage])}</span>{exceptions(f.amounts_brl).map(e=><small className="quality-note" key={e}>{e}</small>)}</td></tr>)}
        </tbody></table></div>
        <Pagination page={s.page} total={data.group_count} limit={data.limit} onPage={page=>go({page})}/><p className="footnote">Barras relativas ao total líquido da etapa no recorte, fixas entre páginas (limitadas a 100%). Valores nulos e negativos não recebem barra positiva.</p>
      </section>}
    </>}
  </>;
}
function Pagination({page,total,limit,onPage}:{page:number;total:number;limit:number;onPage:(n:number)=>void}){
  const end=Math.min((page+1)*limit,total);
  return <div className="pagination"><p>{total>0&&page*limit<total?formatCount(page*limit+1)+"–"+formatCount(end)+" de "+formatCount(total):formatCount(total)+" registros"}</p><div><button className="button secondary" disabled={page===0} onClick={()=>onPage(page-1)}>Anterior</button><button className="button secondary" disabled={end>=total||page>=2000} onClick={()=>onPage(page+1)}>Próxima</button></div></div>;
}
function StateDirectory({s,go,coverage,retry}:{s:Selection;go:Navigate;coverage:Remote<Coverage>;retry:()=>void}){
  const [query,setQuery]=optionState(s,go,"directory_search",""),[regionFilter,setRegionFilter]=optionState(s,go,"directory_region",""),[available,setAvailable]=optionState(s,go,"directory_available","0"),onlyAvailable=available==="1",setOnlyAvailable=(v:boolean)=>setAvailable(v?"1":"0");
  const normalized=(text:string)=>text.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLocaleLowerCase("pt-BR").trim();
  const term=normalized(query);
  const records=coverage.kind==="ready"?coverage.data:null;
  const byUF=new Map(records?.states.map(item=>[item.uf,item])??[]);
  const regions=REGIONS.filter(region=>!regionFilter||region.name===regionFilter).map(region=>({...region,states:region.states.filter(uf=>normalized(uf+" "+STATES[uf]).includes(term)&&(!onlyAvailable||!records||byUF.get(uf)?.status==="available"))})).filter(region=>region.states.length>0);
  const visibleCount=regions.reduce((n,region)=>n+region.states.length,0);
  return <section className="state-directory" aria-label="Orçamentos por unidade federativa">
    <div className="directory-toolbar"><div><h2>Unidades federativas</h2><p>Selecione uma UF para consultar o demonstrativo.</p></div><Internal s={s} patch={{view:"compare"}} go={go} className="button primary">Comparar UFs</Internal></div>
    {records?<div className="coverage-summary" role="status">
      <div><strong className="coverage-number">{records.available_count}<span>/27</span></strong><p>UFs com publicação disponível{testMode?" (homologação)":""}</p></div>
      <div className="coverage-right"><p>{27-records.available_count} sem publicação neste recorte</p><progress aria-label="Cobertura de publicações" value={records.available_count} max={27}/></div>
    </div>:coverage.kind==="loading"?<p className="coverage-pending" role="status">Verificando cobertura de publicações…</p>:<div className="coverage-pending" role="status"><p>Não foi possível verificar a cobertura. Você ainda pode selecionar uma UF.</p><button className="button secondary" onClick={retry}>Tentar novamente</button></div>}
    <p className="directory-note">A cobertura indica demonstrativos revisados e disponibilizados no aplicativo, não o percentual do orçamento executado.</p>
    <div className="local-filters"><label className="field search-field"><span>Buscar por estado ou sigla</span><input type="search" value={query} maxLength={80} onChange={e=>setQuery(e.target.value)} placeholder="Ex.: Paraná, PR"/></label><Select label="Região" value={regionFilter} onChange={setRegionFilter}><option value="">Todas as regiões</option>{REGIONS.map(r=><option key={r.name}>{r.name}</option>)}</Select><label className="check-field"><input type="checkbox" checked={onlyAvailable&&!!records} disabled={!records} onChange={e=>setOnlyAvailable(e.target.checked)}/> Somente disponíveis</label><button className="text-button" onClick={()=>{setQuery("");setRegionFilter("");setOnlyAvailable(false);}}>Limpar</button></div>
    <p className="result-count" role="status">{visibleCount} de 27 unidades federativas</p>
    {regions.map(region=><section className="region-block" key={region.name} aria-label={"Região "+region.name}>
      <div className="region-header"><h3>{region.name}</h3>{records&&<span>{region.states.filter(uf=>byUF.get(uf)?.status==="available").length}/{region.states.length} disponíveis</span>}</div>
      <div className="state-grid">{region.states.map(uf=>{
        const coverageItem=byUF.get(uf);
        const available=coverageItem?.status==="available";
        return <Internal key={uf} s={s} patch={{view:"state",uf,version:"",account:"",page:0}} go={go} className="state-tile">
          <span className="uf-chip">{uf}</span><div className="state-tile-content"><strong>{STATES[uf]}</strong><span className={available?"coverage-label available":"coverage-label"}>{available?(coverageItem.synthetic?"Dados de teste disponíveis":"Publicação disponível"):records?"Sem publicação":"Cobertura não verificada"}</span></div><span className="tile-arrow" aria-hidden="true">›</span>
        </Internal>;
      })}</div>
    </section>)}
    {!regions.length&&<p className="message" role="status">Nenhuma UF corresponde aos filtros.</p>}
  </section>;
}
function StateMetrics({data,s,go}:{data:State;s:Selection;go:Navigate}){
  const summary=data.indicators;
  return <section aria-labelledby="state-indicators-heading" className="state-indicators">
    <div className="section-heading"><div><h2 id="state-indicators-heading">Execução orçamentária</h2><p>{s.year} · acumulado até o {s.period}º bimestre · valores nominais em reais</p></div></div>
    <p className="indicator-scope">Receitas (I) e despesas (VIII) exceto intra-orçamentárias, sem refinanciamento da dívida. Não equivalem ao total geral do balanço nem à PLOA ou à LOA publicada.</p>
    {summary.mapping_year===null&&<p className="notice">Indicadores ainda não mapeados para este exercício. As células originais continuam disponíveis abaixo.</p>}
    {([['revenue','Receitas'],['expense','Despesas']] as const).map(([group,title])=><section key={group} aria-label={title}>
      <h3 className="indicator-group-title">{title}</h3><div className="metrics state-metrics">
        {INDICATORS.filter(i=>i.group===group).map(i=>{
          const m=summary.metrics[i.key],ratio=summary.percentages[i.key as PercentageKey];
          return <article className="metric state-metric" key={i.key}><h4>{i.label}</h4><strong className="amount" data-testid={'state-'+i.key}>{formatBRL(m.value)}</strong>
            {m.status!=='available'?<p>{unavailableReason[m.status]}</p>:ratio!==undefined?<p>{ratio===null?'Percentual indisponível':ratio.replace('.',',')+'% da '+(group==='revenue'?'previsão atualizada':'dotação atualizada')}</p>:null}
            {summary.mapping_year!==null&&<details className="indicator-evidence"><summary>Fonte do indicador</summary><p>{m.column}</p><Internal s={s} patch={{version:data.version,account:m.code,page:0}} go={go} className="subtle-link">Consultar conta no demonstrativo</Internal></details>}
          </article>;
        })}
      </div>
    </section>)}
    <p className="footnote">Os indicadores usam a declaração integral da versão selecionada. Filtrar as células por conta não altera os indicadores. Percentuais não medem qualidade do gasto ou desempenho fiscal.</p>
  </section>;
}
function MeasureSelector({s,go}:{s:Selection;go:Navigate}){
  return <Select label="Indicador da comparação" value={s.measure} onChange={measure=>go({measure:measure as Measure})}>{MEASURES.map(m=><option key={m.key} value={m.key}>{m.label}</option>)}</Select>;
}
function ComparisonRows({rows,s,go,mode,title}:{rows:ComparisonEntry[];s:Selection;go:Navigate;mode:"state"|"period"|"year";title:string}){
  const max=rows.reduce((best,r)=>{const v=measureInteger(measureValue(r.indicators,s.measure));return v!==null&&v>best?v:best;},0n);
  const label=(r:ComparisonEntry)=>mode==="state"?STATES[r.uf]+" ("+r.uf+")":mode==="period"?r.period+"º bimestre":String(r.year);
  return <section className="panel comparison-panel">
    <div className="section-heading"><div><h2>{title}</h2><p>{MEASURES.find(m=>m.key===s.measure)?.label} · {rows.filter(r=>measureValue(r.indicators,s.measure)!==null).length}/{rows.length} com indicador disponível</p></div></div>
    <div className="table-wrap" role="region" tabIndex={0} aria-label={title}><table className="responsive-table comparison-table" role="table"><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">{mode==="state"?"Unidade federativa":"Período"}</th><th role="columnheader" scope="col" className="number-cell">Valor do indicador</th><th role="columnheader" scope="col">Consulta</th></tr></thead><tbody role="rowgroup">
      {rows.map(r=>{const value=measureValue(r.indicators,s.measure);const detail={view:"state" as const,uf:r.uf,year:r.year,period:r.period,version:r.version??"",account:"",page:0};return <tr key={[r.uf,r.year,r.period].join("-")} role="row">
        <th role="rowheader" scope="row"><MobileLabel>{mode==="state"?"UF":"Período"}</MobileLabel><span className="cell-value">{label(r)}</span></th>
        <td role="cell" className="number-cell"><MobileLabel>Valor do indicador</MobileLabel><div className="cell-value"><strong>{formatMeasure(value,s.measure)}</strong>{value!==null&&<div className="function-bar comparison-bar" aria-hidden="true"><span style={{width:measureBar(value,max)+"%"}}/></div>}{value===null&&<small>{r.status==="unavailable"?"Sem publicação":"Indicador indisponível"}</small>}</div></td>
        <td role="cell"><MobileLabel>Consulta</MobileLabel><div className="comparison-links">{r.status==="available"&&<Internal s={s} patch={detail} go={go} className="subtle-link">Ver versão · {r.uf}</Internal>}{mode==="state"&&<Internal s={s} patch={{view:"history",uf:r.uf,year:r.year,period:r.period}} go={go} className="subtle-link">Evolução · {r.uf}</Internal>}{mode!=="state"&&r.status==="unavailable"&&<span>—</span>}</div></td>
      </tr>;})}
    </tbody></table></div>
    <p className="footnote">Barras relativas ao maior valor positivo neste recorte. Valores negativos e ausentes não recebem barra positiva; ausência não é zero.</p>
  </section>;
}
function ComparisonDashboard({data,s,go}:{data:Comparison;s:Selection;go:Navigate}){
  const [query,setQuery]=optionState(s,go,"compare_search",""),[region,setRegion]=optionState(s,go,"compare_region",""),[available,setAvailable]=optionState(s,go,"compare_available","0"),availableOnly=available==="1",setAvailableOnly=(v:boolean)=>setAvailable(v?"1":"0"),[order,setOrder]=optionState(s,go,"compare_sort","name");
  const normalize=(v:string)=>v.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLocaleLowerCase("pt-BR").trim();
  const regionUFs=REGIONS.find(r=>r.name===region)?.states as readonly string[]|undefined;
  const rows=data.states.filter(r=>(!regionUFs||regionUFs.includes(r.uf))&&normalize(r.uf+" "+STATES[r.uf]).includes(normalize(query))&&(!availableOnly||measureValue(r.indicators,s.measure)!==null)).sort((a,b)=>{
    if(order!=="name"){const av=measureInteger(measureValue(a.indicators,s.measure)),bv=measureInteger(measureValue(b.indicators,s.measure));if(av===null&&bv!==null)return 1;if(bv===null&&av!==null)return -1;if(av!==null&&bv!==null&&av!==bv)return (av>bv?-1:1)*(order==="ascending"?-1:1);}
    return STATES[a.uf].localeCompare(STATES[b.uf],"pt-BR");
  });
  return <><div className="section-heading comparison-controls"><div><h2>Comparação no mesmo recorte</h2><p>{data.available_count}/27 UFs com publicação revisada no aplicativo.</p></div><MeasureSelector s={s} go={go}/></div>
    <p className="notice">Linhas I/VIII do RREO Anexo 01, exceto intra-orçamentárias e refinanciamento. Valores nominais; não são um ranking de desempenho ou total geral do orçamento. Compare também pago sobre dotação atualizada: o percentual mede execução financeira, não qualidade dos serviços. Consulte a versão de cada UF.</p>
    <div className="local-filters"><label className="field search-field"><span>Buscar estado ou sigla</span><input type="search" value={query} maxLength={80} onChange={e=>setQuery(e.target.value)} placeholder="Nome ou UF"/></label><Select label="Região" value={region} onChange={setRegion}><option value="">Todas as regiões</option>{REGIONS.map(r=><option key={r.name}>{r.name}</option>)}</Select><Select label="Ordenar" value={order} onChange={setOrder}><option value="name">Nome (A–Z)</option><option value="descending">Maior valor</option><option value="ascending">Menor valor</option></Select><label className="check-field"><input type="checkbox" checked={availableOnly} onChange={e=>setAvailableOnly(e.target.checked)}/> Com indicador</label><button className="text-button" onClick={()=>{setQuery("");setRegion("");setAvailableOnly(false);setOrder("name");}}>Limpar</button></div>
    {rows.length?<ComparisonRows rows={rows} s={s} go={go} mode="state" title="Comparação por unidade federativa"/>:<p className="message" role="status">Nenhuma UF corresponde aos filtros.</p>}
  </>;
}
function HistoryDashboard({data,s,go}:{data:History;s:Selection;go:Navigate}){
  return <><div className="section-heading comparison-controls"><div><h2>{STATES[data.uf]}</h2><p>RREO Anexo 01 · valores nominais</p></div><MeasureSelector s={s} go={go}/></div>
    <p className="notice">{import.meta.env.VITE_STATIC_SNAPSHOT==="1"?"Nesta fotografia está disponível apenas o 5º bimestre de 2026 (jan.–out.); não é possível inferir tendência de um único ponto. ":""} Períodos ausentes no aplicativo não indicam falta de publicação oficial. Cada ponto é acumulado até o bimestre, não uma parcela a somar. Anos são comparados pelo mesmo bimestre; não há correção de inflação. Consulte a versão de cada ponto.</p>
    <ComparisonRows rows={data.bimesters} s={s} go={go} mode="period" title={"Evolução em "+data.year}/>
    <ComparisonRows rows={data.years} s={s} go={go} mode="year" title={"Mesmo "+data.period+"º bimestre entre exercícios mapeados"}/>
  </>;
}
function StateDashboard({data,s,go,onEvidence,hasNew,children}:{data:State;s:Selection;go:Navigate;onEvidence:()=>void;hasNew:boolean;children:ReactNode}){
  return <><Context data={data} onEvidence={onEvidence} versionLink={selectionSearch({...s,version:data.version})} hasNew={hasNew} onNew={()=>go({version:""})}/>
    <div className="comparison-actions">{s.uf==="PR"&&s.year===2026&&<Internal s={s} patch={{view:"legal",year:2026,version:""}} go={go} className="button secondary">Prévia PLOA e LOA</Internal>}<Internal s={s} patch={{view:"compare"}} go={go} className="button secondary">Comparar UFs</Internal><Internal s={s} patch={{view:"history"}} go={go} className="button secondary">Ver evolução histórica</Internal></div>
    <section className="notice"><h2>Como ler o RREO</h2><p>Relatório Resumido da Execução Orçamentária, Anexo 01 — Balanço Orçamentário, {s.period}º bimestre. Os valores das células não são somados. Contas, colunas e subtotais podem representar conceitos diferentes.</p></section>
    <StateMetrics data={data} s={s} go={go}/>
    {children}
    <section className="panel"><div className="section-heading"><div><h2>Células do demonstrativo</h2><p>{formatCount(data.row_count)} células na consulta · Unidade conforme a coluna</p></div></div>
      {data.cells.length===0?<p className="empty-inline">Nenhuma célula corresponde ao filtro.</p>:<div className="table-wrap" role="region" tabIndex={0} aria-label="Células do RREO"><table className="responsive-table" role="table"><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Conta</th><th scope="col" role="columnheader">Rótulo</th><th scope="col" role="columnheader">Coluna</th><th scope="col" role="columnheader" className="number-cell">Valor informado</th></tr></thead><tbody role="rowgroup">{data.cells.map((c,i)=><tr role="row" key={data.offset+i}><th scope="row" role="rowheader"><MobileLabel>Conta</MobileLabel><span className="cell-value">{c.conta??"Não disponível"}</span><small>{c.cod_conta??"Sem código"}</small></th><td role="cell"><MobileLabel>Rótulo</MobileLabel><span className="cell-value">{c.rotulo??"Não disponível"}</span></td><td role="cell"><MobileLabel>Coluna</MobileLabel><span className="cell-value">{c.coluna??"Não disponível"}</span></td><td role="cell" className="number-cell"><MobileLabel>Valor informado</MobileLabel><span className="cell-value">{formatReportCell(c.value,c.coluna,s.year)}</span></td></tr>)}</tbody></table></div>}
      <Pagination page={s.page} total={data.row_count} limit={data.limit} onPage={page=>go({page})}/>
    </section></>;
}
function SourceList({data,s,go,page,onPage,onEvidence}:{data:PublicationPage;s:Selection;go:Navigate;page:number;onPage:(p:number)=>void;onEvidence:(version:string)=>void}){
  if(!data.items.length)return <section className="panel"><h2>Nenhuma publicação disponível</h2><p>Somente versões revisadas e ativadas aparecem no catálogo.</p></section>;
  return <section className="panel"><div className="section-heading"><div><h2>Catálogo de versões</h2><p>As versões históricas permanecem consultáveis pelo identificador original.</p></div></div>
    <div className="publication-list">{data.items.map(p=>{
      const patch:Partial<Selection>=p.source==="SIOP"?{view:"federal",year:p.publication.fiscal_year,version:p.version,function:""}:{view:"state",year:p.publication.fiscal_year,uf:p.publication.jurisdiction.slice(-2) as Selection["uf"],period:p.period??6,version:p.annex==="RREO-Anexo 02"?"":p.version,functionVersion:p.annex==="RREO-Anexo 02"?p.version:"",account:"",page:0};
      return <article className="publication-card" key={p.version}><div><span className="status-tag">{p.active?"Ativa":"Histórica"}</span>{p.synthetic&&<span className="synthetic-label">Sintética</span>}<h3>{p.source==="SIOP"?"União · OFSS":p.publication.jurisdiction+" · "+(p.annex??"RREO")+" · "+p.period+"º bimestre"} · {p.publication.fiscal_year}</h3><p>{formatCount(p.row_count)} {p.source==="SIOP"?"registros":"células"} · {formatDate(p.published_at)}</p><code className="break">{p.version}</code></div><div className="publication-actions"><Internal s={s} patch={patch} go={go} className="button primary">{p.active?"Consultar versão ativa":"Consultar versão histórica"}</Internal><button className="button secondary" onClick={e=>{e.currentTarget.focus();onEvidence(p.version);}}>Ver proveniência</button></div></article>;
    })}</div><Pagination page={page} total={data.total} limit={data.limit} onPage={onPage}/>
  </section>;
}
function StateAccount({account,onSubmit}:{account:string;onSubmit:(s:string)=>void}){
  const [draft,setDraft]=useState(account);
  return <form className="account-form" onSubmit={e=>{e.preventDefault();onSubmit(draft.trim());}}><label className="field"><span>Código da conta</span><input value={draft} maxLength={128} onChange={e=>setDraft(e.target.value)} placeholder="Todas as contas"/></label><button className="button secondary" type="submit">Filtrar conta</button></form>;
}
function Methodology(){return <details className="methodology"><summary>Metodologia e limites de cobertura</summary><div><p>O painel federal usa o SIOP, no universo dos Orçamentos Fiscal e da Seguridade Social (OFSS). Cada etapa é uma medida distinta. A razão pago/autorizado refere-se à mesma publicação, exercício e recorte; não representa avaliação de desempenho ou cumprimento de obrigação legal.</p><p>O RREO estadual vem do SICONFI (Anexos 01 e 02). Função/subfunção e natureza são demonstrativos distintos; não há cruzamento entre eles. O Anexo 02 não informa pagamentos. Os oito indicadores identificam as linhas I e VIII, sem somar células e sem incluir refinanciamento ou intra-orçamentárias. As células preservam o significado de conta, rótulo e coluna; não há consolidação automática dos estados, transferências, receitas ou restos a pagar. Ausência não equivale a zero. O escopo ainda não cobre todos os anexos, detalhamentos e exercícios.</p><p><ExternalLink url="https://orcamento.dados.gov.br/siopdoc/doku.php/acesso_publico:dados_abertos_loa">Documentação SIOP</ExternalLink> · <ExternalLink url="https://apidatalake.tesouro.gov.br/docs/siconfi/">Documentação SICONFI</ExternalLink></p></div></details>;}
export default function App(){
  const [s,go]=useSelection(),[sourcePage,setSourcePage]=useState(0),[evidence,setEvidence]=useState<string|null>(null);
  const issue=selectionIssue(location.search);
  useEffect(()=>{if(!issue&&["federal-compare","revenues","fiscal-result","debt"].includes(s.view)&&!s.options?.snapshot)go({options:{snapshot:"2026-12-26"}},true)},[issue,s.view,s.options?.snapshot,go]);
  const headingRef=useRef<HTMLHeadingElement>(null), previousView=useRef(s.view);
  useEffect(()=>{
    if(previousView.current!==s.view){
      previousView.current=s.view;
      headingRef.current?.focus({preventScroll:true});
      window.scrollTo({top:0,behavior:"auto"});
    }
  },[s.view]);
  const [publications,retrySources]=useRemote(issue||!(s.view==="sources"||s.view==="federal")?null:"publications:"+ (s.view==="sources"?sourcePage:0),signal=>api.publications(s.view==="sources"?sourcePage:0,signal));
  const [federal,retryFederal]=useRemote(!issue&&s.view==="federal"?JSON.stringify(["explore",s.year,s.version,s.function,s.classifications,s.group,s.stage,s.page]):null,signal=>api.explore(s,signal));
  const [coverage,retryCoverage]=useRemote(!issue&&(s.view==="states"||s.view==="state")?["coverage",s.year,s.period].join("|"):null,signal=>api.coverage(s,signal));
  const [state,retryState]=useRemote(!issue&&s.view==="state"?["state",s.year,s.uf,s.period,s.version,s.account,s.page].join("|"):null,signal=>api.state(s,signal));
  const [comparison,retryComparison]=useRemote(!issue&&s.view==="compare"?["comparison",s.year,s.period].join("|"):null,signal=>api.comparison(s,signal));
  const [history,retryHistory]=useRemote(!issue&&s.view==="history"?["history",s.uf,s.year,s.period].join("|"):null,signal=>api.history(s,signal));
  const current=s.view==="federal"&&federal.kind==="ready"?federal.data:s.view==="state"&&state.kind==="ready"?state.data:null;
  const currentVersion=current?.version;
  useEffect(()=>{if(!s.version&&currentVersion)go({version:currentVersion,page:s.page},true);},[s.version,currentVersion,go,s.page]);
  const active=s.view==="state"&&coverage.kind==="ready"?coverage.data.states.find(p=>p.uf===s.uf&&p.status==="available"):s.view==="federal"&&publications.kind==="ready"?publications.data.items.find(p=>p.active&&p.publication.fiscal_year===s.year&&p.source==="SIOP"):undefined;
  const hasNew=!!(s.version&&active?.version&&active.version!==s.version);
  const nav=(view:Selection["view"])=>({view,version:"",function:"",account:"",page:0} as Partial<Selection>);
  const viewTitle=s.view==="revenues"?"Receitas":s.view==="fiscal-result"?"Resultado fiscal":s.view==="debt"?"Dívida pública":s.view==="federal-compare"?"Comparar União · 2026 × 2027":s.view==="federal"?"Orçamento federal":s.view==="states"?"Orçamentos estaduais":s.view==="state"?STATES[s.uf]:s.view==="compare"?"Comparar estados":s.view==="history"?"Evolução histórica":s.view==="legal"?"Proposta e lei do Paraná":"Fontes e publicações";
  const viewDescription=s.view==="revenues"?"Arrecadação tributária, demais receitas e comparação das propostas.":s.view==="fiscal-result"?"Receitas e despesas primárias, superávit, déficit e juros.":s.view==="debt"?"Estoques, endividamento e fluxos orçamentários.":s.view==="federal-compare"?"Compare a proposta original de 2027 com a proposta, a lei ou a execução de 2026.":s.view==="federal"?"Da proposta orçamentária até o pagamento, em uma visão integrada.":s.view==="states"?"Explore a execução orçamentária das 27 unidades federativas.":s.view==="state"?"Execução orçamentária · RREO, Anexo 01":s.view==="compare"?"Compare os mesmos indicadores no mesmo exercício e bimestre.":s.view==="history"?"Acompanhe os valores acumulados e a evolução entre exercícios.":s.view==="legal"?"Consulte a reconciliação da proposta e da lei no piloto Paraná 2026.":"Consulte as versões e a proveniência dos dados.";
  const navigation=[{view:"federal",label:"Despesas federais",mark:"▤"},{view:"federal-compare",label:"Comparar anos",mark:"↗"},{view:"revenues",label:"Receitas",mark:"+"},{view:"fiscal-result",label:"Resultado fiscal",mark:"±"},{view:"debt",label:"Dívida pública",mark:"▥"},{view:"states",label:"Estados e DF",mark:"▦"},{view:"compare",label:"Comparar UFs",mark:"▥"},{view:"history",label:"Evolução",mark:"↗"},{view:"legal",label:"Proposta e lei · PR",mark:"≡"},{view:"sources",label:"Fontes e versões",mark:"◫"}] as const;
  return <div className="app-shell">
    <a className="skip-link" href="#main-content">Ir para o conteúdo</a>
    <header className="masthead"><div className="mast-inner"><div className="brand"><span className="brand-mark" aria-hidden="true"><i/><i/><i/></span><div><strong>completa<span>.</span></strong><div>Orçamento Aberto</div></div></div><nav aria-label="Navegação principal">
      {navigation.filter(item=>(item.view!=="federal-compare"&&!isFiscalView(item.view))||import.meta.env.VITE_STATIC_SNAPSHOT==="1").map(item=><Internal key={item.view} s={s} patch={item.view==="legal"?{...nav(item.view),year:2026,uf:"PR",period:5}:nav(item.view)} go={go} active={s.view===item.view||(item.view==="states"&&s.view==="state")}><span aria-hidden="true" className="nav-mark">{item.mark}</span><span>{item.label}</span></Internal>)}
    </nav><div className="sidebar-bottom"><span className="sidebar-status"><span/>Código aberto · AGPL-3.0</span><ExternalLink url="https://github.com/BPIKLER/completa-ploa">Repositório GitHub</ExternalLink></div></div></header>
    <div className="workspace">
    {import.meta.env.VITE_OFFLINE_PREVIEW==="1"&&<div className="offline-banner" role="status">Prévia offline da interface · somente os dados documentais fixos do Paraná estão disponíveis sem API.</div>}
    {import.meta.env.VITE_STATIC_SNAPSHOT==="1"&&<div className="offline-banner" role="status">Dados oficiais em fotografia de 26/12/2026 · União 2026, PLOA federal 2027 e estados no 5º bimestre de 2026. Consultas no navegador. <a href={import.meta.env.BASE_URL+"data/fontes-2026.zip"}>Baixar dados e evidências</a> · <a href={import.meta.env.BASE_URL+"data/LICENSES.txt"}>Fontes e licenças</a>.</div>}
    {testMode&&<div className="test-banner" role="status">DADOS SINTÉTICOS — apenas homologação (exceto a prévia documental identificada)</div>}
    <main id="main-content" className="main">
      <div className="workspace-top"><nav className="breadcrumb" aria-label="Localização"><span>Orçamento Aberto</span><span aria-hidden="true">/</span>{["state","compare","history"].includes(s.view)&&<><Internal s={s} patch={nav("states")} go={go}>Estados e DF</Internal><span aria-hidden="true">/</span></>}<span aria-current="page">{viewTitle}</span></nav><span className="workspace-period">{isFiscalView(s.view)?(s.options?.scope==="state"?s.uf+" · 2026 / RREO e RGF":"União · 2025–2027"):s.view==="federal-compare"?"2026 × 2027":s.view==="legal"?"PR · 2026":s.view==="sources"?"Catálogo":s.year+(s.view!=="federal"?" · "+s.period+"º bimestre":"")}</span></div>
      <section className="page-head"><div><h1 ref={headingRef} tabIndex={-1}>{viewTitle}</h1><p>{viewDescription}</p></div>{s.view==="state"&&<span className="page-uf" aria-label={"Unidade federativa "+s.uf}>{s.uf}</span>}</section>
      {!issue&&s.view==="federal"&&<section className="panel citizen-shortcuts"><h2>O que você quer saber?</h2><div className="comparison-actions">{[["10","Saúde"],["12","Educação"],["06","Segurança pública"],["09","Previdência"]].map(([code,label])=><button key={code} className="button secondary" onClick={()=>go({function:code,classifications:{}})} aria-pressed={s.function===code}>{label}</button>)}</div>{import.meta.env.VITE_STATIC_SNAPSHOT==="1"&&<div className="comparison-actions"><Internal s={s} go={go} patch={{view:"revenues"}}>De onde vem o dinheiro?</Internal><Internal s={s} go={go} patch={{view:"federal-compare"}}>O que mudou?</Internal><Internal s={s} go={go} patch={{view:"debt"}}>Qual é a dívida?</Internal></div>}</section>}
      {issue?<section className="message error-state" role="alert"><div><h2>Link de consulta inválido</h2><p>Um parâmetro da URL é inválido ou duplicado. Nenhum dado foi consultado. Corrija o link original ou inicie uma nova consulta com os filtros padrão.</p><button className="button primary" onClick={()=>go({view:s.view,year:s.view==="legal"?2026:2026,uf:"PR",period:s.view==="legal"?5:5,version:"",function:"",classifications:{},group:"function",functionVersion:"",account:"",page:0,stage:"paid"},true)}>Iniciar nova consulta</button></div></section>:null}
      {!issue&&s.view!=="sources"&&s.view!=="legal"&&s.view!=="federal-compare"&&!isFiscalView(s.view)&&<FilterPanel key={s.view} selection={s} onReset={()=>go({function:"",classifications:{},group:"function",functionVersion:"",account:"",stage:"paid",measure:"expense_paid",version:"",page:0})}>{close=><><Select label="Exercício" value={s.year} onChange={value=>go({year:Number(value)})}>{selectableYears(s.year).map(y=><option key={y} value={y}>{y}</option>)}</Select>
        {(s.view==="state"||s.view==="history")&&<Select label="Unidade federativa" value={s.uf} onChange={value=>go({uf:value as Selection["uf"]})}>{sortedStates.map(([code,name])=><option key={code} value={code}>{name} ({code})</option>)}</Select>}{(["state","states","compare","history"].includes(s.view))&&<Select label="Bimestre" value={s.period} onChange={value=>go({period:Number(value)})}>{(import.meta.env.VITE_STATIC_SNAPSHOT==="1"?[...new Set([5,s.period])]:[1,2,3,4,5,6]).map(n=><option key={n} value={n}>{n}º bimestre</option>)}</Select>}{s.view==="state"&&<StateAccount key={[s.year,s.uf,s.period,s.account].join("|")} account={s.account} onSubmit={account=>go({account,page:0})}/>}
        {s.view==="federal"&&<ClassificationFilters selection={s} facets={federal.kind==="ready"?federal.data.facets:undefined} onApply={patch=>{go(patch);close()}}/>}
        {s.version&&<div className="fixed-version"><span>Versão fixada nesta consulta</span><button className="text-button" onClick={()=>go({version:""})}>Consultar versão ativa</button></div>}
      </>}</FilterPanel>}
      {!issue&&s.view==="federal"&&<RemoteContent state={federal} retry={retryFederal} clearVersion={s.version?()=>go({version:""}):undefined}>{data=><FederalDashboard data={data} s={s} go={go} onEvidence={()=>setEvidence(data.version)} hasNew={hasNew}/>}</RemoteContent>}
      {!issue&&s.view==="federal-compare"&&<FederalComparison s={s} go={go}/>}
      {!issue&&isFiscalView(s.view)&&<FiscalDashboard key={s.view} mode={s.view} selection={s} go={go}/>}
      {!issue&&s.view==="states"&&<StateDirectory s={s} go={go} coverage={coverage} retry={retryCoverage}/>}
      {!issue&&s.view==="state"&&<RemoteContent state={state} retry={retryState} clearVersion={s.version?()=>go({version:""}):undefined}>{data=><StateDashboard data={data} s={s} go={go} onEvidence={()=>setEvidence(data.version)} hasNew={hasNew}><StateBreakdown selection={s} onChange={go} onEvidence={setEvidence}/></StateDashboard>}</RemoteContent>}
      {!issue&&s.view==="state"&&state.kind==="error"&&<StateBreakdown selection={s} onChange={go} onEvidence={setEvidence}/>}
      {!issue&&s.view==="compare"&&<RemoteContent state={comparison} retry={retryComparison}>{data=><ComparisonDashboard data={data} s={s} go={go}/>}</RemoteContent>}
      {!issue&&s.view==="history"&&<RemoteContent state={history} retry={retryHistory}>{data=><HistoryDashboard data={data} s={s} go={go}/>}</RemoteContent>}
      {!issue&&s.view==="legal"&&<LegalPilot selection={s} go={go}/>}
      {!issue&&s.view==="sources"&&import.meta.env.VITE_STATIC_SNAPSHOT==="1"&&<section className="panel"><h2>Índice de fontes adicionais</h2><p><a href={import.meta.env.BASE_URL+"data/proposal2027.audit.json"}>PLOA 2027 · recibos, fontes e páginas</a> · <a href="https://sidra.ibge.gov.br/tabela/1737">IPCA · IBGE</a> · <a href={import.meta.env.BASE_URL+"data/fiscal.json"}>Tesouro, BCB, RREO 06 e RGF 02 · dados e recibos por UF</a> · <Internal s={s} go={go} patch={{view:"legal",year:2026,uf:"PR",period:5}}>Paraná · documentos legais</Internal></p><p>Esses conjuntos complementam as 55 publicações de despesas e não integram o mesmo catálogo de ativação.</p></section>}
      {!issue&&s.view==="sources"&&<RemoteContent state={publications} retry={retrySources}>{data=><SourceList data={data} s={s} go={go} page={sourcePage} onPage={setSourcePage} onEvidence={setEvidence}/>}</RemoteContent>}
      {(s.view==="federal"||s.view==="state")&&(s.view==="federal"?federal.kind==="error":state.kind==="error")&&<div className="catalog-link comparison-actions"><Internal s={s} patch={nav("sources")} go={go} className="button secondary">Verificar outras versões no catálogo</Internal><Internal s={s} patch={{...nav("legal"),year:2026,uf:"PR",period:5}} go={go} className="button secondary">Abrir prévia documental Paraná 2026</Internal></div>}
      <Methodology/>
    </main>
    <footer className="footer"><div><strong>completa. · Orçamento Aberto</strong><p>Gratuito, sem cadastro e de código aberto.</p></div><div><ExternalLink url="https://github.com/BPIKLER/completa-ploa">Código-fonte · AGPL-3.0</ExternalLink></div></footer>
    </div>
    {evidence&&<Evidence version={evidence} onClose={()=>setEvidence(null)}/>}
  </div>;
}
