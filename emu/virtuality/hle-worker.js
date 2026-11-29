let py;
const errorsReady=import('./errors.js?v=20261129-errors2');
const base='https://cdn.jsdelivr.net/pyodide/v0.28.3/full/';
self.onmessage=async({data})=>{
  let stage='Starting the graphics processor';
  try{
    let result;
    if(data.type==='init'){
      importScripts(base+'pyodide.js');
      py=await loadPyodide({indexURL:base});
      stage='Loading graphics code';
      const response=await fetch('python.zip');if(!response.ok)throw Error('Could not download graphics code (HTTP '+response.status+')');
      const zip=await response.arrayBuffer();py.unpackArchive(zip,'zip',{extractDir:'/python'});
      stage='Importing graphics code';
      py.runPython("import sys; sys.path.insert(0, '/python'); from browser_board import Board; board = Board()");
      result=true;
    }else if(data.type==='media'){
      stage='Reading your disk image';
      py.FS.writeFile('/input.hdf',new Uint8Array(data.hdf));
      const startup=await(await fetch('Startup-Sequence')).text();py.globals.set('startup',startup);
      py.runPython("from browser_media import prepare_media; media_zip = prepare_media('/input.hdf', startup)");
      const proxy=py.globals.get('media_zip');result=proxy.toJs().slice().buffer;proxy.destroy();
      py.runPython('del media_zip');py.FS.unlink('/input.hdf');
      self.postMessage({type:'reply',request:data.request,result},[result]);return;
    }else if(data.type==='board'){
      stage='Processing a graphics frame';
      py.globals.set('request_data',new Uint8Array(data.bytes));
      result=JSON.parse(py.runPython('board.process(bytes(request_data.to_py()))'));
      py.globals.delete('request_data');
    }
    self.postMessage({type:'reply',request:data.request,result});
  }catch(error){
    const {describeError}=await errorsReady;const errorInfo=describeError(error,stage);
    self.postMessage({type:'reply',request:data.request,error:errorInfo.summary,errorInfo});
  }
};
