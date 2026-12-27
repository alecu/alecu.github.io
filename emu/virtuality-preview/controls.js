import {Rig, MotionAim} from './rig.js';
// Independent pointers let players hold Walk and Fire at the same time.
export class HoldButton {
  constructor(button, active, changed) {
    this.pointers=new Set();this.keys=new Set();this.button=button;
    button.addEventListener('pointerdown',e=>{
      if(!active() || e.button!==0)return;
      e.preventDefault();button.setPointerCapture(e.pointerId);this.pointers.add(e.pointerId);changed();
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(type,e=>{
      if(this.pointers.delete(e.pointerId))changed(type==='pointercancel'||type==='lostpointercapture');
    });
    button.addEventListener('keydown',e=>{
      if(!active() || !['Space','Enter'].includes(e.code))return;
      e.preventDefault();this.keys.add(e.code);changed();
    });
    button.addEventListener('keyup',e=>{if(this.keys.delete(e.code)){e.preventDefault();changed();}});
    button.addEventListener('blur',()=>{if(this.keys.size){this.keys.clear();changed(true);}});
  }
  get pressed(){return Boolean(this.pointers.size||this.keys.size);}
  clear(){this.pointers.clear();this.keys.clear();}
}
export class Controls {
  constructor(canvas, send, active, inform) {
    this.canvas = canvas; this.send = send; this.active = active; this.inform = inform;
    this.rig = new Rig(); this.motion = new MotionAim(this.rig);
    this.keys = new Set(); this.pulses = new Set();
    this.motionEnabled = false; this.absolute = false; this.drag = null;
    this.coarse = matchMedia('(pointer:coarse)').matches;
    document.body.classList.toggle('touch', this.coarse);
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('click', () => {
      if (!this.active() || this.coarse || !canvas.requestPointerLock) return;
      try { Promise.resolve(canvas.requestPointerLock()).catch(() => inform('Drag the view to aim; pointer lock is unavailable.')); }
      catch { inform('Drag the view to aim.'); }
    });
    canvas.addEventListener('pointerdown', e => {
      if (!this.active()) return;
      canvas.focus();
      if (document.pointerLockElement !== canvas) { this.drag = {id:e.pointerId,x:e.clientX,y:e.clientY}; canvas.setPointerCapture(e.pointerId); }
    });
    canvas.addEventListener('pointermove', e => {
      if (this.active() && this.drag?.id === e.pointerId && document.pointerLockElement !== canvas) {
        this.look(e.clientX-this.drag.x, e.clientY-this.drag.y); this.drag.x=e.clientX; this.drag.y=e.clientY;
      }
    });
    for (const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type, e => { if(this.drag?.id===e.pointerId)this.drag=null; });
    document.addEventListener('mousemove', e => { if (this.active() && document.pointerLockElement===canvas) this.look(e.movementX,e.movementY); });
    document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement!==canvas) this.release(); });
    const names = new Set(['KeyW','Space','KeyC','Enter']);
    document.addEventListener('keydown', e => {
      if (!this.active() || (document.activeElement!==canvas && document.pointerLockElement!==canvas)) return;
      if (names.has(e.code)) { e.preventDefault(); this.keys.add(e.code); this.changed(); }
      else if (e.code==='KeyR' && !e.repeat) this.recenter();
      else if (e.code==='Escape') { this.release(); document.exitPointerLock?.(); }
    });
    document.addEventListener('keyup', e => { if(this.keys.delete(e.code)) {e.preventDefault();this.changed();} });
    window.addEventListener('blur',()=>this.release());
    this.walk=new HoldButton(document.getElementById('walk'),active,force=>this.changed(force));
    this.fire=new HoldButton(document.getElementById('fire'),active,force=>this.changed(force));
    for(const id of ['recenter','aimReset'])document.getElementById(id).addEventListener('click',()=>this.recenter());
    document.getElementById('motion').addEventListener('click',()=>this.toggleMotion());
    document.getElementById('sensitivity').addEventListener('input',e=>{
      this.rig.sensitivity=Number(e.target.value);document.getElementById('sensitivityValue').value=this.rig.sensitivity.toFixed(2);
    });
    this.orientation = e => {
      if(!this.motionEnabled)return;
      if(e.type==='deviceorientationabsolute')this.absolute=true;
      if(this.absolute && e.type!=='deviceorientationabsolute')return;
      if(this.motion.update(e.alpha,e.beta,e.gamma)){
        document.getElementById('motionStatus').textContent='Motion aim on. Point the phone to look; Recenter sets your forward direction.';
        this.changed();
      }
    };
  }
  look(dx,dy){this.rig.look(dx,dy);if(this.motionEnabled)this.motion.rebase();this.changed();}
  recenter(){this.motion.recenter();this.changed();this.inform('Aim recentered.');}
  changed(force=false){
    let bits=0;
    if(this.walk.pressed||this.keys.has('KeyW'))bits|=1;
    if(this.fire.pressed||this.keys.has('Space'))bits|=2;
    if(this.keys.has('Enter')||this.pulses.has('start'))bits|=4;
    if(this.keys.has('KeyC')||this.pulses.has('credit'))bits|=8;
    const poses=this.rig.poses();this.canvas.dataset.rig=JSON.stringify({poses,bits});
    this.send({poses,bits,force});
    document.getElementById('walk').dataset.held=String(this.walk.pressed);
  }
  release(){this.keys.clear();this.walk.clear();this.fire.clear();this.pulses.clear();this.drag=null;this.changed(true);}
  pulse(name,duration=160){this.pulses.add(name);this.changed();setTimeout(()=>{this.pulses.delete(name);this.changed();},duration);}
  async toggleMotion(){
    if(this.motionEnabled){this.motionEnabled=false;window.removeEventListener('deviceorientation',this.orientation);window.removeEventListener('deviceorientationabsolute',this.orientation);document.getElementById('motion').textContent='Enable motion aim';document.getElementById('motionStatus').textContent='Motion aim off. Drag the view to aim.';return;}
    const status=document.getElementById('motionStatus');
    if(!window.DeviceOrientationEvent){status.textContent='Motion sensors are unavailable here. Drag the view to aim.';return;}
    try{
      if(typeof DeviceOrientationEvent.requestPermission==='function' && await DeviceOrientationEvent.requestPermission()!=='granted'){
        status.textContent='Motion permission was declined. Drag the view to aim, or enable motion in browser settings.';return;
      }
      this.motionEnabled=true;this.absolute=false;this.motion.reference=null;this.motion.latest=null;
      window.addEventListener('deviceorientation',this.orientation);window.addEventListener('deviceorientationabsolute',this.orientation);
      document.getElementById('motion').textContent='Motion aim on';status.textContent='Hold the phone facing forward. Waiting for motion sensors…';
      setTimeout(()=>{if(this.motionEnabled&&!this.motion.latest)status.textContent='No sensor data received. You can still drag the view to aim.';},3000);
    }catch{status.textContent='Motion could not be enabled. Drag the view to aim.';}
  }
}
