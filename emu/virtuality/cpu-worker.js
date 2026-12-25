/* Browser worker frontend for the separately licensed GPL-2 PUAE core. */
let M, tracker, latch, clock, timer, paused=true, failed=false, frame=0, completed=0, updates=0;
let input={poses:[[0,0,0,0,0,0],[0,0,0,-180,0,0]],bits:0}, applied=0;
const log=[];let tickTotal=0;const audioStats={frames:0,nonzero:0,peak:0};
const version=new URL(self.location.href).searchParams.get('v')||'20261225-motion1';
const errorsReady=import('./errors.js?v=20261225-motion1');
function message(type,data={}){self.postMessage({type,...data});}
async function fail(error){failed=true;clearTimeout(timer);const {describeError}=await errorsReady;const errorInfo=describeError(error,'Running the Amiga');message('error',{error:errorInfo.summary,errorInfo,log});}
function trace(line){line=String(line);log.push(line);if(log.length>100)log.shift();if(/Virtuality browser|FAILED|Illegal instruction/.test(line))message('log',{line});}
function entries(buffer){
  const data=new Uint8Array(buffer),view=new DataView(buffer),decoder=new TextDecoder();let offset=0,result=[];
  while(offset+30<=data.length&&view.getUint32(offset,true)===0x04034b50){
    const flags=view.getUint16(offset+6,true),method=view.getUint16(offset+8,true),size=view.getUint32(offset+18,true);
    const length=view.getUint16(offset+26,true),extra=view.getUint16(offset+28,true);
    if(method!==0||(flags&8))throw Error('Unexpected extracted-media archive format');
    const name=decoder.decode(data.subarray(offset+30,offset+30+length));
    const start=offset+30+length+extra,end=start+size;
    if(end>data.length||name.startsWith('/')||name.split('/').some(p=>p==='..'||p===''))throw Error('Invalid extracted-media path');
    result.push([name,data.subarray(start,end)]);offset=end;
  }
  return result;
}
function mkdir(path){let current='';for(const part of path.split('/').filter(Boolean)){current+='/'+part;try{M.FS.mkdir(current);}catch(e){if(!M.FS.analyzePath(current).exists)throw e;}}}
function buttons(){
  const auto=(updates>=10&&updates<12?8:0)|(updates>=30&&updates<40?4:0);
  const bits=latch.sample(updates)|auto;
  if((bits^applied)&8)M._wasm_key_event(Number(Boolean(bits&8)),99,99,0);
  // Libretro port zero is the Amiga's original joystick port (JOY2).
  M._wasm_set_joypad(0,((bits&1)?1<<7:0)|((bits&2)?1<<6:0)|((bits&4)?1<<5:0));
  applied=bits;
}
function tick(){
  if(paused||failed)return;
  try{
    const begin=performance.now();M._vt_clock(clock.sample(begin));updates=M._vt_logic_updates();buttons();
    tracker.poses=input.poses;
    const next=tracker.next(begin,M._vt_serial_rx_count());
    if(next){const p=M._malloc(next.length);M.HEAPU8.set(next,p);const ok=M._vt_serial_rx(p,next.length);M._free(p);if(!ok)throw Error('Tracker receive queue overflow');}
    M._wasm_tick();++frame;updates=M._vt_logic_updates();
    const audioN=M._wasm_get_audio_accum_count();
    if(audioN){
      const left=new Float32Array(M.HEAPU8.buffer,M._wasm_get_audio_accum_L(),audioN).slice(),right=new Float32Array(M.HEAPU8.buffer,M._wasm_get_audio_accum_R(),audioN).slice();
      M._wasm_reset_audio_accum();audioStats.frames+=audioN;
      for(let i=0;i<audioN;i++){audioStats.nonzero+=Number(left[i]!==0)+Number(right[i]!==0);audioStats.peak=Math.max(audioStats.peak,Math.abs(left[i]),Math.abs(right[i]));}
      self.postMessage({type:'audio',left,right},[left.buffer,right.buffer]);
    }
    const n=M._vt_serial_tx_length();
    if(n){tracker.receive(M.HEAPU8.slice(M._vt_serial_tx_ptr(),M._vt_serial_tx_ptr()+n));M._vt_serial_tx_clear();}
    if(M._vt_failed()||M._vt_serial_failed())throw Error('The emulator rejected unsupported board or serial work.');
    const id=M._vt_job_take();
    if(id){const bytes=M.HEAPU8.slice(M._vt_job_ptr(),M._vt_job_ptr()+M._vt_job_length()).buffer;self.postMessage({type:'board',id,update:M._vt_job_update(),bytes},[bytes]);}
    tickTotal+=performance.now()-begin;
    if(frame%100===0){message('heartbeat',{frame,memory:M.HEAPU8.byteLength,serialBaud:tracker.baud,completed,updates,updateHz:M._vt_update_hz(),activeMs:clock.elapsed,audio:{...audioStats},tickMs:tickTotal/100});tickTotal=0;}
    timer=setTimeout(tick,Math.max(0,20-(performance.now()-begin)));
  }catch(error){fail(error);}
}
self.onmessage=async({data})=>{
  let stage=data.type==='init'?'Loading the Amiga processor':data.type==='boot'?'Starting the original Amiga game':'Running the Amiga';
  try{
    if(data.type==='init'){
      if(typeof WebAssembly.Tag!=='function')throw Error('This player needs a newer browser. Update Chrome, Firefox or Safari, then reload.');
      const [{Tracker},{PulseLatch},{ActiveClock}]=await Promise.all([import('./serial.js?v='+version),import('./input-latch.js?v='+version),import('./active-clock.js?v='+version)]);tracker=new Tracker();latch=new PulseLatch();clock=new ActiveClock();latch.update(input.bits,updates,input.force);
      importScripts('core/puae.js?v='+version);
      M=await createPuaeModule({locateFile:name=>new URL('core/'+name+'?v='+version,self.location.href).href,print:(...parts)=>trace(parts.join(' ')),printErr:(...parts)=>trace(parts.join(' '))});
      message('reply',{request:data.request,result:true});
    }else if(data.type==='boot'){
      mkdir('/uae_system/dh0');mkdir('/env');
      M.FS.writeFile('/uae_system/kickstart.rom',new Uint8Array(data.rom));
      for(const[name,bytes]of entries(data.zip)){const path='/uae_system/dh0/'+name;mkdir(path.slice(0,path.lastIndexOf('/')));M.FS.writeFile(path,bytes);}
      const config=await(await fetch('amiga.uae')).text();
      M.FS.writeFile('/uae_system/puae_libretro_global.uae',config);
      if(!M.ccall('wasm_boot','number',['string'],['']))throw Error('Amiga core could not start');
      paused=false;clock.resume(performance.now());tick();message('reply',{request:data.request,result:true});
    }else if(data.type==='input'){
      input=data.state;if(latch)latch.update(input.bits,updates,input.force);
    }else if(data.type==='ack'){
      if(!M._vt_ack(data.id,data.ready))throw Error('Stale or invalid board completion');
      completed=M._vt_submissions();
    }else if(data.type==='pause'){
      if(data.paused)clock.pause(performance.now());else clock.resume(performance.now());
      paused=data.paused;M._wasm_reset_audio_accum();clearTimeout(timer);latch.clear();input.bits=0;buttons();if(!paused)tick();
    }else if(data.type==='inspect'){
      const files={};for(const path of ['startup.log','nm.log']){try{files[path]=M.FS.readFile('/uae_system/dh0/'+path,{encoding:'utf8'});}catch{}}
      message('reply',{request:data.request,result:{files,frame,completed,updates,updateHz:M._vt_update_hz(),activeMs:clock.elapsed,log,memory:M?.HEAPU8.byteLength}});
    }
  }catch(error){
    if(data.request){failed=true;clearTimeout(timer);const {describeError}=await errorsReady;const errorInfo=describeError(error,stage);message('reply',{request:data.request,error:errorInfo.summary,errorInfo,log});}
    else await fail(error);
  }
};
