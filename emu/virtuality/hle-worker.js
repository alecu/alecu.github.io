let py;
const base='https://cdn.jsdelivr.net/pyodide/v0.28.3/full/';
self.onmessage=async({data})=>{
  try{
    let result;
    if(data.type==='init'){
      importScripts(base+'pyodide.js');
      py=await loadPyodide({indexURL:base});
      const zip=await(await fetch('python.zip')).arrayBuffer();py.unpackArchive(zip,'zip',{extractDir:'/python'});
      py.runPython("import sys; sys.path.insert(0, '/python'); from browser_board import Board; board = Board()");
      result=true;
    }else if(data.type==='media'){
      py.FS.writeFile('/input.hdf',new Uint8Array(data.hdf));
      const startup=await(await fetch('Startup-Sequence')).text();py.globals.set('startup',startup);
      py.runPython("from browser_media import prepare_media; media_zip = prepare_media('/input.hdf', startup)");
      const proxy=py.globals.get('media_zip');result=proxy.toJs().slice().buffer;proxy.destroy();
      py.runPython('del media_zip');py.FS.unlink('/input.hdf');
      self.postMessage({type:'reply',request:data.request,result},[result]);return;
    }else if(data.type==='board'){
      py.globals.set('request_data',new Uint8Array(data.bytes));
      result=JSON.parse(py.runPython('board.process(bytes(request_data.to_py()))'));
      py.globals.delete('request_data');
    }
    self.postMessage({type:'reply',request:data.request,result});
  }catch(error){self.postMessage({type:'reply',request:data.request,error:String(error?.stack??error)});}
};
