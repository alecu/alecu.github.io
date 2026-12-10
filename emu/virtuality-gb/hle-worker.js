// TypeScript graphics/media runtime. No Python interpreter or external CDN.
const errorsReady=import('./errors.js?v=20261210-gb1');
let board,modules;
const version=new URL(self.location.href).searchParams.get('v')||'20261210-gb1';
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
      const game=data.game||'nm';if(!['nm','gb'].includes(game))throw Error('Unsupported game');
      const response=await fetch(game==='gb'?'Startup-Gridbusters':'Startup-Sequence');if(!response.ok)throw Error('Could not download startup configuration');
      let startup=await response.text();
      if(data.network&&game==='gb'){
        if(!Number.isInteger(data.network.node)||data.network.node<1||data.network.node>4)throw Error('Invalid assigned pod');
        if(startup.split('SetEnv nodeid su1\n').length!==2)throw Error('Startup identity configuration differs');
        startup=startup.replace('SetEnv nodeid su1\n','SetEnv nodeid su'+data.network.node+'\n');
      }else if(data.network){
        if(!Number.isInteger(data.network.node)||data.network.node<1||data.network.node>4)throw Error('Invalid assigned pod');
        if(startup.split('SetEnv nodeid su1\n').length!==2)throw Error('Startup identity configuration differs');
        startup=startup.replace('SetEnv nodeid su1\n','SetEnv nodeid su'+data.network.node+'\n');
        const seconds=data.network.gameSeconds??210;
        if(!Number.isInteger(seconds)||seconds<1||seconds>210)throw Error('Invalid original round duration');
        if(startup.split('t210 > Work:nm.log').length!==2)throw Error('Original duration option differs');
        startup=startup.replace('t210 > Work:nm.log','t'+seconds+' > Work:nm.log');
      }
      // Grid Busters always gets the pod's SwiftNet card and original driver: without its network the original
      // game writes through a null packet at the first hit/score event (docs/EVIDENCE.md, 2026-12-10).
      const files=await modules[1].extractMedia(new Uint8Array(data.hdf),startup,Boolean(data.network)||game==='gb',game);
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
