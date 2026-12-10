import {encodeTransmit,decodeReceive} from './wire-protocol.js';
const epoch=()=>performance.timeOrigin+performance.now();
export class WireClient {
  constructor(M,options,{event=()=>{},error=()=>{},closed=()=>{}}={}){
    this.M=M;this.options=options;this.event=event;this.onerror=error;this.onclosed=closed;
    this.queue=[];this.sequence=0;this.lastSequence=new Map();this.clockSamples=[];this.clock={offset:0,rtt:null};
    this.closed=false;this.attached=false;this.online=false;this.pumping=false;this.expectedClose=false;this.roundAt=null;
    this.counters={txBytes:0,rxBytes:0,preOnlineDrops:0,maxQueue:0,maxQueueAgeMs:0};
  }
  async open(){
    if(this.M._sw_stats(11)!==1)throw Error('The browser NIC build does not match this player. Reload the preview.');
    const o=this.options,url=new URL(o.url,self.location.href);
    if(!['ws:','wss:'].includes(url.protocol))throw Error('Secure room connection required');
    this.socket=new WebSocket(url);this.socket.binaryType='arraybuffer';
    await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('The pod connection did not become ready')),15000);
      const rejectOpen=e=>{clearTimeout(timeout);reject(e);};
      this.socket.onopen=()=>this.json({type:'attach',id:o.id,token:o.token,generation:o.generation});
      this.socket.onerror=()=>rejectOpen(Error('The pod network connection failed'));
      this.socket.onclose=e=>{
        clearInterval(this.clockTimer);
        if(!this.attached)rejectOpen(Error('The pod connection closed before admission'));
        if(this.closed)return;
        this.closed=true;this.M._sw_link(0);
        if(this.expectedClose||(e.code===1000&&e.reason==='Round generation ended'))this.onclosed(this.closeReason||null);
        else this.onerror(Error('The pod connection closed. The round has ended.'));
      };
      this.socket.onmessage=({data})=>{
        try{
          if(this.closed)return;
          if(typeof data==='string'){
            const value=JSON.parse(data);
            if(value.type==='attached'){
              if(value.node!==o.node||value.generation!==o.generation)throw Error('Pod admission identity differs');
              this.attached=true;this.clock.offset=value.now-epoch();clearTimeout(timeout);resolve();
            }else if(value.type==='clock'){
              const now=epoch(),rtt=now-value.sent;
              if(rtt>=0&&rtt<15000){this.clockSamples.push({offset:value.now-(value.sent+now)/2,rtt});if(this.clockSamples.length>16)this.clockSamples.shift();this.clock=this.clockSamples.reduce((a,b)=>a.rtt<b.rtt?a:b);}
            }else if(value.type==='round-closed'||value.type==='shutdown'){
              this.expectedClose=true;this.closeReason=value.reason||null;
            }else if(value.type==='error')throw Error(value.error);
            return;
          }
          const frame=decodeReceive(data);
          if(frame.generation!==o.generation||frame.source===o.node||frame.sequence<=(this.lastSequence.get(frame.source)||0))throw Error('Stale or misrouted original game frame');
          this.lastSequence.set(frame.source,frame.sequence);
          if(this.queue.length>=128)throw Error('The pod receive queue filled');
          this.queue.push({...frame,receivedAt:performance.now()});this.counters.maxQueue=Math.max(this.counters.maxQueue,this.queue.length);
          this.pump();
        }catch(e){rejectOpen(e);this.fail(e);}
      };
    });
    this.M.swiftNetSend=bytes=>this.send(bytes);this.M.swiftNetPoll=()=>this.pump();this.M._sw_link(1);
    this.json({type:'clock',sent:epoch()});this.clockTimer=setInterval(()=>this.json({type:'clock',sent:epoch()}),2000);
  }
  json(value){if(this.socket?.readyState===WebSocket.OPEN)this.socket.send(JSON.stringify(value));}
  send(bytes){
    if(this.closed||this.socket?.readyState!==WebSocket.OPEN)return false;
    const packet=encodeTransmit(this.options.generation,this.sequence+1,epoch(),bytes);
    if(this.socket.bufferedAmount+packet.length>65536){this.fail(Error('The network send queue filled'));return false;}
    try{this.socket.send(packet);++this.sequence;this.online=true;this.counters.txBytes+=bytes.length;return true;}
    catch(e){this.fail(e);return false;}
  }
  pump(){
    if(this.closed||this.pumping||!this.queue.length)return;
    const M=this.M,item=this.queue[0],age=performance.now()-item.receivedAt;
    this.counters.maxQueueAgeMs=Math.max(this.counters.maxQueueAgeMs,age);
    if(age>500){this.fail(Error('The network receive queue fell more than half a second behind'));return;}
    if(M._sw_stats(10)&1)return;
    const available=M._sw_rx_available(item.bytes.length);
    if(available!==1&&!this.online){this.queue.shift();++this.counters.preOnlineDrops;return;}
    if(available===-1){this.fail(Error('The NIC rejected its receive configuration'));return;}
    if(available!==1)return;
    this.pumping=true;
    try{
      this.queue.shift();const p=M._malloc(item.bytes.length);
      M.HEAPU8.set(item.bytes,p);const ok=M._sw_rx(p,item.bytes.length);M._free(p);
      if(!ok)throw Error('The NIC rejected an original peer frame');this.counters.rxBytes+=item.bytes.length;
    }catch(e){this.fail(e);}finally{this.pumping=false;}
  }
  schedule(at){if(!Number.isFinite(at))throw Error('Invalid round start');this.roundAt=at;}
  buttons(){
    if(this.roundAt===null)return 0;
    const elapsed=epoch()+this.clock.offset-this.roundAt;
    return (elapsed>=0&&elapsed<250?8:0)|(elapsed>=800&&elapsed<1250?4:0);
  }
  stats(){return {...this.counters,queue:this.queue.length,clock:{...this.clock},tx:this.M._sw_stats(0),rx:this.M._sw_stats(1),overruns:this.M._sw_stats(2)};}
  fail(error){if(this.closed)return;this.failure=error;this.close();this.onerror(error);}
  close(){this.closed=true;clearInterval(this.clockTimer);this.queue=[];this.M._sw_link(0);this.socket?.close();}
}
