import {useEffect,useState} from "react";
import {DIMENSIONS,isCode,type Classifications,type Dimension} from "./classifications";
import {api,type FederalExplore,type Facet} from "./api";
import {useRemote} from "./hooks";
import type {Selection} from "./selection";

function OptionSearch({s,dimension,onPick}:{s:Selection;dimension:Dimension;onPick:(code:string)=>void}){
  const [term,setTerm]=useState(""),[searched,setSearched]=useState("");
  const [remote,retry]=useRemote(searched?JSON.stringify([s.year,s.version,s.function,s.classifications,dimension,searched]):null,signal=>api.options(s,dimension,searched,signal));
  return <div className="facet-search">
    <label className="field code-field"><span>Buscar código ou descrição</span><input maxLength={80} value={term} onChange={e=>setTerm(e.target.value)} placeholder="Ex.: atenção, 301" aria-label={"Buscar "+dimension} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();if(term.trim().length>=2)setSearched(term.trim())}}}/></label>
    <button type="button" className="button secondary" disabled={term.trim().length<2} onClick={()=>searched===term.trim()?retry():setSearched(term.trim())}>Buscar opções</button>
    {searched&&remote.kind==="loading"&&<small role="status">Buscando…</small>}
    {searched&&remote.kind==="error"&&<small role="status">Busca indisponível. Tente novamente.</small>}
    {searched&&remote.kind==="ready"&&<><label className="field"><span>Resultados da busca</span><select value="" onChange={e=>{if(e.target.value)onPick(e.target.value);}}><option value="">{remote.data.options.length?"Escolha um resultado":"Nenhuma opção"}</option>{remote.data.options.map(o=><option key={o.code} value={o.code}>{o.code} · {o.label}</option>)}</select></label>{remote.data.truncated&&<small>Refine a busca para ver outros resultados.</small>}</>}
  </div>;
}
export function ClassificationFilters({selection,facets,onApply}:{selection:Selection;facets:FederalExplore["facets"]|undefined;onApply:(patch:Partial<Selection>)=>void}){
  const selected={...selection.classifications,function:selection.function};
  const [draft,setDraft]=useState<Classifications>(selected);
  const serialized=JSON.stringify(selected);
  useEffect(()=>setDraft(JSON.parse(serialized)),[serialized,selection.year,selection.version]);
  const update=(key:Dimension,value:string)=>setDraft(d=>({...d,[key]:value}));
  const invalid=Object.values(draft).some(v=>v&&!isCode(v));
  const field=(d:typeof DIMENSIONS[number])=>{
        const facet=facets?.[d.key];const value=draft[d.key]??"";
        const manual=facet?.truncated||!!value&&!facet?.options.some(o=>o.code===value);
        return <div className="classification-field" key={d.key}><label className="field"><span>{d.label}</span><select value={value} disabled={!facet&&!value} onChange={e=>update(d.key,e.target.value)}><option value="">Todas / todos</option>{facet?.options.map(o=><option key={o.code} value={o.code}>{o.code}{o.label?" · "+o.label:""}</option>)}{value&&!facet?.options.some(o=>o.code===value)&&<option value={value}>{value}</option>}</select></label>{manual&&<label className="field code-field"><span>Código exato · {d.label}</span><input maxLength={32} value={value} onChange={e=>update(d.key,e.target.value)} placeholder="Código da classificação"/></label>}{facet?.truncated&&<><small>Primeiros 100 códigos.</small><details><summary>Buscar outras opções</summary><OptionSearch s={{...selection,classifications:Object.fromEntries(Object.entries(draft).filter(([k,v])=>k!=="function"&&v)),function:draft.function??""}} dimension={d.key} onPick={code=>update(d.key,code)}/></details></>}</div>;
  };
  return <form className="classification-filters" onSubmit={e=>{
    e.preventDefault();
    if(invalid)return;
    const classifications=Object.fromEntries(Object.entries(draft).filter(([k,v])=>k!=="function"&&v));
    onApply({function:draft.function??"",classifications,page:0});
  }}>
    <div className="classification-grid">{DIMENSIONS.filter(d=>["function","nature","agency"].includes(d.key)).map(field)}</div>
    <details className="advanced-filters"><summary>Mais filtros por classificação</summary><div className="classification-grid">{DIMENSIONS.filter(d=>!["function","nature","agency"].includes(d.key)).map(field)}</div></details>
    <div className="classification-actions"><span>{invalid?"Use somente códigos válidos.":"Os filtros editados só alteram os resultados após aplicar. Para quê? Função. Com o quê? Natureza. Quem gasta? Órgão."}</span><button type="submit" className="button primary" disabled={invalid||!facets}>Aplicar e ver resultados</button></div>
  </form>;
}
