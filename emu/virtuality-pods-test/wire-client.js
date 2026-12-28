// Worker-side NIC bridge. Connections and retries run in the page, independently
// of synchronous Amiga execution. No original guest bytes are changed.
const epoch=()=>performance.timeOrigin+performance.now();
export class WireClient {
  constructor(M,options,{error=()=>{},closed=()=>{}}={}){
    this.M=M;this.options=options;this.onerror=error;this.onclosed=closed;this.port=options.rtcPort;
    this.queue=[];this.txPending=0;this.closed=false;this.online=false;this.pumping=false;this.roundAt=null;
    this.clock={offset:0,rtt:null};this.transport=null;
    this.counters={txBytes:0,rxBytes:0,preOnlineDrops:0,maxQueue:0,maxQueueAgeMs:0,lastBridgeDelayMs:0,maxBridgeDelayMs:0};
  }
  async open(){
    if(this.M._sw_stats(11)!==1||!this.port)throw Error('The network build does not match this player. Reload the preview.');
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('The player connection did not become ready')),15000);
      this.port.onmessage=({data})=>{
        if(this.closed)return;
        try{
          if(data.type==='opened'){this.clock=data.clock;clearTimeout(timer);resolve();}
          else if(data.type==='rx'){
            if(this.queue.length>=128)throw Error('The player receive queue filled');
            const bridgeDelay=Math.max(0,epoch()-data.receivedEpoch);
            this.counters.lastBridgeDelayMs=bridgeDelay;this.counters.maxBridgeDelayMs=Math.max(this.counters.maxBridgeDelayMs,bridgeDelay);
            this.queue.push({bytes:new Uint8Array(data.bytes),receivedAt:performance.now()-bridgeDelay});
            this.counters.maxQueue=Math.max(this.counters.maxQueue,this.queue.length);
            this.port.postMessage({type:'rx-accepted'});this.pump();
          }else if(data.type==='tx-accepted'){if(this.txPending<=0)throw Error('Unexpected network mailbox acknowledgement');--this.txPending;}
          else if(data.type==='clock'){this.clock=data.clock;this.transport=data.transport;}
          else if(data.type==='closed'){clearTimeout(timer);reject(Error(data.reason||'Round ended'));this.closed=true;this.M._sw_link(0);this.onclosed(data.reason);}
          else if(data.type==='error')throw Error(data.message);
        }catch(e){clearTimeout(timer);reject(e);this.fail(e);}
      };
      this.port.postMessage({type:'open'});
    });
    this.M.swiftNetSend=bytes=>this.send(bytes);this.M.swiftNetPoll=()=>this.pump();this.M._sw_link(1);
  }
  json(value){if(!this.closed)this.port.postMessage({type:'control',value});}
  send(bytes){
    if(this.closed)return false;
    if(this.txPending>=128){this.fail(Error('The network mailbox filled'));return false;}
    // Own a real frame in the bounded outbound mailbox before TX completion.
    const copy=Uint8Array.from(bytes);++this.txPending;
    this.port.postMessage({type:'tx',bytes:copy},[copy.buffer]);
    this.online=true;this.counters.txBytes+=bytes.length;return true;
  }
  pump(){
    if(this.closed||this.pumping||!this.queue.length)return;
    const M=this.M,item=this.queue[0];
    // A slow first wasm_boot can hold MessagePort events before the guest has
    // configured its NIC. Such traffic was never receivable by this device;
    // apply the existing pre-online exclusion before the live queue deadline.
    let available;
    if(!this.online){
      available=M._sw_rx_available(item.bytes.length);
      if(available!==1){this.queue.shift();++this.counters.preOnlineDrops;return;}
    }
    const age=performance.now()-item.receivedAt;
    this.counters.maxQueueAgeMs=Math.max(this.counters.maxQueueAgeMs,age);
    if(age>500){this.fail(Error('The network receive queue fell more than half a second behind'));return;}
    // Keep the live hot-poll fast path while the guest owns the previous RX.
    // The deadline still runs on every poll, including while that bit is set.
    if(M._sw_stats(10)&1)return;
    available??=M._sw_rx_available(item.bytes.length);
    if(available===-1){this.fail(Error('The NIC rejected its receive configuration'));return;}
    if(available!==1)return;
    this.pumping=true;
    try{
      this.queue.shift();const p=M._malloc(item.bytes.length);M.HEAPU8.set(item.bytes,p);
      const ok=M._sw_rx(p,item.bytes.length);M._free(p);
      if(!ok)throw Error('The NIC rejected an original peer frame');this.counters.rxBytes+=item.bytes.length;
    }catch(e){this.fail(e);}finally{this.pumping=false;}
  }
  schedule(at){if(!Number.isFinite(at))throw Error('Invalid round start');this.roundAt=at;}
  buttons(){
    if(this.roundAt===null)return 0;
    const elapsed=epoch()+this.clock.offset-this.roundAt;
    return (elapsed>=0&&elapsed<250?8:0)|(elapsed>=800&&elapsed<1250?4:0);
  }
  stats(){return {...this.counters,transport:this.transport,queue:this.queue.length,clock:{...this.clock},tx:this.M._sw_stats(0),rx:this.M._sw_stats(1),overruns:this.M._sw_stats(2)};}
  fail(error){if(this.closed)return;this.failureStats=this.stats();this.json({type:'transport-error',message:error.message,diagnostics:this.failureStats});this.close();this.onerror(error);}
  close(){if(this.closed)return;this.closed=true;this.queue=[];this.M._sw_link(0);this.port?.postMessage({type:'close'});this.port?.close();}
}
