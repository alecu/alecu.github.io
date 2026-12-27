// RTC runs in the page because RTCPeerConnection is unavailable in Web Workers.
// Page-owned reliability remains responsive while an emulator is doing work.
import {NetworkClient} from './network-client.js';
export class RtcMesh {
  constructor(options,{enabled=true,onstatus=()=>{}}={}){
    this.node=options.node;this.enabled=enabled&&typeof RTCPeerConnection==='function';this.onstatus=onstatus;
    this.peers=new Map();this.closed=false;this.inbound=0;
    const channel=new MessageChannel();this.port=channel.port1;this.workerPort=channel.port2;
    this.network=new NetworkClient(options,{
      peer:node=>this.message({type:'peer',node}),signal:data=>this.message(data),
      direct:(target,packet)=>this.send(target,packet),receive:frame=>{
        if(this.inbound>=128)throw Error('The player receive mailbox filled');
        ++this.inbound;this.post({type:'rx',bytes:frame.bytes,receivedEpoch:performance.timeOrigin+performance.now()});
      },error:error=>this.post({type:'error',message:error.message}),closed:reason=>this.post({type:'closed',reason})
    });
    this.port.onmessage=({data})=>{if(this.closed)return;try{this.message(data);}catch(e){this.network.fail(e);}};
    this.timer=setInterval(()=>{
      for(const peer of this.peers.values())void this.sample(peer);
      const transport=this.network.stats();this.onstatus(transport);
      this.post({type:'clock',clock:this.network.clock,transport});
    },1000);
  }
  post(data){if(!this.closed)this.port.postMessage(data);}
  message(data){
    if(data.type==='open'){
      void this.network.open().then(()=>this.post({type:'opened',clock:this.network.clock})).catch(e=>this.network.fail(e));
    }else if(data.type==='tx'){
      if(this.network.send(new Uint8Array(data.bytes)))this.post({type:'tx-accepted'});
    }else if(data.type==='rx-accepted'){
      if(this.inbound<=0)throw Error('Unexpected receive mailbox acknowledgement');--this.inbound;
    }else if(data.type==='control')this.network.json(data.value);
    else if(data.type==='close')this.close();
    else if(data.type==='peer'){
      if(this.peers.has(data.node))return;
      this.peers.set(data.node,{node:data.node,pc:null,channel:null,chain:Promise.resolve(),stats:null});
      if(this.enabled)this.connect(this.peers.get(data.node));
    }else if(data.type==='signal'){
      const p=this.peers.get(data.source);if(!p||!this.enabled)return;
      p.chain=p.chain.then(async()=>{
        if(!p.pc)this.connect(p);
        const pc=p.pc;await pc.setRemoteDescription(data.description);
        if(data.description.type==='offer'){
          await pc.setLocalDescription(await pc.createAnswer());await this.gather(pc);
          if(!this.closed&&p.pc===pc)this.network.json({type:'signal',target:p.node,description:{type:pc.localDescription.type,sdp:pc.localDescription.sdp}});
        }
      }).catch(()=>this.down(p));
    }
  }
  send(target,packet){
    const p=this.peers.get(target),c=p?.channel;
    if(c?.readyState!=='open'||c.bufferedAmount+packet.byteLength>65536){if(p)this.down(p);return false;}
    try{c.send(packet);return true;}catch{this.down(p);return false;}
  }
  connect(p){
    if(!this.enabled||this.closed||p.pc)return;
    const pc=p.pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
    pc.onconnectionstatechange=()=>{if(['failed','closed','disconnected'].includes(pc.connectionState))this.down(p);};
    pc.ondatachannel=e=>this.channel(p,e.channel);
    if(this.node<p.node){
      this.channel(p,pc.createDataChannel('swiftnet',{ordered:true}));
      p.chain=p.chain.then(async()=>{
        await pc.setLocalDescription(await pc.createOffer());await this.gather(pc);
        if(!this.closed&&p.pc===pc)this.network.json({type:'signal',target:p.node,description:{type:pc.localDescription.type,sdp:pc.localDescription.sdp}});
      }).catch(()=>this.down(p));
    }
  }
  gather(pc){
    if(pc.iceGatheringState==='complete')return Promise.resolve();
    return new Promise(resolve=>{
      const done=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',changed);resolve();};
      const changed=()=>{if(pc.iceGatheringState==='complete')done();};
      const timer=setTimeout(done,2500);pc.addEventListener('icegatheringstatechange',changed);
    });
  }
  channel(p,c){
    if(p.channel||c.label!=='swiftnet'||!c.ordered||c.maxRetransmits!==null||c.maxPacketLifeTime!==null){c.close();return;}
    p.channel=c;c.binaryType='arraybuffer';
    c.onopen=()=>this.network.streams.ready(p.node,true);
    c.onclose=()=>this.down(p);c.onerror=()=>this.down(p);
    c.onmessage=({data})=>{
      if(!(data instanceof ArrayBuffer)||data.byteLength<30||data.byteLength>1530){this.down(p);return;}
      this.network.directReceive(p.node,data);
    };
    if(c.readyState==='open')this.network.streams.ready(p.node,true);
  }
  down(p){
    if(!this.closed&&!this.network.closed)try{this.network.streams.ready(p.node,false);}catch(e){this.network.fail(e);}
    const c=p.channel,pc=p.pc;p.channel=null;p.pc=null;
    this.network.candidates.delete(p.node);
    if(c){c.onclose=null;c.onerror=null;c.close();}
    if(pc){pc.onconnectionstatechange=null;pc.close();}
  }
  disable(){this.enabled=false;for(const p of this.peers.values())this.down(p);}
  setEnabled(value){
    if(!value){this.disable();return;}
    if(typeof RTCPeerConnection!=='function')return;
    this.enabled=true;for(const p of this.peers.values())this.connect(p);
  }
  async sample(p){
    const pc=p.pc;if(!pc||pc.connectionState!=='connected')return;
    try{
      const stats=await pc.getStats();let pair;
      stats.forEach(s=>{if(s.type==='transport'&&s.selectedCandidatePairId)pair=stats.get(s.selectedCandidatePairId);});
      if(!pair||p.pc!==pc||this.closed)return;const local=stats.get(pair.localCandidateId),remote=stats.get(pair.remoteCandidateId);
      // No IP addresses, SDP, ICE passwords or other connection secrets in logs.
      p.stats={node:p.node,localType:local?.candidateType,remoteType:remote?.candidateType,rttMs:(pair.currentRoundTripTime??0)*1000};
      this.network.candidates.set(p.node,p.stats);
    }catch{}
  }
  close(){if(this.closed)return;this.closed=true;this.network.close();this.disable();clearInterval(this.timer);this.port.close();this.workerPort.close();}
}
