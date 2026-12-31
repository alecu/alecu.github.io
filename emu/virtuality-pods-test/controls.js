import {Rig, MotionAim} from './rig.js?v=20261231-blocks1';
import {MotionSensors,DRAG,cameraHelps} from './motion.js?v=20261231-blocks1';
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
    this.drag = null;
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
    for(const id of ['motion','motionToggle'])document.getElementById(id).addEventListener('click',()=>this.toggleMotion());
    document.getElementById('sensitivity').addEventListener('input',e=>{
      this.rig.sensitivity=Number(e.target.value);document.getElementById('sensitivityValue').value=this.rig.sensitivity.toFixed(2);
    });
    this.sensors=new MotionSensors(this.motion,{changed:(state,problem)=>this.showMotion(state,problem),moved:()=>this.changed()});
  }
  look(dx,dy){this.rig.look(dx,dy);if(this.sensors.state==='on')this.motion.rebase();this.changed();}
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
  toggleMotion(){
    // Repeat the reason at once; the retry then takes a few seconds.
    if(this.motionProblem)this.inform(this.motionProblem,15000);
    if(this.camera?.active)this.camera.stop();this.sensors.toggle();
  }
  // Runs from the Play tap. Motion is on by default on touch devices, unless
  // the player has turned it off.
  autoMotion(){if(!this.cameraTest&&!this.camera?.active&&this.coarse&&this.sensors.wanted&&['off','unavailable'].includes(this.sensors.state))this.sensors.enable();}
  // The phone has usually moved during loading: start facing forward.
  begin(){
    if(this.sensors.state==='on'||this.camera?.active)this.motion.recenter();
    this.changed();
    if(this.camera?.active)this.inform('Turn the phone to look · Hold Walk · Tap Fire');
    else if(this.cameraTest)this.inform('Tap Use camera, then turn the phone to aim.',10000);
    else if(this.coarse&&this.motionProblem)this.inform(this.motionProblem,15000);
    else this.inform(!this.coarse?'Click to aim · W walk · Space fire':this.sensors.state==='on'?'Move the phone or drag to aim · Hold Walk · Tap Fire':'Drag to aim · Hold Walk · Tap Fire');
  }
  showMotion(state,problem){
    if(this.camera?.supported&&cameraHelps(problem)){
      this.camera.offer();problem=problem.replace(DRAG,'Tap Use camera to aim by turning the phone, or drag the view.');
    }
    this.motionProblem=problem;
    const label={off:'off',starting:'starting…',on:'on',unavailable:'unavailable'}[state];
    const toggle=document.getElementById('motionToggle');
    toggle.textContent='Motion: '+label;toggle.dataset.state=state;
    document.getElementById('motion').textContent='Motion aim: '+label;
    for(const id of ['motion','motionToggle'])document.getElementById(id).setAttribute('aria-pressed',String(state==='on'));
    document.getElementById('motionStatus').textContent=problem||{off:'Drag the view to aim.',starting:'Waiting for the motion sensors…',on:'Point the phone to look. Recenter sets your forward direction.'}[state];
    if(problem)this.inform(problem,15000);
    // Replace any earlier reason still on screen.
    else if(this.active()&&state==='on')this.inform('Motion aim on. Point the phone to look.');
    else if(this.active()&&state==='off')this.inform('Motion aim off. Drag the view to aim.');
  }
}
