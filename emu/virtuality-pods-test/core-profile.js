// The array order is shared with web/native/core_profile.h. The worker sends
// cumulative totals so a foreground window can exclude boot and the flight.
const phases=['Other core work','68030 loop incl. FPU + memory','Pacing loop',
  'Scanline events','Audio events','Other chip events','Supervisor loop','Board snapshot'];
const counts=['Instructions','Memory read hooks','Memory write hooks','FPU calls','Wait iterations',
  'FMUL','FADD + FSUB','FMOVE + stores'];
const size=phases.length+counts.length;
const scanParts=['Copper, fetch and sprites','Line recording','Device callbacks','CIA timers','Line setup'];
const cpuPaths=['Direct instruction fetches','Steps before next event','Copper-only checks',
  'Direct RAM double reads','Direct RAM double writes'];
const destinations=['FP to FP','From data register','Immediate','Memory load','To data register','Memory store'];
const formats=['Single','Double','Long integer','Other'];
const detailedSize=size+scanParts.length+destinations.length+formats.length;
const lightSize=detailedSize+1;

export class CoreProbe {
  constructor(module,random=Math.random){
    if(!module._vt_probe_begin||!module._vt_probe_end)throw Error('This build lacks the core profiling module.');
    this.module=module;this.random=random;
    const length=module._vt_probe_size?.()??size;
    this.group=module._vt_dispatch_stats?8:4;
    if(length!==(this.group===8?lightSize:module._vt_probe_size?detailedSize:size))throw Error('Unexpected profiler layout. Reload this page.');
    this.totals={samples:0,sampledMs:0,bins:Array(length).fill(0)};
    this.index=0;
  }
  begin(){
    // Jitter the position within each group to avoid locking onto every
    // other PAL frame or a fixed part of the original frame-skip cycle.
    if(this.index===0)this.pick=Math.floor(this.random()*this.group);
    this.active=this.index===this.pick;
    this.index=(this.index+1)%this.group;
    if(this.active)this.module._vt_probe_begin();
  }
  end(ms){
    if(!this.active)return;
    const ptr=this.module._vt_probe_end();
    const bins=new Float64Array(this.module.HEAPU8.buffer,ptr,this.totals.bins.length);
    this.totals.samples++;this.totals.sampledMs+=ms;
    for(let i=0;i<bins.length;i++)this.totals.bins[i]+=bins[i];
  }
}

export function coreLines(start,end,calls,coreMs){
  if(!start||!end)return [];
  const n=end.samples-start.samples,elapsed=end.sampledMs-start.sampledMs;
  const delta=end.bins.map((v,i)=>v-start.bins[i]);
  const ms=delta.slice(0,phases.length);
  const light=delta.length===lightSize,detail=delta.length===detailedSize,parts=delta.slice(size,size+scanParts.length);
  // Subphases replace time in VT_DISPLAY. Restore the inclusive top-line
  // number once, and show the remaining time separately in its breakdown.
  const remaining=ms[3];
  if(detail)ms[3]+=parts.reduce((a,b)=>a+b,0);
  const total=ms.reduce((a,b)=>a+b,0);
  if(n<1||n>=calls||!(total>0))return ['Core sampling incomplete'];
  const fixed=x=>x.toFixed(2);
  return [
    'Core probe · '+n+' of '+calls+' calls',
    'Sampled '+fixed(elapsed/n)+' ms · others '+fixed((coreMs-elapsed)/(calls-n))+' ms',
    'Mean ms per sampled call',
    ...ms.map((time,i)=>phases[i]+' '+fixed(time/n)+' ('+Math.round(100*time/total)+'%)'),
    ...(detail?['Scanline breakdown · ms per sampled call',
      ...scanParts.map((label,i)=>label+' '+fixed(parts[i]/n)),
      'Other scanline work '+fixed(remaining/n)]:[]),
    'Counts per sampled call',
    ...counts.map((label,i)=>label+' '+Math.round(delta[phases.length+i]/n)),
    ...(light?[...cpuPaths.map((label,i)=>label+' '+Math.round(parts[i]/n)),
      'Phase clock reads '+Math.round(delta[detailedSize]/n)]:[]),
    ...(detail||light?['FMOVE counts per sampled call',
      ...destinations.map((label,i)=>label+' '+Math.round(delta[size+scanParts.length+i]/n)),
      'Formats excluding FP to FP',
      ...formats.map((label,i)=>label+' '+Math.round(delta[size+scanParts.length+destinations.length+i]/n))]:[]),
  ];
}
