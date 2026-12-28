// Owns the browser's motion-sensor subscription and explains why it fails.
// States: off, starting (waiting for a first reading), on, unavailable.
export const DRAG='Drag the view to aim instead.';
const finite=value=>typeof value==='number'&&Number.isFinite(value);
export const problems={
  insecure:`Motion aim needs a secure (https) page. ${DRAG}`,
  unsupported:`This browser has no motion sensor support. ${DRAG}`,
  denied:`Motion sensor permission was declined. Allow it in the browser's site settings, then tap Motion again. ${DRAG}`,
  failed:`The browser could not start the motion sensors. ${DRAG}`,
  noGyroscope:`Motion aim can't work here: this phone doesn't appear to have a gyroscope, the sensor that tracks turning. ${DRAG}`,
  noOrientation:`The motion sensors respond, but the browser isn't reporting the phone's direction. ${DRAG}`,
  noData:`No motion sensor data arrived. This device may not have the sensors, or the browser may be blocking them: check "Motion sensors" in its site settings. ${DRAG}`,
};
// Problems a phone can work around by tracking its camera picture instead.
export const cameraHelps=problem=>[problems.noGyroscope,problems.noOrientation,problems.noData].includes(problem);
export class MotionSensors{
  constructor(aim,{changed,moved,host=globalThis,wait=3000}){
    this.aim=aim;this.changed=changed;this.moved=moved;this.host=host;this.wait=wait;
    this.state='off';this.problem='';this.wanted=true;this.attempt=0;
    this.orientation=e=>this.read(e);
    this.motion=e=>{
      const a=e.accelerationIncludingGravity,r=e.rotationRate;
      if(a&&[a.x,a.y,a.z].some(finite))this.acceleration=true;
      // Some browsers report a missing gyroscope as a constant exact zero.
      if(r&&[r.alpha,r.beta,r.gamma].some(value=>finite(value)&&value!==0))this.rotation=true;
    };
  }
  get listening(){return this.state!=='off';}
  set(state,problem=''){this.state=state;this.problem=problem;this.changed(state,problem);}
  read(e){
    if(!this.listening)return;
    const absolute=e.type==='deviceorientationabsolute';
    // Phones without a compass send empty absolute events. Those must not
    // suppress the valid gyroscope-based relative events.
    if(![e.alpha,e.beta,e.gamma].every(finite)||(this.absolute&&!absolute))return;
    if(absolute&&!this.absolute){this.absolute=true;this.aim.reference=null;}
    if(!this.aim.update(e.alpha,e.beta,e.gamma))return;
    if(this.state!=='on'){this.unlistenMotion();this.set('on');}
    this.moved();
  }
  unlistenMotion(){clearTimeout(this.timer);this.host.removeEventListener('devicemotion',this.motion);}
  stop(){
    this.attempt++;this.unlistenMotion();
    for(const type of ['deviceorientation','deviceorientationabsolute'])this.host.removeEventListener(type,this.orientation);
  }
  disable(){this.stop();this.wanted=false;this.set('off');}
  // Call directly from a tap: iOS only shows its permission prompt then.
  async enable(){
    this.stop();this.wanted=true;const attempt=this.attempt;
    this.absolute=this.acceleration=this.rotation=false;this.aim.reference=null;this.aim.latest=null;
    const {host}=this,Orientation=host.DeviceOrientationEvent;
    if(host.isSecureContext===false)return this.set('unavailable',problems.insecure);
    if(!Orientation)return this.set('unavailable',problems.unsupported);
    this.set('starting');
    try{
      if(typeof Orientation.requestPermission==='function'){
        const answer=await Orientation.requestPermission();
        if(attempt!==this.attempt)return;
        if(answer!=='granted')return this.set('unavailable',problems.denied);
      }
    }catch{if(attempt===this.attempt)this.set('unavailable',problems.failed);return;}
    for(const type of ['deviceorientation','deviceorientationabsolute'])host.addEventListener(type,this.orientation);
    host.addEventListener('devicemotion',this.motion);
    // Orientation listeners stay on, so a late first reading still recovers.
    this.timer=setTimeout(()=>{
      host.removeEventListener('devicemotion',this.motion);
      this.set('unavailable',!this.acceleration&&!this.rotation?problems.noData:this.rotation?problems.noOrientation:problems.noGyroscope);
    },this.wait);
  }
  toggle(){return this.state==='on'||this.state==='starting'?this.disable():this.enable();}
}
