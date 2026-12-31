// A worker timer started from another timer can acquire a 4 ms minimum.
// Post one task per PAL call. That task either runs an overdue call or
// arms a fresh timer for the remaining delay. Input and acknowledgements
// can still be processed between every two calls.
export class PalWakeup {
  constructor(tick,env=globalThis){
    this.env=env;
    this.serial=0;
    this.deadline=null;
    this.channel=new env.MessageChannel();
    this.channel.port1.onmessage=({data})=>{
      if(data!==this.serial)return;
      const remaining=this.due-env.performance.now();
      if(remaining<=0)tick();
      else this.timer=env.setTimeout(()=>{
        if(data===this.serial)tick();
      },remaining);
    };
  }
  schedule(begin,end,pacer){
    if(pacer){
      // Keep the shared round's absolute deadlines and late-call recovery.
      this.due=end+pacer.delay(end);
    }else{
      // Solo can repay one frame of jitter. Never replay a long stall.
      this.deadline=Math.max((this.deadline??begin)+20,end-20);
      this.due=Math.max(end,this.deadline);
    }
    this.channel.port2.postMessage(++this.serial);
    return this.due;
  }
  cancel(){
    ++this.serial;
    this.deadline=null;
    this.env.clearTimeout(this.timer);
  }
}
