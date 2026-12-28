// Schedule real core PAL calls against absolute host time. Relative worker
// timeouts accumulate browser timer overhead and slow native CIA/audio time.
// This does not write guest timers or substitute world/game state.
export class PalPacer {
  constructor(){this.next=null;this.lagMs=0;this.maxLagMs=0;this.lastNow=-Infinity;}
  delay(now){
    if(!Number.isFinite(now)||now<this.lastNow)throw Error('Invalid PAL scheduling clock');this.lastNow=now;
    this.next??=now;
    this.lagMs=Math.max(0,now-this.next);this.maxLagMs=Math.max(this.maxLagMs,this.lagMs);
    // Every late PAL call still executes and yields through a worker timeout.
    // Do not discard time or rewrite a timer after a transient host pause.
    // The original frame-age/progress/round bounds remain the failure gates.
    this.next+=20;
    return Math.max(0,this.next-now);
  }
}
