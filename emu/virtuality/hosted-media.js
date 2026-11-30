import {workerError} from './errors.js?v=20261129-assets1';
export function hostedMedia(config,status){
  return new Promise((resolve,reject)=>{
    const worker=new Worker('asset-worker.js?v=20261129-assets1');
    const done=(error,media)=>{clearTimeout(timer);worker.terminate();error?reject(error):resolve(media);};
    const timer=setTimeout(()=>done(Error('The game download took too long. Check the connection and retry.')),180000);
    worker.onerror=event=>{event.preventDefault();done(Error(event.message||'The game download worker could not load.'));};
    worker.onmessage=({data})=>{if(data.type==='status')status(data.text);else if(data.type==='ready')done(null,{hdf:data.hdf,romBytes:data.romBytes});else if(data.type==='error')done(workerError(data));};
    worker.postMessage(config);
  });
}
