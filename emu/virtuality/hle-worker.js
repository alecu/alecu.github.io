// TypeScript graphics/media runtime. No Python interpreter or external CDN.
const errorsReady=import('./errors.js?v=20261129-assets1');
let board,modules;
const version=new URL(self.location.href).searchParams.get('v')||'20261129-assets1';
// Native WebCrypto hashes yield; process requests in their original order.
let queue=Promise.resolve();
self.onmessage=({data})=>{queue=queue.then(()=>handle(data));};
async function handle(data){
  let stage='Starting the graphics processor';
  try{
    let result;
    if(data.type==='init'){
      modules=await Promise.all([import('./graphics-'+version+'/board.js'),import('./graphics-'+version+'/media.js')]);
      board=new modules[0].Board();result={backend:'typescript'};
    }else if(data.type==='media'){
      stage='Reading your disk image';
      const response=await fetch('Startup-Sequence');if(!response.ok)throw Error('Could not download startup configuration');
      const files=await modules[1].extractMedia(new Uint8Array(data.hdf),await response.text());
      result=modules[1].storedZip(files).buffer;
      self.postMessage({type:'reply',request:data.request,result},[result]);return;
    }else if(data.type==='board'){
      stage='Processing a graphics frame';
      result=await board.process(new Uint8Array(data.bytes));
    }else throw Error('Unknown graphics request');
    self.postMessage({type:'reply',request:data.request,result});
  }catch(error){
    const {describeError}=await errorsReady;const errorInfo=describeError(error,stage);
    self.postMessage({type:'reply',request:data.request,error:errorInfo.summary,errorInfo});
  }
}
