let worker:Worker|undefined,seq=0;
export function staticRequest(path:string,signal:AbortSignal):Promise<unknown>{
  worker??=new Worker(new URL("./pagesWorker.ts",import.meta.url),{type:"module"});
  const current=worker,id=++seq;
  return new Promise((resolve,reject)=>{
    function cleanup(){current.removeEventListener("message",receive);current.removeEventListener("error",failed);signal.removeEventListener("abort",abort);}
    function abort(){cleanup();reject(new DOMException("Abortado","AbortError"));}
    function failed(){cleanup();current.terminate();if(worker===current)worker=undefined;reject(Object.assign(new Error("Falha ao carregar motor estático."),{status:502}));}
    function receive(e:MessageEvent<{id:number;value?:unknown;status?:number;message?:string}>){
      if(e.data.id!==id)return;cleanup();if(e.data.status)reject(Object.assign(new Error(e.data.message),{status:e.data.status}));else resolve(e.data.value);
    }
    if(signal.aborted){abort();return;}
    current.addEventListener("message",receive);current.addEventListener("error",failed);signal.addEventListener("abort",abort,{once:true});current.postMessage({id,path});
  });
}
