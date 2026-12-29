// Emulated Amiga speed, for display only: it changes no pacing or guest state.
// Each core call runs one PAL frame, and the worker schedules 50 calls per
// second of active playing time. The game's own clock (round timer, CIA
// timers, sound) advances with those calls, so a device that completes fewer
// runs the whole game proportionally slower. Paused or hidden time is excluded.
export const PAL_CALLS_PER_SECOND=50;

export class SpeedMeter {
  constructor(windowMs=3000){this.windowMs=windowMs;this.samples=[];}
  reset(){this.samples=[];}
  // frame: core calls completed before activeMs was sampled.
  add({frame,activeMs,updates}){
    if(!Number.isFinite(frame)||!Number.isFinite(activeMs))return this.value();
    const last=this.samples.at(-1);
    if(last&&(activeMs<last.activeMs||frame<last.frame))this.samples=[];
    this.samples.push({frame,activeMs,updates});
    while(this.samples.length>2&&this.samples.at(-1).activeMs-this.samples[1].activeMs>=this.windowMs)this.samples.shift();
    return this.value();
  }
  value(){
    const a=this.samples[0],b=this.samples.at(-1);
    if(!a||b.activeMs-a.activeMs<500)return null;
    const seconds=(b.activeMs-a.activeMs)/1000;
    return {
      speed:(b.frame-a.frame)/seconds/PAL_CALLS_PER_SECOND,
      callsPerSecond:(b.frame-a.frame)/seconds,
      updatesPerSecond:Number.isFinite(a.updates)&&Number.isFinite(b.updates)?(b.updates-a.updates)/seconds:null,
      seconds,
    };
  }
}

export function speedLabel(value){return value?`Amiga ${Math.round(value.speed*100)}%`:'';}
