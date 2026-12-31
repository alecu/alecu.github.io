/* Browser worker frontend for the separately licensed GPL-2 PUAE core. */
let M, tracker, latch, clock, wire, pacer, timer, paused=true, failed=false, frame=0, completed=0, updates=0;
let observedLog='',lastWireStatsAt=-Infinity,lastSpeedMs=-Infinity;
let profile=null,wakeAt=null,probe=null,graphics=false,lastAck=null,wakeup=null;
function cancelTick(){
  clearTimeout(timer);
  wakeup?.cancel();
  wakeAt=null;
}
let tickBegin=null,lastTickBegin=null;const tickTiming={lastTickMs:0,maxTickMs:0,maxTickGapMs:0};
let input={poses:[[0,0,0,0,0,0],[0,0,0,-180,0,0]],bits:0}, applied=0;
const log=[];let tickTotal=0;const audioStats={frames:0,nonzero:0,peak:0};
const version=new URL(self.location.href).searchParams.get('v')||'20261231-frames6';
const errorsReady=import('./errors.js?v=20261231-frames6');
function message(type,data={}){self.postMessage({type,...data});}
async function fail(error){if(failed)return;failed=true;cancelTick();wire?.close();const {describeError}=await errorsReady;const errorInfo=describeError(error,'Running the Amiga');errorInfo.details+='\n\nRuntime diagnostics\n'+JSON.stringify({frame,updates,tickTiming,currentTickMs:tickBegin===null?null:performance.now()-tickBegin,network:wire?.failureStats??wire?.stats()},null,2);message('error',{error:errorInfo.summary,errorInfo,log});}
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
  const auto=wire?wire.buttons():(updates>=10&&updates<12?8:0)|(updates>=30&&updates<40?4:0);
  const bits=(latch.sample(updates)&(wire?3:15))|auto;
  if((bits^applied)&8)M._wasm_key_event(Number(Boolean(bits&8)),99,99,0);
  if(wire&&((bits^applied)&4))M._wasm_key_event(Number(Boolean(bits&4)),291,0,0);
  // Libretro port zero is the Amiga's original joystick port (JOY2).
  M._wasm_set_joypad(0,((bits&1)?1<<7:0)|((bits&2)?1<<6:0)|(!wire&&(bits&4)?1<<5:0));
  applied=bits;
}
function tick(){
  if(paused||failed)return;
  try{
    const begin=performance.now();tickBegin=begin;if(lastTickBegin!==null)tickTiming.maxTickGapMs=Math.max(tickTiming.maxTickGapMs,begin-lastTickBegin);lastTickBegin=begin;wire?.pump();M._vt_clock(clock.sample(begin));updates=M._vt_logic_updates();
    if(profile&&wakeAt!==null)profile.timerSlipMs+=begin-wakeAt;
    // Display only: core calls completed by this active time (speed-meter.js).
    if(clock.elapsed-lastSpeedMs>=1000){
      lastSpeedMs=clock.elapsed;
      if(profile&&M._vt_speed_stats)profile.quick=[0,1,2].map(i=>M._vt_speed_stats(i));
      if(profile&&M._vt_block_stats)profile.blocks=[0,1,2].map(i=>M._vt_block_stats(i));
      if(profile&&M._vt_dispatch_stats)profile.dispatch=[0,1,2].map(i=>M._vt_dispatch_stats(i));
      if(profile&&M._vt_move_mask)profile.moveMask=M._vt_move_mask();
      if(profile&&M._vt_chip_lines)profile.scans=M._vt_chip_lines();
      if(profile&&M._vt_fpu_mask)profile.fpuMask=M._vt_fpu_mask();
      self.postMessage({type:'speed',frame,activeMs:clock.elapsed,updates,profile});
    }
    buttons();
    tracker.poses=input.poses;
    const next=tracker.next(begin,M._vt_serial_rx_count());
    if(next){const p=M._malloc(next.length);M.HEAPU8.set(next,p);const ok=M._vt_serial_rx(p,next.length);M._free(p);if(!ok)throw Error('Tracker receive queue overflow');}
    probe?.begin();
    const coreStart=profile?performance.now():0;
    M._wasm_tick();
    if(profile){
      const coreMs=performance.now()-coreStart;
      probe?.end(coreMs);
      profile.coreMs+=coreMs;
    }
    ++frame;updates=M._vt_logic_updates();
    const audioN=M._wasm_get_audio_accum_count();
    if(audioN){
      const left=new Float32Array(M.HEAPU8.buffer,M._wasm_get_audio_accum_L(),audioN).slice(),right=new Float32Array(M.HEAPU8.buffer,M._wasm_get_audio_accum_R(),audioN).slice();
      M._wasm_reset_audio_accum();audioStats.frames+=audioN;
      for(let i=0;i<audioN;i++){audioStats.nonzero+=Number(left[i]!==0)+Number(right[i]!==0);audioStats.peak=Math.max(audioStats.peak,Math.abs(left[i]),Math.abs(right[i]));}
      self.postMessage({type:'audio',left,right},[left.buffer,right.buffer]);
    }
    const n=M._vt_serial_tx_length();
    if(n){tracker.receive(M.HEAPU8.slice(M._vt_serial_tx_ptr(),M._vt_serial_tx_ptr()+n));M._vt_serial_tx_clear();}
    if(M._vt_failed()||M._vt_serial_failed()||(wire&&M._sw_stats(3)))throw Error('The emulator rejected unsupported board, serial or network work.');
    if(wire&&frame%5===0){
      let text='';try{text=M.FS.readFile('/uae_system/dh0/nm.log',{encoding:'utf8'});}catch{}
      if(text!==observedLog){observedLog=text;message('guest-log',{text,epoch:performance.timeOrigin+performance.now()});}
    }
    const id=M._vt_job_take();
    if(id){
      const ready=graphics?performance.timeOrigin+performance.now():0;
      const bytes=M.HEAPU8.slice(M._vt_job_ptr(),M._vt_job_ptr()+M._vt_job_length()).buffer;
      const job={type:'board',id,update:M._vt_job_update(),bytes};
      if(graphics){
        job.trace={id,ready,ack:lastAck,frame,coreMs:profile.coreMs,sent:performance.timeOrigin+performance.now()};
        lastAck=null;
      }
      self.postMessage(job,[bytes]);
    }
    tickTiming.lastTickMs=performance.now()-begin;tickTiming.maxTickMs=Math.max(tickTiming.maxTickMs,tickTiming.lastTickMs);tickTotal+=tickTiming.lastTickMs;tickBegin=null;
    // Cumulative counters let the page subtract two matching active-time samples.
    if(profile){
      profile.workMs+=tickTiming.lastTickMs;
      if(tickTiming.lastTickMs>20){profile.late++;profile.excessMs+=tickTiming.lastTickMs-20;}
    }
    if(wire&&performance.now()-lastWireStatsAt>=1000){lastWireStatsAt=performance.now();wire.json({type:'stats',frame,updates,activeMs:clock.elapsed,tickTiming:{...tickTiming},pal:{lagMs:pacer.lagMs,maxLagMs:pacer.maxLagMs},...wire.stats()});}
    if(frame%100===0){const pal=pacer?{lagMs:pacer.lagMs,maxLagMs:pacer.maxLagMs}:undefined;const stats={frame,memory:M.HEAPU8.byteLength,serialBaud:tracker.baud,completed,updates,updateHz:M._vt_update_hz(),activeMs:clock.elapsed,audio:{...audioStats},tickMs:tickTotal/100,pal,network:wire?.stats()};message('heartbeat',stats);tickTotal=0;}
    const scheduled=performance.now();
    if(wakeup){
      const due=wakeup.schedule(begin,scheduled,pacer);
      if(profile)wakeAt=due;
    }else{
      const delay=wire?pacer.delay(scheduled):Math.max(0,20-(scheduled-begin));
      if(profile)wakeAt=scheduled+delay;
      timer=setTimeout(tick,delay);
    }
  }catch(error){fail(error);}
}
self.onmessage=async({data})=>{
  let stage=data.type==='init'?'Loading the Amiga processor':data.type==='boot'?'Starting the original Amiga game':'Running the Amiga';
  try{
    if(data.type==='init'){
      if(typeof WebAssembly.Tag!=='function')throw Error('This player needs a newer browser. Update Chrome, Firefox or Safari, then reload.');
      const [{Tracker},{PulseLatch},{ActiveClock}]=await Promise.all([import('./serial.js?v='+version),import('./input-latch.js?v='+version),import('./active-clock.js?v='+version)]);tracker=new Tracker();latch=new PulseLatch();clock=new ActiveClock();latch.update(input.bits,updates,input.force);
      const mode=data.profileMode;
      graphics=mode==='graphics'||mode==='frames';
      const blocks=mode==='graphics'||mode==='blocks';
      const quick=mode==='speed'||mode==='frames';
      if(quick){
        const {PalWakeup}=await import('./pal-wakeup.js?v='+version);
        wakeup=new PalWakeup(tick);
      }
      const dispatch=quick||blocks||mode==='dispatch'||mode==='dispatch-deep';
      const moves=dispatch||mode==='moves'||mode==='moves-deep';
      const chip=moves||mode==='chip'||mode==='chip-deep';
      const fpu=chip||mode==='fpu',lean=mode==='lean';
      const deep=mode==='core'||mode==='chip-deep'||mode==='moves-deep'||mode==='dispatch-deep';
      const folder=quick?'core-speed/':blocks?'core-blocks/':chip?'core-'+(dispatch?'dispatch':moves?'moves':'chip')+(deep?'-profile/':'/'):
        fpu?'core-fpu/':lean?'core-lean/':deep?'core-profile/':'core/';
      importScripts(folder+'puae.js?v='+version);
      M=await createPuaeModule({locateFile:name=>new URL(folder+name+'?v='+version,self.location.href).href,print:(...parts)=>trace(parts.join(' ')),printErr:(...parts)=>trace(parts.join(' '))});
      if(fpu!==(typeof M._vt_fpu_mask==='function'))throw Error('Unexpected FPU build. Reload this page.');
      if((lean||fpu)&&M._vt_lean_ram?.()!==1)throw Error('The RAM test core did not load. Reload this page.');
      if(quick!==(typeof M._vt_speed_stats==='function'))throw Error('Unexpected throughput build. Reload this page.');
      if(blocks!==(typeof M._vt_block_stats==='function'))throw Error('Unexpected block build. Reload this page.');
      if(dispatch!==(typeof M._vt_dispatch_stats==='function'))
        throw Error('Unexpected CPU dispatch build. Reload this page.');
      if(moves!==(typeof M._vt_move_mask==='function')||(moves&&deep)!==(typeof M._vt_probe_size==='function'))
        throw Error('Unexpected operand test build. Reload this page.');
      if(chip!==(typeof M._vt_chip_lines==='function')||deep!==(typeof M._vt_probe_begin==='function'))
        throw Error('Unexpected chipset or profiler build. Reload this page.');
      if(deep){
        const {CoreProbe}=await import('./core-profile.js?v='+version);
        probe=new CoreProbe(M);
      }
      message('reply',{request:data.request,result:true});
    }else if(data.type==='boot'){
      mkdir('/uae_system/dh0');mkdir('/env');
      M.FS.writeFile('/uae_system/kickstart.rom',new Uint8Array(data.rom));
      for(const[name,bytes]of entries(data.zip)){const path='/uae_system/dh0/'+name;mkdir(path.slice(0,path.lastIndexOf('/')));M.FS.writeFile(path,bytes);}
      for(const [name,expected] of [['NightMare/nm1.29/nm/nm','2815c068432eeddca215165bca51c7229e0452ed3cd0f439183eaef48a98f5b7'],...(data.network?[['Devs/swiftnet.device','aa4204982b8fe5bc04bc90eac941214473c22f404c1e3bb51770a912b11161a5']]:[])]){
        const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',M.FS.readFile('/uae_system/dh0/'+name))),x=>x.toString(16).padStart(2,'0')).join('');
        if(hash!==expected)throw Error('Original guest identity differs: '+name);
        if(data.network)message('guest-identity',{name,sha256:hash,node:data.network.node,runtime:version});
      }
      const response=await fetch('amiga.uae');if(!response.ok)throw Error('Could not download Amiga configuration (HTTP '+response.status+')');
      const config=await response.text();
      M.FS.writeFile('/uae_system/puae_libretro_global.uae',config);
      if(data.network){
        const {WireClient}=await import('./wire-client.js?v='+version);
        const {PalPacer}=await import('./pal-pacer.js?v='+version);pacer=new PalPacer();
        M._sw_enable(1);wire=new WireClient(M,data.network,{error:fail,closed:reason=>{paused=true;cancelTick();message('round-closed',{reason});}});await wire.open();
      }
      if(!M.ccall('wasm_boot','number',['string'],['']))throw Error('Amiga core could not start');
      if(data.profile)profile={workMs:0,coreMs:0,late:0,excessMs:0,timerSlipMs:0,probe:probe?.totals};
      paused=false;clock.resume(performance.now());tick();message('reply',{request:data.request,result:true});
    }else if(data.type==='profile-complete'){
      probe=profile=lastAck=null;graphics=false;
    }else if(data.type==='input'){
      input=data.state;if(latch)latch.update(input.bits,updates,input.force);
    }else if(data.type==='ack'){
      if(!M._vt_ack(data.id,data.ready))throw Error('Stale or invalid board completion');
      if(graphics)lastAck={id:data.id,frame,coreMs:profile.coreMs,sent:data.sent,received:performance.timeOrigin+performance.now()};
      completed=M._vt_submissions();
    }else if(data.type==='round-start'){
      if(!wire)throw Error('Round start requires an admitted pod');wire.schedule(data.at);
    }else if(data.type==='pause'){
      if(wire)throw Error('Shared rounds cannot be paused locally');
      if(data.paused)clock.pause(performance.now());else clock.resume(performance.now());
      paused=data.paused;M._wasm_reset_audio_accum();cancelTick();latch.clear();input.bits=0;buttons();if(!paused)tick();
    }else if(data.type==='inspect'){
      const files={};for(const path of ['startup.log','nm.log']){try{files[path]=M.FS.readFile('/uae_system/dh0/'+path,{encoding:'utf8'});}catch{}}
      message('reply',{request:data.request,result:{files,frame,completed,updates,updateHz:M._vt_update_hz(),activeMs:clock.elapsed,log,memory:M?.HEAPU8.byteLength,network:wire?.stats()}});
    }
  }catch(error){
    if(data.request){failed=true;cancelTick();wire?.close();const {describeError}=await errorsReady;const errorInfo=describeError(error,stage);message('reply',{request:data.request,error:errorInfo.summary,errorInfo,log});}
    else await fail(error);
  }
};
