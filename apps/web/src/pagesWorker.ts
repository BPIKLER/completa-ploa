import {routeSnapshot,SnapshotError} from "./pagesData";
const cache=new Map<string,Promise<unknown>>();
async function load<T>(file:string):Promise<T>{
  if(!cache.has(file)){
    const request=(async()=>{
      const res=await fetch(import.meta.env.BASE_URL+"data/"+file,{credentials:"omit"});
      if(!res.ok)throw new SnapshotError(res.status,"Dados do recorte indisponíveis.");
      if(file.endsWith(".gz")){
        if(!res.body)throw new SnapshotError(502,"Snapshot incompleto.");
        return new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).json();
      }
      return res.json();
    })();
    cache.set(file,request);request.catch(()=>cache.delete(file));
  }
  return cache.get(file)! as Promise<T>;
}
self.onmessage=async(event:MessageEvent<{id:number;path:string}>)=>{
  const {id,path}=event.data;
  try{self.postMessage({id,value:await routeSnapshot(path,load)});}
  catch(error){self.postMessage({id,status:error instanceof SnapshotError?error.status:502,message:error instanceof Error?error.message:"Erro no snapshot."});}
};
