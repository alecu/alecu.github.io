// The array order is shared with web/native/core_profile.h. The worker sends
// cumulative totals so a foreground window can exclude boot and the flight.
const phases=['Other core work','68030 loop incl. FPU + memory','Pacing loop',
  'Scanline events','Audio events','Other chip events','Supervisor loop','Board snapshot'];
const counts=['Instructions','Memory read hooks','Memory write hooks','FPU calls','Wait iterations',
  'FMUL','FADD + FSUB','FMOVE + stores'];
const size=phases.length+counts.length;

export class CoreProbe {
  constructor(module,random=Math.random){
    if(!module._vt_probe_begin||!module._vt_probe_end)throw Error('This build lacks the core profiling module.');
    this.module=module;this.random=random;
    this.totals={samples:0,sampledMs:0,bins:Array(size).fill(0)};
    this.index=0;
  }
  begin(){
    // Jitter the position within each group to avoid locking onto every
    // other PAL frame or a fixed part of the original frame-skip cycle.
    if(this.index===0)this.pick=Math.floor(this.random()*4);
    this.active=this.index===this.pick;
    this.index=(this.index+1)%4;
    if(this.active)this.module._vt_probe_begin();
  }
  end(ms){
    if(!this.active)return;
    const ptr=this.module._vt_probe_end();
    const bins=new Float64Array(this.module.HEAPU8.buffer,ptr,size);
    this.totals.samples++;this.totals.sampledMs+=ms;
    for(let i=0;i<size;i++)this.totals.bins[i]+=bins[i];
  }
}

export function coreLines(start,end,calls,coreMs){
  if(!start||!end)return [];
  const n=end.samples-start.samples,elapsed=end.sampledMs-start.sampledMs;
  const delta=end.bins.map((v,i)=>v-start.bins[i]);
  const ms=delta.slice(0,phases.length),total=ms.reduce((a,b)=>a+b,0);
  if(n<1||n>=calls||!(total>0))return ['Core sampling incomplete'];
  const fixed=x=>x.toFixed(2);
  return [
    'Core probe · '+n+' of '+calls+' calls',
    'Sampled '+fixed(elapsed/n)+' ms · others '+fixed((coreMs-elapsed)/(calls-n))+' ms',
    'Mean ms per sampled call',
    ...ms.map((time,i)=>phases[i]+' '+fixed(time/n)+' ('+Math.round(100*time/total)+'%)'),
    'Counts per sampled call',
    ...counts.map((label,i)=>label+' '+Math.round(delta[phases.length+i]/n)),
  ];
}
