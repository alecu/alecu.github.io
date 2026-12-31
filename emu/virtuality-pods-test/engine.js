import {workerError,stageError} from './errors.js?v=20261231-frames6';
import {SpeedMeter} from './speed-meter.js?v=20261231-frames6';
import {unpackCommands} from './frame-transfer.js?v=20261231-frames6';
import {Renderer} from './renderer.js?v=20261231-frames6';
import {NativeRound} from './native-round.js';
import {RtcMesh} from './rtc-mesh.js';
class Peer{
  constructor(url,onEvent){this.worker=new Worker(url+'?v=20261231-frames6');this.pending=new Map();this.sequence=0;this.worker.onmessage=({data})=>{if(data.type==='reply'){const p=this.pending.get(data.request);if(p){this.pending.delete(data.request);clearTimeout(p.timer);if(data.error)p.reject(workerError(data));else p.resolve(data.result);}}else onEvent(data);};this.worker.onerror=e=>{e.preventDefault();const error=Error(e.message||'An emulator worker could not load.');if(this.pending.size){for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(error);}this.pending.clear();}else onEvent({type:'error',error:error.message});};}
  request(type,data={},transfer=[]){const request=++this.sequence;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(request);reject(Error('The emulator took too long to respond. Check the connection and restart.'));},180000);this.pending.set(request,{resolve,reject,timer});this.worker.postMessage({type,request,...data},transfer);});}
  send(type,data={}){this.worker.postMessage({type,...data});}
  close(){this.worker.terminate();for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(Error('Emulator stopped'));}this.pending.clear();}
}
export class Engine{
  constructor(canvas,{status,frame,error,audio,profile=null,networkEvent=()=>{},speed=()=>{}}){this.profile=profile;this.canvas=canvas;this.onspeed=speed;this.speedMeter=new SpeedMeter();this.speed=null;this.audio=audio;this.status=status;this.onframe=frame;this.onerror=error;this.networkEvent=networkEvent;this.frames=0;this.running=false;this.lastScene=null;this.lastNative=null;this.capture=new URLSearchParams(location.search).has('debug');this.jobs=[];this.jobBytes=0;}
  setStage(text){this.stage=text;this.status(text);}
  async start(hdf,romBytes,network=null){
    this.running=true;this.network=network;this.round=network?new NativeRound():null;this.lastTelemetry=0;
    try{
      this.setStage('Checking your Kickstart ROM…');
      if(romBytes.byteLength!==524288)throw Error('Choose the 512 KiB A3000 Kickstart 2.04 ROM.');
      const romHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',romBytes)),x=>x.toString(16).padStart(2,'0')).join('');
      if(romHash!=='563f948af19c09daed1f06b8760221ff4b2789c1690cdcfbce2c941157af23d1')throw Error('This build needs the supported A3000 Kickstart 2.04 ROM.');
      this.setStage('Loading the graphics processor…');
      this.hle=new Peer('hle-worker.js',data=>this.event(data));
      this.stream=this.profile?.mode==='frames';
      const graphics=await this.hle.request('init',{stream:this.stream});this.canvas.dataset.graphicsBackend=graphics.backend;
      if(!this.running)throw Error('Pod stopped while starting');
      this.setStage('Extracting your game disk on this device…');
      const zip=await this.hle.request('media',{hdf,network:network?{node:network.node,gameSeconds:network.gameSeconds}:null},[hdf]);
      if(!this.running)throw Error('Pod stopped while reading media');
      // Finish file reading/extraction before allocating the 128 MiB Amiga heap.
      this.setStage('Loading the Amiga processor…');
      this.cpu=new Peer('cpu-worker.js',data=>this.event(data));await this.cpu.request('init',{profileMode:this.profile?.mode});
      if(!this.running)throw Error('Pod stopped while loading the processor');
      this.setStage('Preparing the game display…');this.renderer=new Renderer(this.canvas);
      this.setStage('Starting the original Amiga game…');
      this.bootWatch=setTimeout(()=>{if(this.running&&!this.frames){this.onerror(Error('The Amiga did not reach the game screen. Restart to try again.'));this.stop();}},180000);
      let bootNetwork=network;const transfer=[zip,romBytes];
      if(network){
        this.rtc=new RtcMesh(network,{enabled:document.getElementById('directConnections')?.checked!==false,onstatus:transport=>{
          this.canvas.dataset.transport=JSON.stringify(transport);
          const label=document.getElementById('connectionStatus');if(!label)return;
          const direct=transport.peers.filter(p=>p.mode==='direct').length,total=transport.peers.length;
          label.textContent=!total?'Connecting players…':direct===total?'Direct connections':direct?'Direct + relay connections':'Relay connection';
        }});
        bootNetwork={...network,rtcPort:this.rtc.workerPort};transfer.push(this.rtc.workerPort);
      }
      await this.cpu.request('boot',{zip,rom:romBytes,network:bootNetwork,profile:!!this.profile},transfer);
    }catch(error){throw stageError(error,this.stage);}
  }
  async event(data){
    if(!this.running)return;
    try{
      if(data.type==='audio'){this.audio?.push(data.left,data.right);}
      else if(data.type==='board'){
        const begin=performance.now();
        if(this.capture&&this.jobs.length<64&&this.jobBytes+data.bytes.byteLength<=32*1024*1024){this.jobs.push(data.bytes.slice(0));this.jobBytes+=data.bytes.byteLength;}
        const job={bytes:data.bytes};
        if(this.profile?.mode==='graphics'||this.profile?.mode==='frames')job.trace=data.trace;
        const result=await this.hle.request('board',job,[data.bytes]);
        if(this.stream&&result.operation===2)unpackCommands(result.native);
        const decoded=performance.now();
        if(result.operation===2){
          const counts=await this.renderer.draw(result.native,!!this.profile);
          this.profile?.draw(decoded-begin,performance.now()-decoded,this.renderer.finishMs,
            result.trace,performance.timeOrigin+begin,performance.timeOrigin+decoded);
          this.canvas.dataset.scene=JSON.stringify({ordinal:result.ordinal,update:data.update,view:result.scene.view,packet:result.packet_sha256,objects:result.native.object_count,commands:result.native.command_count});
          this.canvas.dataset.diagnostics=JSON.stringify({cpu:this.heartbeat,hleMs:decoded-begin,drawMs:performance.now()-decoded,frames:this.frames+1});
          clearTimeout(this.bootWatch);this.frames++;this.lastScene=result.scene;this.lastNative=result.native;this.onframe({ordinal:result.ordinal,counts});
          if(this.round){
            if(this.frames===10)this.networkEvent({type:'loaded'});
            const report=this.round.observeScene(result.scene);if(report)this.networkEvent({type:'native',native:report});
            if(this.capture&&performance.now()-this.lastTelemetry>=200){
              this.lastTelemetry=performance.now();this.networkEvent({type:'telemetry',telemetry:{kind:'draw',epoch:performance.timeOrigin+performance.now(),clock:this.heartbeat?.network?.clock,update:data.update,packet:result.packet_sha256,
                controls:result.scene.control_words,view:result.scene.view,objects:result.scene.objects.map(o=>({model_tag:o.model_tag,translation:o.translation,matrix_source_order:o.matrix_source_order})),counts}});
            }
          }
        }
        const ack={id:data.id,ready:result.ready};
        if(this.profile?.mode==='graphics'||this.profile?.mode==='frames')ack.sent=performance.timeOrigin+performance.now();
        this.cpu.send('ack',ack);
      }else if(data.type==='error'){this.errorDetails=data;throw workerError(data);}
      else if(data.type==='speed'){this.speed=this.speedMeter.add(data);this.onspeed(this.speed);if(this.profile?.speed(data,this.audio?.stats.underruns)){
          this.profile=null;this.cpu.send('profile-complete');
        }}
      else if(data.type==='heartbeat'){this.heartbeat=data;this.canvas.dataset.heartbeat=JSON.stringify(data);}
      else if(data.type==='guest-identity'&&this.round)this.networkEvent({type:'telemetry',telemetry:{kind:'guest-identity',...data}});
      else if(data.type==='guest-log'&&this.round){const report=this.round.observeLog(data.text);this.networkEvent({type:'telemetry',telemetry:{kind:'guest-log',epoch:data.epoch,text:data.text}});if(report)this.networkEvent({type:'native',native:report});}
      else if(data.type==='round-closed'){this.networkEvent(data);this.stop();}
    }catch(error){if(!this.running)return;this.onerror(stageError(error,data.type==='board'?'Drawing a graphics frame':'Running the Amiga'));this.stop();}
  }
  input(state){if(this.running){
    if(this.network&&this.capture&&(state.bits!==this.lastInputBits||(!state.force&&performance.now()-(this.lastInputTelemetry??-Infinity)>=500))){
      this.lastInputTelemetry=performance.now();this.networkEvent({type:'telemetry',telemetry:{kind:'input',epoch:performance.timeOrigin+performance.now(),clock:this.heartbeat?.network?.clock,bits:state.bits,poses:state.poses}});
    }
    this.lastInputBits=state.bits;this.cpu?.send('input',{state});
  }}
  roundStart(at){this.cpu?.send('round-start',{at});}
  pause(paused){if(this.network)return;this.paused=paused;this.profile?.resetWindow();this.audio?.pause(paused);this.cpu?.send('pause',{paused});}
  async diagnostics(){
    const encode=buffer=>{const bytes=new Uint8Array(buffer),parts=[];for(let i=0;i<bytes.length;i+=32768)parts.push(String.fromCharCode(...bytes.subarray(i,i+32768)));return btoa(parts.join(''));};
    return {scope:'Private original-game diagnostic; no ROM or disk image',frames:this.frames,cpu:await this.inspect(),
      timing:JSON.parse(this.canvas.dataset.diagnostics??'null'),speed:this.speed,rig:JSON.parse(this.canvas.dataset.rig??'null'),
      scene:this.lastScene,native:this.lastNative,jobs:this.jobs.map(encode),prefixOnly:true};
  }
  inspect(){return this.cpu?.request('inspect');}
  stop(){this.audio?.close();clearTimeout(this.bootWatch);this.running=false;this.rtc?.close();this.cpu?.close();this.hle?.close();this.renderer?.dispose();const label=document.getElementById('connectionStatus');if(label)label.textContent='';}
}
