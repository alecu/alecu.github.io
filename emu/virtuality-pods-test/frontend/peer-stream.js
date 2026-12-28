// Reliable per-peer application streams across RTC and WebSocket relay paths.
// ACK means the unchanged frame entered a bounded local receive queue, not a
// fabricated NIC receive. The NIC's existing ownership gate still delivers it.
export class PeerStreams {
  constructor({node,generation,control,relay,direct,deliver,now=()=>performance.now()}){
    Object.assign(this,{node,generation,control,relay,direct,deliver,now});
    this.peers=new Map();this.incoming=new Map();this.acks=new Map();this.sequence=0;this.lastAck=0;
    this.counters={directTxBytes:0,relayTxBytes:0,directRxBytes:0,relayRxBytes:0,duplicates:0,retransmissions:0};
  }
  peer(node){if(!Number.isInteger(node)||node<1||node>4||node===this.node)throw Error('Invalid peer identity');}
  add(node){
    this.peer(node);if(this.peers.has(node))return;
    this.peers.set(node,{direct:false,mode:'relay',pending:new Map(),start:this.sequence+1,ackRttMs:null});
    this.control({type:'stream',target:node,sequence:this.sequence+1});
  }
  start(source,sequence){
    this.peer(source);if(!Number.isInteger(sequence)||sequence<1||sequence>0xffffffff)throw Error('Invalid peer stream start');
    const s=this.input(source);
    if(s.next!==null)throw Error('Peer stream was already initialized');
    s.next=sequence;this.flush(source,s);
  }
  input(source){
    let s=this.incoming.get(source);if(!s){s={next:null,pending:new Map()};this.incoming.set(source,s);}return s;
  }
  ready(node,value){this.peer(node);const p=this.peers.get(node);if(p)p.direct=Boolean(value);if(!value)this.pump();}
  send(sequence,packet){
    if(sequence!==this.sequence+1)throw Error('Outgoing peer stream sequence differs');
    if([...this.peers.values()].some(p=>p.pending.size>=128))throw Error('A player connection fell behind');
    this.sequence=sequence;
    for(const [node,p] of this.peers){
      const item={packet:Uint8Array.from(packet),at:this.now(),relayed:false};p.pending.set(sequence,item);
      if(p.direct&&this.direct(node,item.packet)){
        p.mode='direct';this.counters.directTxBytes+=packet.length;
      }else this.fallback(node,p,item);
    }
  }
  fallback(node,p,item){
    if(item.relayed)return;
    this.relay(node,item.packet);item.relayed=true;p.mode='relay';this.counters.relayTxBytes+=item.packet.length;
  }
  receive(frame,via){
    this.peer(frame.source);if(frame.generation!==this.generation)throw Error('Stale peer generation');
    const s=this.input(frame.source);
    if(s.next!==null&&frame.sequence<s.next){++this.counters.duplicates;this.acks.set(frame.source,s.next-1);return;}
    if(s.pending.has(frame.sequence)){++this.counters.duplicates;return;}
    if(s.pending.size>=128)throw Error('A player receive stream filled');
    s.pending.set(frame.sequence,{frame,at:this.now()});
    this.counters[via==='direct'?'directRxBytes':'relayRxBytes']+=frame.bytes.length;
    this.flush(frame.source,s);
  }
  flush(source,s){
    if(s.next===null)return;
    for(const seq of s.pending.keys())if(seq<s.next){s.pending.delete(seq);++this.counters.duplicates;}
    while(s.pending.has(s.next)){
      const item=s.pending.get(s.next);this.deliver(item.frame);s.pending.delete(s.next);++s.next;
      this.acks.set(source,s.next-1);
    }
  }
  ack(source,sequence){
    this.peer(source);const p=this.peers.get(source);
    if(!p||!Number.isInteger(sequence)||sequence<0||sequence>this.sequence)throw Error('Invalid peer acknowledgement');
    const item=p.pending.get(sequence);
    if(item){const sample=this.now()-item.at;p.ackRttMs=p.ackRttMs===null?sample:p.ackRttMs*.8+sample*.2;}
    for(const seq of p.pending.keys())if(seq<=sequence)p.pending.delete(seq);
  }
  pump(){
    const now=this.now();
    for(const [node,p] of this.peers)for(const item of p.pending.values()){
      // An ACK uses the signaling connection and can arrive well after the
      // real frame. Its timeout is separate from the 500 ms receive-hole limit.
      if(now-item.at>2000)throw Error('A player connection stopped responding');
      const retryMs=Math.min(300,Math.max(150,(p.ackRttMs??0)*2+50));
      if(!item.relayed&&(!p.direct||now-item.at>=retryMs)){++this.counters.retransmissions;this.fallback(node,p,item);}
    }
    for(const s of this.incoming.values())for(const item of s.pending.values())
      if(now-item.at>500)throw Error('A player stream has a missing packet');
    if(this.acks.size&&now-this.lastAck>=50){
      this.control({type:'acks',acks:[...this.acks]});this.acks.clear();this.lastAck=now;
    }
  }
  stats(){
    return {...this.counters,peers:[...this.peers].map(([node,p])=>({node,mode:p.mode,pending:p.pending.size,ackRttMs:p.ackRttMs}))};
  }
}
