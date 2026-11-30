// Monotonic playing time; paused/background time cannot become catch-up work.
export class ActiveClock {
  constructor(){this.elapsed=0;this.last=null;}
  sample(now){if(this.last!==null){this.elapsed+=Math.max(0,now-this.last);this.last=Math.max(this.last,now);}return this.elapsed;}
  pause(now){if(this.last!==null)this.sample(now);this.last=null;}
  resume(now){this.last=now;}
}
