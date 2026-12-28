const version=new URL(self.location.href).searchParams.get('v');
self.onmessage=async({data:config})=>{
  let stage='Downloading game files';
  try{
    const [{openAssets},{checkAssetSource}]=await Promise.all([import('./asset-package.js?v='+version),import('./asset-source.js?v='+version)]);
    const response=await fetch(checkAssetSource(config));if(!response.ok)throw Error('Could not download game files (HTTP '+response.status+').');
    if(!response.body)throw Error('The game download has no content.');
    const reader=response.body.getReader(),bytes=new Uint8Array(config.bytes);let at=0;
    try{while(true){const {value,done}=await reader.read();if(done)break;if(at+value.length>bytes.length)throw Error('The game download exceeds its declared size.');bytes.set(value,at);at+=value.length;self.postMessage({type:'status',text:'Downloading game files… '+Math.round(at*100/bytes.length)+'%'});}}
    catch(error){await reader.cancel().catch(()=>{});throw error;}
    if(at!==bytes.length)throw Error('The game download ended early.');
    stage='Opening the game package';
    const media=await openAssets(bytes,config,text=>self.postMessage({type:'status',text}));
    self.postMessage({type:'ready',...media},[media.hdf,media.romBytes]);
  }catch(error){const {describeError}=await import('./errors.js?v='+version);self.postMessage({type:'error',errorInfo:describeError(error,stage)});}
};
