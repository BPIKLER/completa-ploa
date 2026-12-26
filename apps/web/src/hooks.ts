import {useEffect,useState,useCallback,useRef} from "react";
import {readSelection,selectionSearch,changeSelection,type Selection} from "./selection";

export function useSelection() {
  const [value,setValue]=useState(()=>readSelection(location.search));
  const offline=import.meta.env.VITE_OFFLINE_PREVIEW==="1";
  const local=useRef(value);
  useEffect(()=>{if(offline)return;const onPop=()=>{const next=readSelection(location.search);local.current=next;setValue(next);};window.addEventListener("popstate",onPop);return()=>window.removeEventListener("popstate",onPop);},[offline]);
  const navigate=useCallback((patch:Partial<Selection>,replace=false)=>{
    const current=offline?local.current:readSelection(location.search);
    const next=changeSelection(current,patch),search=selectionSearch(next);
    if(offline){local.current=next;setValue(next);return;}
    if(location.search!==search) {
      if(replace)history.replaceState(null,"",search);else history.pushState(null,"",search);
    }
    local.current=next;setValue(next);
  },[offline]);
  return [value,navigate] as const;
}
export type Remote<T>={kind:"loading"}|{kind:"ready";data:T}|{kind:"error";error:Error};
export function useRemote<T>(key:string|null,load:(signal:AbortSignal)=>Promise<T>) {
  const [retry,setRetry]=useState(0);
  const id=key===null?null:key+"|"+retry;
  const [stored,setStored]=useState<{id:string|null;state:Remote<T>}>({id:null,state:{kind:"loading"}});
  // key inclui todos os parâmetros efetivos; não renderizar dados do key anterior.
  useEffect(()=>{
    if(id===null)return;
    const controller=new AbortController();
    let current=true;
    load(controller.signal).then(data=>{if(current)setStored({id,state:{kind:"ready",data}});})
      .catch((error:unknown)=>{if(current&&!controller.signal.aborted)setStored({id,state:{kind:"error",error:error instanceof Error?error:new Error("Falha na consulta")}});});
    return()=>{current=false;controller.abort();};
    // A identidade semântica da consulta é id, e não a referência da função.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[id]);
  const state:Remote<T>=id!==null&&stored.id===id?stored.state:{kind:"loading"};
  return [state,()=>setRetry(n=>n+1)] as const;
}
