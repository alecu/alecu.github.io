import {ShiftTracker} from './image-shift.js?v=20261231-blocks1';
const degrees=180/Math.PI,DRAG='Drag the view to aim instead.';
// Typical phone main camera: about 65 degrees along the picture's long side.
const FIELD=65;
export const cameraProblems={
  unsupported:`This browser can't open the camera on this page. ${DRAG}`,
  denied:`Camera permission was declined. Allow the camera in the browser's site settings, then tap the camera button again. ${DRAG}`,
  missing:`No usable camera was found. ${DRAG}`,
  busy:`The camera couldn't start. Another app may be using it. ${DRAG}`,
  silent:`The camera opened but sent no pictures. ${DRAG}`,
  ended:`The camera stopped. Tap the camera button to start it again.`,
};
// Unit vector pointing up, in screen axes (x right, y up, z out of the screen).
export function screenUp(gravity,angle){
  if(!gravity)return null;
  const size=Math.hypot(...gravity);if(size<1)return null;
  const [x,y,z]=gravity.map(value=>value/size),a=angle/degrees;
  return [x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a),z];
}
export const elevation=up=>-Math.asin(Math.max(-1,Math.min(1,up[2])))*degrees;
// Turn (left positive) and rise (up positive), in degrees, from a picture shift.
export function turnFromShift(dx,dy,longSide,up){
  const scale=degrees/(longSide/2/Math.tan(FIELD/2/degrees));
  const flat=up?Math.hypot(up[0],up[1]):0;
  // Near straight up/down there is no reliable horizontal direction.
  if(!up||flat<.25)return {turn:up?0:dx*scale,rise:dy*scale};
  return {turn:(dx*up[1]+dy*up[0])/flat*scale/Math.max(.35,flat),rise:(dy*up[1]-dx*up[0])/flat*scale};
}
export class CameraAim{
  constructor(rig,video,{changed,moved}){
    this.rig=rig;this.video=video;this.changed=changed;this.moved=moved;
    this.state='off';this.problem='';this.attempt=0;this.gain=1;
    this.canvas=document.createElement('canvas');this.context=this.canvas.getContext('2d',{willReadFrequently:true});
    this.gravityEvent=e=>{
      const a=e.accelerationIncludingGravity;if(!a||![a.x,a.y,a.z].every(Number.isFinite))return;
      const now=performance.now(),mix=this.gravity?1-Math.exp(-(now-this.gravityTime)/80):1;this.gravityTime=now;
      const next=[a.x,a.y,a.z];this.gravity=this.gravity?this.gravity.map((value,i)=>value+(next[i]-value)*mix):next;
    };
  }
  set(state,problem=''){this.state=state;this.problem=problem;this.changed(state,problem);}
  async start(){
    this.release();const attempt=this.attempt;
    this.gravity=this.tilt=this.tracker=null;this.samples=[];
    if(!navigator.mediaDevices?.getUserMedia)return this.set('unavailable',cameraProblems.unsupported);
    this.set('starting');
    // Without accelerometer access, up/down also comes from the picture.
    try{globalThis.DeviceMotionEvent?.requestPermission?.().catch(()=>{});}catch{}
    addEventListener('devicemotion',this.gravityEvent);
    let stream;
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:320},height:{ideal:240},frameRate:{ideal:30}}});
      if(attempt!==this.attempt){for(const track of stream.getTracks())track.stop();return;}
      this.stream=stream;stream.getVideoTracks()[0].addEventListener('ended',()=>{if(attempt===this.attempt)this.fail('ended');});
      this.video.srcObject=stream;await this.video.play();
    }catch(error){
      if(attempt!==this.attempt)return;
      return this.fail({NotAllowedError:'denied',SecurityError:'denied',NotFoundError:'missing',OverconstrainedError:'missing'}[error.name]||'busy');
    }
    if(attempt!==this.attempt)return;
    this.timer=setTimeout(()=>{if(this.state==='starting')this.fail('silent');},5000);
    this.next(attempt);
  }
  fail(reason){this.release();this.set('unavailable',cameraProblems[reason]);}
  release(){
    this.attempt++;clearTimeout(this.timer);removeEventListener('devicemotion',this.gravityEvent);
    for(const track of this.stream?.getTracks()??[])track.stop();
    this.stream=null;this.video.srcObject=null;
  }
  stop(){this.release();this.set('off');}
  get active(){return this.state==='on'||this.state==='starting';}
  get supported(){return Boolean(navigator.mediaDevices?.getUserMedia);}
  toggle(){return this.active?this.stop():this.start();}
  next(attempt){
    const run=metadata=>{
      if(attempt!==this.attempt)return;
      try{this.frame(metadata);}finally{this.next(attempt);}
    };
    if(this.video.requestVideoFrameCallback)this.video.requestVideoFrameCallback((now,metadata)=>run(metadata));
    else requestAnimationFrame(()=>{
      if(this.video.currentTime===this.videoTime){if(attempt===this.attempt)this.next(attempt);return;}
      this.videoTime=this.video.currentTime;run({});
    });
  }
  frame({captureTime}){
    const {videoWidth:vw,videoHeight:vh}=this.video;if(!vw||!vh)return;
    const begin=performance.now(),long=80,w=2*Math.round(long/2*vw/Math.max(vw,vh)),h=2*Math.round(long/2*vh/Math.max(vw,vh));
    if(this.tracker?.width!==w||this.tracker?.height!==h){this.canvas.width=w;this.canvas.height=h;this.tracker=new ShiftTracker(w,h);this.tilt=null;}
    this.context.drawImage(this.video,0,0,w,h);
    const {data}=this.context.getImageData(0,0,w,h),grey=new Float32Array(w*h);
    for(let i=0;i<grey.length;i++)grey[i]=data[i*4]*.299+data[i*4+1]*.587+data[i*4+2]*.114;
    const shift=this.tracker.push(grey),up=screenUp(this.gravity,globalThis.screen?.orientation?.angle??0);
    const {turn,rise}=turnFromShift(shift.dx,shift.dy,long,up);
    let raised=rise;
    if(up){const tilt=elevation(up);raised=this.tilt===null?0:tilt-this.tilt;this.tilt=tilt;}
    this.rig.set(this.rig.yaw+turn*this.gain,this.rig.pitch-raised);
    const end=performance.now();
    this.samples.push({at:end,work:end-begin,delay:captureTime?end-captureTime:null,lost:shift.lost});
    while(this.samples[0].at<end-3000)this.samples.shift();
    if(this.state!=='on')this.set('on');
    this.moved();
  }
  get stats(){
    const list=this.samples??[];if(list.length<2)return null;
    const mean=values=>values.length?values.reduce((a,b)=>a+b)/values.length:null;
    return {fps:(list.length-1)*1000/(list.at(-1).at-list[0].at),work:mean(list.map(s=>s.work)),
      delay:mean(list.map(s=>s.delay).filter(value=>value!==null)),lost:list.filter(s=>s.lost).length/list.length,gravity:Boolean(this.gravity),picture:this.video.videoWidth+'×'+this.video.videoHeight};
  }
}
