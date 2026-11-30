import {stageError} from './errors.js?v=20261129-assets1';

function fileReaderBytes(blob){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error||Error('The file could not be read.'));
    reader.onabort=()=>reject(new DOMException('The file read was aborted.','AbortError'));
    reader.readAsArrayBuffer(blob);
  });
}

// Avoid one large Android content-provider read. The fallback is local FileReader,
// never fetch/upload; all bytes still go through the existing identity checks.
export async function readLocalFile(file,label,progress=()=>{}, {chunkSize=1024*1024,fallback=fileReaderBytes}={}){
  try{
    const bytes=new Uint8Array(file.size);
    for(let at=0;at<file.size;at+=chunkSize){
      const part=file.slice(at,Math.min(at+chunkSize,file.size));
      let buffer;
      try{buffer=await part.arrayBuffer();}
      catch(error){
        if(!['AbortError','NotReadableError','UnknownError'].includes(error?.name))throw error;
        buffer=await fallback(part);
      }
      if(buffer.byteLength!==part.size)throw Error('The file read ended before all bytes were available.');
      bytes.set(new Uint8Array(buffer),at);
      progress(`Reading ${label} on this device… ${Math.round((at+part.size)*100/file.size)}%`);
    }
    return bytes.buffer;
  }catch(error){
    const problem=stageError(error,`Reading ${label}`);
    problem.details+='\n\nChoose this file again from device storage and retry.';
    throw problem;
  }
}
