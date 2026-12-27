// Page-owned networking, independent of emulator scheduling and NIC execution.
import {encodeTransmit,decodeTransmit,encodeFallback,decodeReceive} from './wire-protocol.js';
import {PeerStreams} from './peer-stream.js';
import {inspectSwiftFrame} from './graphics/swiftnet.js';
const epoch=()=>performance.timeOrigin+performance.now();
export class NetworkClient {
  constructor(options,{receive,peer=()=>{},signal=()=>{},direct=()=>false,error=()=>{},closed=()=>{}}){
    Object.assign(this,{options,receive,onpeer:peer,onsignal:signal,ondirect:direct,onerror:error,onclosed:closed});
    this.closed=false;this.attached=false;this.sequence=0;this.clock={offset:0,rtt:null};this.samples=[];this.candidates=new Map();
    this.streams=new PeerStreams({node:options.node,generation:options.generation,
      control:v=>this.json(v),relay:(node,packet)=>this.binary(encodeFallback(node,packet)),
      direct:(node,packet)=>this.ondirect(node,packet),deliver:frame=>this.receive(frame)});
  }
  async open(){
    const o=this.options;this.socket=new WebSocket(o.url);this.socket.binaryType='arraybuffer';
    await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('The player connection did not become ready')),15000);
      const failed=e=>{clearTimeout(timeout);reject(e);this.fail(e);};
      this.socket.onopen=()=>this.json({type:'attach',id:o.id,token:o.token,generation:o.generation,protocol:2});
      this.socket.onerror=()=>failed(Error('The player connection failed'));
      this.socket.onclose=e=>{
        clearTimeout(timeout);clearInterval(this.timer);
        if(this.closed)return;this.closed=true;
        if(!this.attached)reject(Error('The player connection closed before joining'));
        if(this.expectedClose||(e.code===1000&&e.reason==='Round generation ended'))this.onclosed(this.closeReason||null);
        else this.onerror(Error('The connection was lost. Please rejoin the next round.'));
      };
      this.socket.onmessage=({data})=>{
        if(this.closed)return;
        try{
          if(typeof data!=='string'){const f=decodeReceive(data);this.validate(f.source,f.bytes);this.streams.receive(f,'relay');return;}
          const v=JSON.parse(data);
          if(v.type==='attached'){
            if(v.node!==o.node||v.generation!==o.generation||v.protocol!==2)throw Error('Player connection version or identity differs');
            this.attached=true;this.clock.offset=v.now-epoch();for(const n of v.peers)this.addPeer(n);clearTimeout(timeout);resolve();
          }else if(v.type==='peer')this.addPeer(v.node);
          else if(v.type==='stream')this.streams.start(v.source,v.sequence);
          else if(v.type==='ack')this.streams.ack(v.source,v.sequence);
          else if(v.type==='signal')this.onsignal(v);
          else if(v.type==='clock'){
            const now=epoch(),rtt=now-v.sent;
            if(rtt>=0&&rtt<15000){this.samples.push({offset:v.now-(v.sent+now)/2,rtt});if(this.samples.length>16)this.samples.shift();this.clock=this.samples.reduce((a,b)=>a.rtt<b.rtt?a:b);}
          }else if(v.type==='round-closed'||v.type==='shutdown'){this.expectedClose=true;this.closeReason=v.reason||null;}
          else if(v.type==='error')throw Error(v.error);
        }catch(e){failed(e);}
      };
    });
    this.json({type:'clock',sent:epoch()});let lastClock=performance.now();
    this.timer=setInterval(()=>{
      try{this.streams.pump();if(performance.now()-lastClock>=2000){lastClock=performance.now();this.json({type:'clock',sent:epoch()});}}
      catch(e){this.fail(e);}
    },20);
  }
  addPeer(node){this.streams.add(node);this.onpeer(node);}
  validate(source,bytes){
    for(const r of inspectSwiftFrame(bytes).records)if(r.type===4&&
      (r.payload.length!==2||((r.payload[0]<<8)|r.payload[1])!==source))throw Error('Original packet source differs from the connected player');
  }
  directReceive(source,packet){
    try{const frame=decodeTransmit(packet);this.validate(source,frame.bytes);this.streams.receive({...frame,source,relayEpoch:epoch()},'direct');}
    catch(e){this.fail(e);}
  }
  json(value){if(this.socket?.readyState===WebSocket.OPEN)this.socket.send(JSON.stringify(value));}
  binary(packet){
    if(this.socket?.readyState!==WebSocket.OPEN||this.socket.bufferedAmount+packet.length>65536)throw Error('The connection send queue filled');
    this.socket.send(packet);
  }
  send(bytes){
    if(this.closed)return false;
    try{this.validate(this.options.node,bytes);this.streams.send(this.sequence+1,encodeTransmit(this.options.generation,this.sequence+1,epoch(),bytes));++this.sequence;return true;}
    catch(e){this.fail(e);return false;}
  }
  stats(){return {...this.streams.stats(),candidates:[...this.candidates.values()]};}
  fail(error){if(this.closed)return;this.json({type:'transport-error',message:error.message});this.close();this.onerror(error);}
  close(){this.closed=true;clearInterval(this.timer);this.socket?.close();}
}
