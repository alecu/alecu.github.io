// The 3-D multiplayer room: four Virtuality pods in their colours. The
// camera shows all four and moves to the player's pod once one is assigned.
// As soon as the game's graphics board draws its first image, the camera goes
// round to the back of the headset and in, to the two eye screens showing the
// live game, which slide together and merge into one image covering the game
// view exactly; the game then waits there for the round to start. When the
// round ends the camera backs out of the headset and returns to the four pods.
// Decoration only: the pod cards below it carry the same information as text.
import {buildPod,POD_LAYOUT,podMatrix,overviewPose,focusPose,swingPose,behindPose,pairPose,insidePose,windowProjection,lookAt,multiply,chainPose,ease,lerpRect,length,sub,
  EYE_SEP,SCREEN_W,ENTRY_WEIGHTS,EXIT_WEIGHTS} from './pod-model.js?v=20261228-speed1';

const LIT_VS=`attribute vec3 aPos;attribute vec3 aNormal;uniform mat4 uModel;uniform mat4 uViewProj;varying vec3 vWorld;varying vec3 vNormal;
void main(){vec4 w=uModel*vec4(aPos,1.);vWorld=w.xyz;vNormal=(uModel*vec4(aNormal,0.)).xyz;gl_Position=uViewProj*w;}`;
const LIT_FS=`precision mediump float;uniform vec3 uColor;uniform float uEmissive;uniform vec3 uEye;uniform vec3 uFog;uniform vec2 uFogRange;varying vec3 vWorld;varying vec3 vNormal;
void main(){
  if(!gl_FrontFacing){gl_FragColor=vec4(.012,.014,.018,1.);return;}
  vec3 n=normalize(vNormal),v=normalize(uEye-vWorld),key=normalize(vec3(-.45,.8,.55)),fill=normalize(vec3(.7,.35,.4));
  vec3 c=uColor*(mix(vec3(.05,.055,.065),vec3(.22,.26,.3),.5+.5*n.y)+vec3(1.,.96,.9)*max(dot(n,key),0.)*.85+vec3(.5,.6,.75)*max(dot(n,fill),0.)*.3);
  c+=vec3(.18)*pow(max(dot(n,normalize(key+v)),0.),40.);
  c+=vec3(.2,.25,.3)*pow(1.-max(dot(n,v),0.),3.)*.35+uColor*uEmissive;
  gl_FragColor=vec4(mix(c,uFog,smoothstep(uFogRange.x,uFogRange.y,distance(uEye,vWorld))),1.);
}`;
const FLOOR_VS=`attribute vec3 aPos;uniform mat4 uViewProj;varying vec3 vWorld;void main(){vWorld=aPos;gl_Position=uViewProj*vec4(aPos,1.);}`;
const FLOOR_FS=`precision mediump float;uniform vec3 uEye;uniform vec3 uFog;uniform vec2 uFogRange;uniform vec3 uPodPos[4];uniform vec3 uPodColor[4];uniform float uPodGlow[4];varying vec3 vWorld;
void main(){
  vec2 p=vWorld.xz;float d=distance(uEye,vWorld);vec2 q=abs(fract(p+.5)-.5);float w=.012+d*.0016;
  float grid=(1.-smoothstep(w*.5,w*1.5,min(q.x,q.y)))*(1.-smoothstep(6.,24.,d));
  vec3 c=vec3(.035,.05,.062)+vec3(.07,.12,.14)*grid;
  for(int i=0;i<4;i++){float r=distance(p,uPodPos[i].xz);c+=uPodColor[i]*uPodGlow[i]*(.5*exp(-pow((r-1.08)*7.,2.))+.1*exp(-r*r*.6));}
  gl_FragColor=vec4(mix(c,uFog,smoothstep(uFogRange.x,uFogRange.y,d)),1.);
}`;
const SCREEN_VS=`attribute vec3 aPos;attribute vec2 aUV;uniform mat4 uModel;uniform mat4 uViewProj;varying vec2 vUV;void main(){vUV=aUV;gl_Position=uViewProj*uModel*vec4(aPos,1.);}`;
// Both eye screens on one quad. vUV is the position in screen widths and
// heights from the middle; each eye's image is centred uOffset screen widths
// to its side. Where the two overlap while they merge they are averaged, and
// once merged (uOffset 0) both are the same image. The game texture is drawn
// unchanged, with nearest sampling like the game canvas itself, so the last
// frame of the entry matches the game view.
const SCREEN_FS=`#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uTex;uniform float uHasFrame;uniform vec3 uStandby;uniform float uOffset;varying vec2 vUV;
float within(vec2 uv){return step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);}
vec3 image(vec2 uv){return uHasFrame>.5?texture2D(uTex,uv).rgb:uStandby;}
void main(){
  vec2 left=vUV+vec2(.5+uOffset,.5),right=vUV+vec2(.5-uOffset,.5);
  float a=within(left),b=within(right);
  if(a+b<.5)discard;
  gl_FragColor=vec4((image(left)*a+image(right)*b)/(a+b),1.);
}`;

const FOG=[.039,.063,.086],BODY=[.15,.165,.19],PLATE=[.34,.36,.39],INNER=[.045,.05,.056];
const hex=value=>{const n=parseInt(String(value||'#b3bbc1').slice(1),16);return [(n>>16&255)/255,(n>>8&255)/255,(n&255)/255];};
const glowFor=pod=>!pod?.taken?(pod?.state==='next-round'?.2:.35):1;
const rect=(r,origin)=>({x:r.left-origin.left,y:r.top-origin.top,w:r.width,h:r.height});

export class PodScene{
  static create(canvas,options){
    try{return new PodScene(canvas,options);}
    catch(problem){console.warn('3-D pod room unavailable:',problem.message);return null;}
  }
  constructor(canvas,{box,stage,game}){
    this.canvas=canvas;this.box=box;this.stage=stage;this.game=game;
    const gl=this.gl=canvas.getContext('webgl',{alpha:false,antialias:true,depth:true,premultipliedAlpha:false,powerPreference:'low-power'});
    if(!gl)throw Error('WebGL is not available');
    const compile=(vs,fs)=>{
      const program=gl.createProgram();
      for(const [type,source] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
        const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader)||'shader failed');
        gl.attachShader(program,shader);
      }
      gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program)||'link failed');
      const info={program,attributes:{},uniforms:{}},count=gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS);
      for(let i=0;i<count;i++){const u=gl.getActiveUniform(program,i);info.uniforms[u.name.replace(/\[0\]$/,'')]=gl.getUniformLocation(program,u.name.replace(/\[0\]$/,'')+(u.size>1?'[0]':''));}
      for(const name of ['aPos','aNormal','aUV'])info.attributes[name]=gl.getAttribLocation(program,name);
      return info;
    };
    this.lit=compile(LIT_VS,LIT_FS);this.floorProgram=compile(FLOOR_VS,FLOOR_FS);this.screenProgram=compile(SCREEN_VS,SCREEN_FS);
    const upload=(builder)=>{
      const buffer=data=>{const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);return b;};
      const index=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(builder.indices),gl.STATIC_DRAW);
      return {position:buffer(builder.positions),normal:buffer(builder.normals),uv:buffer(builder.uvs),index,count:builder.indices.length};
    };
    const pod=buildPod();this.mesh=Object.fromEntries(Object.entries(pod).map(([name,builder])=>[name,upload(builder)]));
    this.floor=upload({positions:[-24,0,-24,24,0,-24,24,0,24,-24,0,24],normals:new Array(12).fill(0),uvs:new Array(8).fill(0),indices:[0,2,1,0,3,2]});
    this.texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.texture);
    for(const [key,value] of [[gl.TEXTURE_MIN_FILTER,gl.NEAREST],[gl.TEXTURE_MAG_FILTER,gl.NEAREST],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,key,value);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
    this.pods=POD_LAYOUT.map(({node})=>({node,color:[.7,.73,.76],glow:.35,target:.35}));
    this.mine=null;this.place='box';this.shown=false;this.inView=true;this.hidden=false;this.entered=false;this.leaving=false;this.hasFrame=false;this.lost=false;this.queued=false;
    this.rest={kind:'overview',win:'canvas'};this.track=null;this.pose=null;this.last=performance.now();this.drawn=0;this.raf=0;
    const reduce=matchMedia('(prefers-reduced-motion: reduce)');this.motion=!reduce.matches;reduce.addEventListener?.('change',()=>{this.motion=!reduce.matches;});
    // About 30 frames a second in the room panel; every frame on stage, where it meets the game view.
    this.loop=now=>{this.raf=0;if(!this.running())return;if(this.place==='stage'||now-this.drawn>=30){this.drawn=now;this.render(now);}this.raf=requestAnimationFrame(this.loop);};
    new IntersectionObserver(([entry])=>{this.inView=entry.isIntersecting;this.wake();}).observe(box);
    document.addEventListener('visibilitychange',()=>this.wake());
    canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();this.lost=true;if(this.place==='stage')this.toBox();document.body.classList.add('no-pod-scene');});
  }
  get staged(){return this.place==='stage'&&!this.hidden;}
  running(){return !this.lost&&!document.hidden&&(this.place==='stage'?!this.hidden:this.shown&&this.inView);}
  wake(){if(!this.raf&&this.running())this.raf=requestAnimationFrame(this.loop);}
  show(on){this.shown=on;this.wake();}

  // Pod colours, who is in each pod, and the player's own pod (or null).
  setRoom(pods,mine){
    for(const pod of pods){const p=this.pods[pod.node-1];if(!p)continue;p.color=hex(pod.color);p.target=glowFor(pod);}
    this.mine=mine;
    if(this.place!=='box')return;
    const next=mine?{kind:'focus',node:mine,win:'canvas'}:{kind:'overview',win:'canvas'};
    if(next.kind!==this.rest.kind||next.node!==this.rest.node)this.go([next],[mine?1.7:1.9]);
  }
  // Ready: the view grows from the room panel to the whole game area, still on the player's pod.
  toStage(){
    if(this.lost||this.place==='stage'||!this.mine)return;
    this.box.scrollIntoView?.({block:'nearest'});
    this.stage.append(this.canvas);this.canvas.classList.add('on-stage');document.body.classList.add('scene-stage');
    this.place='stage';this.hidden=false;this.entered=false;this.leaving=false;this.hasFrame=false;this.queued=false;this.node=this.mine;
    if(this.pose)this.pose={...this.pose,win:this.region('box')};
    this.clip(this.region('box'),8);
    this.go([{kind:'focus',node:this.node,win:'canvas'}],[.75],{clip:{from:'box',to:'canvas',range:[0,1]},done:()=>{
      this.canvas.style.clipPath='';if(this.queued){this.queued=false;this.enter();}
    }});
  }
  // The live game image for the headset's screens. Only needed while the room
  // view is on stage. The board's first image takes the camera into the headset.
  capture(source){
    if(this.lost)return;const gl=this.gl;
    gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
    try{gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);}catch(problem){console.warn('Game image unavailable to the pod room:',problem.message);return;}
    const first=!this.hasFrame;this.hasFrame=true;
    if(first)this.enter();
  }
  // Round to the back of the headset and in: the two eye screens merge into
  // one image on the game view, and the game takes over. Also called when the
  // round starts, in case no image has arrived yet; it runs only once.
  enter(){
    if(!this.staged||this.leaving||this.entered)return;
    if(this.track?.clip){this.queued=true;return;} // still growing out of the room panel
    this.entered=true;const node=this.node;
    this.go([{kind:'swing',node,win:'canvas'},{kind:'behind',node,win:'canvas'},{kind:'pair',node,win:'game'},{kind:'inside',node,win:'game'}],ENTRY_WEIGHTS,{done:()=>{
      this.hidden=true;this.canvas.style.visibility='hidden';document.body.classList.remove('scene-stage');
    }});
  }
  // The round is over (or never started): leave the headset and go back to the room panel.
  leaveStage(source){
    if(this.place!=='stage'||this.leaving)return;
    if(source&&this.entered)this.capture(source);
    this.leaving=true;this.queued=false;const inside=this.hidden,node=this.node;this.hidden=false;this.canvas.style.visibility='';document.body.classList.add('scene-stage');
    const from=inside?{kind:'inside',node,win:'game'}:null,[pair,behind,swing,focus,overview]=EXIT_WEIGHTS,keys=[],weights=[];
    if(this.entered){keys.push({kind:'pair',node,win:'game'},{kind:'behind',node,win:'canvas'},{kind:'swing',node,win:'canvas'});weights.push(pair,behind,swing);}
    keys.push({kind:'focus',node,win:'canvas'},{kind:'overview',win:'box'});weights.push(focus,overview);
    const total=weights.reduce((a,b)=>a+b,0);
    this.box.scrollIntoView?.({block:'nearest'});
    this.go(keys,weights,{from,clip:{from:'canvas',to:'box',range:[(total-overview)/total,1]},done:()=>this.toBox()});
  }
  toBox(){
    this.box.append(this.canvas);this.canvas.classList.remove('on-stage');this.canvas.style.clipPath='';this.canvas.style.visibility='';
    document.body.classList.remove('scene-stage');this.place='box';this.hidden=false;this.entered=false;this.leaving=false;this.queued=false;
    if(this.pose)this.pose={...this.pose,win:{x:0,y:0,w:this.box.clientWidth,h:this.box.clientHeight}};
    this.track=null;this.rest={kind:'overview',win:'canvas'};
    if(this.mine)this.go([{kind:'focus',node:this.mine,win:'canvas'}],[1.7]);else this.wake();
  }

  region(name){
    const origin=this.canvas.getBoundingClientRect();
    if(name==='box')return rect(this.box.getBoundingClientRect(),origin);
    if(name==='game')return rect(this.game.getBoundingClientRect(),origin);
    return {x:0,y:0,w:origin.width||1,h:origin.height||1};
  }
  evaluate(spec,now){
    const win=this.region(spec.win),t=this.motion?now/1000:0;
    if(spec.kind==='focus')return focusPose(spec.node,win,this.motion?Math.sin(t*.28)*.22:0);
    if(spec.kind==='swing')return swingPose(spec.node,win);
    if(spec.kind==='behind')return behindPose(spec.node,win);
    if(spec.kind==='pair')return pairPose(spec.node,win);
    if(spec.kind==='inside')return insidePose(spec.node,win);
    return overviewPose(win,this.motion?Math.sin(t*.22)*.5:0);
  }
  go(keys,weights,{from=null,clip=null,done=null}={}){
    const now=performance.now();
    this.track={from:from??this.pose??this.evaluate(this.rest,now),keys,weights,start:now,total:this.motion?weights.reduce((a,b)=>a+b,0)*1000:0,clip,done};
    this.rest=keys[keys.length-1];this.wake();
  }
  clip(r,radius){
    const w=this.canvas.clientWidth,h=this.canvas.clientHeight;
    this.canvas.style.clipPath=`inset(${r.y}px ${w-r.x-r.w}px ${h-r.y-r.h}px ${r.x}px round ${radius}px)`;
  }
  current(now){
    const track=this.track;
    if(!track)return this.evaluate(this.rest,now);
    const u=track.total?Math.min(1,(now-track.start)/track.total):1,e=ease(u);
    const from=track.from.kind?this.evaluate(track.from,now):track.from;
    const pose=chainPose([from,...track.keys.map(k=>this.evaluate(k,now))],track.weights,e);
    if(track.clip&&u<1){
      const [a,b]=track.clip.range,t=Math.min(1,Math.max(0,(e-a)/(b-a))),r=lerpRect(this.region(track.clip.from),this.region(track.clip.to),t);
      this.clip(r,track.clip.to==='box'?8*t:8*(1-t));
    }
    if(u>=1){this.track=null;track.done?.();}
    return pose;
  }
  render(now){
    const gl=this.gl,c=this.canvas,cw=c.clientWidth,ch=c.clientHeight;
    if(!cw||!ch)return;
    const dpr=Math.min(devicePixelRatio||1,2),W=Math.round(cw*dpr),H=Math.round(ch*dpr);
    if(c.width!==W||c.height!==H){c.width=W;c.height=H;}
    const dt=Math.min(.1,(now-this.last)/1000);this.last=now;
    for(const p of this.pods){const target=this.mine===p.node?1+(this.motion?.25*Math.sin(now/320):0):p.target;p.glow+=(target-p.glow)*Math.min(1,dt*4);}
    const pose=this.pose=this.current(now);
    if(this.place!==(c.parentElement===this.stage?'stage':'box'))return;
    const near=Math.min(.12,Math.max(.004,length(sub(pose.target,pose.eye))*.03));
    const vp=multiply(windowProjection(cw,ch,pose.win,pose.tan,near,80),lookAt(pose.eye,pose.target));
    gl.viewport(0,0,W,H);gl.clearColor(...FOG,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);
    const bind=(program,mesh)=>{
      for(let i=0;i<3;i++)gl.disableVertexAttribArray(i);
      gl.bindBuffer(gl.ARRAY_BUFFER,mesh.position);gl.enableVertexAttribArray(program.attributes.aPos);gl.vertexAttribPointer(program.attributes.aPos,3,gl.FLOAT,false,0,0);
      for(const [name,buffer,size] of [['aNormal',mesh.normal,3],['aUV',mesh.uv,2]]){
        const at=program.attributes[name];if(at<0)continue;gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.enableVertexAttribArray(at);gl.vertexAttribPointer(at,size,gl.FLOAT,false,0,0);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,mesh.index);
    };
    const fog=u=>{gl.uniform3fv(u.uEye,pose.eye);gl.uniform3fv(u.uFog,FOG);gl.uniform2f(u.uFogRange,14,30);};
    const F=this.floorProgram;gl.useProgram(F.program);fog(F.uniforms);gl.uniformMatrix4fv(F.uniforms.uViewProj,false,vp);
    gl.uniform3fv(F.uniforms.uPodPos,POD_LAYOUT.flatMap(p=>p.position));gl.uniform3fv(F.uniforms.uPodColor,this.pods.flatMap(p=>p.color));gl.uniform1fv(F.uniforms.uPodGlow,this.pods.map(p=>p.glow));
    bind(F,this.floor);gl.drawElements(gl.TRIANGLES,this.floor.count,gl.UNSIGNED_SHORT,0);
    const L=this.lit;gl.useProgram(L.program);fog(L.uniforms);gl.uniformMatrix4fv(L.uniforms.uViewProj,false,vp);
    for(const p of this.pods){
      gl.uniformMatrix4fv(L.uniforms.uModel,false,podMatrix(p.node));
      for(const [mesh,color,emissive] of [[this.mesh.body,BODY,0],[this.mesh.plate,PLATE,0],[this.mesh.inner,INNER,0],[this.mesh.accent,p.color.map(v=>v*(.45+.55*Math.min(1,p.glow))),.18+.32*p.glow]]){
        gl.uniform3fv(L.uniforms.uColor,color);gl.uniform1f(L.uniforms.uEmissive,emissive);bind(L,mesh);gl.drawElements(gl.TRIANGLES,mesh.count,gl.UNSIGNED_SHORT,0);
      }
    }
    const node=this.place==='stage'?this.node:this.mine;
    if(node){
      const S=this.screenProgram,pod=this.pods[node-1];gl.useProgram(S.program);
      gl.uniformMatrix4fv(S.uniforms.uViewProj,false,vp);gl.uniformMatrix4fv(S.uniforms.uModel,false,podMatrix(node));
      gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.uniform1i(S.uniforms.uTex,0);
      gl.uniform1f(S.uniforms.uHasFrame,this.place==='stage'&&this.hasFrame?1:0);gl.uniform3fv(S.uniforms.uStandby,pod.color.map(v=>v*.18));
      const m=Math.min(1,Math.max(0,pose.merge??0));gl.uniform1f(S.uniforms.uOffset,EYE_SEP/2/SCREEN_W*(1-m*m*(3-2*m)));
      bind(S,this.mesh.screen);gl.drawElements(gl.TRIANGLES,this.mesh.screen.count,gl.UNSIGNED_SHORT,0);
    }
  }
}
