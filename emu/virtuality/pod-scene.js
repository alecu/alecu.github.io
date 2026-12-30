// The shared 3-D room: four Virtuality pods in their colours. The
// camera shows all four and moves to the player's pod once one is assigned.
// As soon as the game's graphics board draws its first image, the camera goes
// round to the back of the headset and in, to the two eye screens showing the
// live game, which slide together and merge into one image covering the game
// view exactly; the game then waits there for the round to start. When the
// round ends the camera backs out of the headset and returns to the four pods.
// Decoration only: the pod cards below it carry the same information as text.
import {buildPod,POD_LAYOUT,podMatrix,overviewPose,focusPose,swingPose,behindPose,pairPose,insidePose,windowProjection,lookAt,multiply,chainPose,ease,lerpRect,length,sub,
  EYE_SEP,SCREEN_W,ENTRY_WEIGHTS,EXIT_WEIGHTS} from './pod-model.js?v=20261230-logo2';

// Outline traced from the supplied turquoise Virtuality panel, with the
// perspective removed. The A counter uses even-odd fill in SVG and Canvas.
export const wordmark=[
  'M0 0H12V23L35 0H51L14 37Q10 40 6 39Q0 38 0 31Z',
  'M57 4Q57 0 61 0H69V39H57Z',
  'M74 39V0H116Q127 0 127 12Q127 23 116 23H113L128 39H112L90 15H112Q115 15 115 11Q115 8 112 8H86V39Z',
  'M130 8Q132 0 139 0H174Q180 0 181 8H162V39H149V8Z',
  'M185 0H198V30H224Q226 30 226 27V0H239V30Q239 39 230 39H185Z',
  'M239 39L274 3Q277 0 282 0Q291 0 291 9V39H278V31H263L255 39ZM270 23H278V14Z',
  'M296 39V7Q296 0 303 0H309V30H335Q340 30 342 39Z',
  'M346 7Q346 0 353 0H359V39H346Z',
  'M364 8Q366 0 373 0H411Q417 0 418 8H398V39H385V8Z',
  'M422 0H438L449 12L460 0H476L439 39H422L440 20Z',
  // Trademark on the original panel.
  'M481 0H489V1.5H486V11H484.5V1.5H481Z M491 11V0H493L496 8L499 0H501V11H499.5V2.5L496.7 10H495.3L492.5 2.5V11Z',
].join(' ');

// The same meshes and two small procedural textures serve all four stations.
// Generate the artwork once, with mipmaps for the distant room view.
function artwork(gl,unit,size,draw){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d');
  draw(ctx);
  gl.activeTexture(unit);
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
}

function drawPrint(c){
  // Relief mask on the pads, outline lettering on the ABS, then
  // the small triangular warning. Coordinates in each row are 1024 x 256.
  const text=(word,x,y,w,h,outline=false)=>{
    c.save();
    c.font='900 100px sans-serif';
    c.textAlign='center';c.textBaseline='middle';c.lineJoin='round';
    c.translate(x,y);c.scale(w/c.measureText(word).width,h/74);
    if(outline){c.lineWidth=6;c.strokeText(word,0,0);}
    else c.fillText(word,0,0);
    c.restore();
  };
  c.fillStyle='#fff';c.strokeStyle='#fff';
  const letters=new Path2D(wordmark);
  const mark=(x,y,w)=>{
    c.save();c.translate(x,y);c.scale(w/501,w/501);
    c.translate(-250.5,-19.5);
    // Alpha is the exact outline. The red channel stores depth, tapering
    // to zero at the edge so the moulded corners catch light gradually.
    c.clip(letters,'evenodd');
    c.fillStyle='white';c.fillRect(-1,-1,503,42);
    c.lineJoin='round';
    for(let i=6;i>0;i--){
      c.lineWidth=2*i;
      c.strokeStyle='rgb('+Math.round(255*(i-.5)/6)+',0,0)';
      c.stroke(letters);
    }
    c.restore();
  };
  mark(512,128,990);
  text('CYBER',516,394,744,155,true);
  for(const [x,word] of [[946,'1000 CS'],[56,'W Industries Ltd']]){
    c.save();c.translate(x,384);c.rotate(Math.PI/2);
    text(word,0,0,195,word==='1000 CS'?34:22);c.restore();
  }
  text('1000 CS',512,623,992,147,true);
  mark(512,733,552); // Below the side panel number.
  c.save();c.translate(384,768);
  c.fillStyle='#ffd432';c.beginPath();c.moveTo(128,8);c.lineTo(247,237);c.lineTo(9,237);c.closePath();c.fill();
  c.strokeStyle='#251f25';c.lineWidth=11;c.stroke();
  c.strokeStyle='#b82b23';c.lineWidth=25;c.beginPath();
  c.moveTo(87,104);c.lineTo(197,211);c.moveTo(169,104);c.lineTo(59,211);c.stroke();
  c.restore();
}

function drawTread(c){
  c.fillStyle='#777';c.fillRect(0,0,128,128);
  for(const x of [32,96])for(const y of [32,96]){
    c.save();c.translate(x,y);c.rotate(x===y?Math.PI/4:-Math.PI/4);
    const g=c.createLinearGradient(0,-5,0,5);
    g.addColorStop(0,'#343434');g.addColorStop(.5,'#eee');g.addColorStop(1,'#555');
    c.fillStyle=g;
    for(let i=0;i<3;i++){
      c.save();c.translate(0,(i-1)*13);
      c.beginPath();c.ellipse(0,0,21,5,0,0,Math.PI*2);c.fill();c.restore();
    }
    c.restore();
  }
}

const LIT_VS=`attribute vec3 aPos;attribute vec3 aNormal;attribute vec2 aUV;
uniform mat4 uModel;uniform mat4 uViewProj;
varying vec3 vWorld;varying vec3 vNormal;varying vec2 vUV;varying vec2 vDeck;
void main(){
  vec4 w=uModel*vec4(aPos,1.);
  vWorld=w.xyz;vNormal=(uModel*vec4(aNormal,0.)).xyz;
  vUV=aUV;vDeck=aPos.xz*8.;gl_Position=uViewProj*w;
}`;
const LIT_FS=`precision mediump float;
uniform vec3 uColor;uniform float uEmissive;uniform float uGloss;
uniform int uFinish;uniform sampler2D uPrint;uniform sampler2D uTread;
uniform vec3 uEye;uniform vec3 uFog;uniform vec2 uFogRange;
varying vec3 vWorld;varying vec3 vNormal;varying vec2 vUV;varying vec2 vDeck;
void main(){
  if(!gl_FrontFacing){gl_FragColor=vec4(.012,.014,.018,1.);return;}
  vec3 n=normalize(vNormal),v=normalize(uEye-vWorld);
  vec3 key=normalize(vec3(-.55,.83,.62)),fill=normalize(vec3(.76,.38,.26));
  vec3 base=uColor;
  float alpha=1.;
  if(uFinish==1){
    float edge=smoothstep(.31,.5,length(vDeck/8.));
    base*=(.44+.85*texture2D(uTread,vDeck).r)*(1.-.34*edge);
  }
  if(uFinish==2){
    vec4 ink=texture2D(uPrint,vUV);
    alpha=ink.a;
    bool pad=vUV.y<.25;
    bool badge=vUV.y>705./1024.&&vUV.y<.75;
    if(pad||badge){
      // Shade only the inside of the cut. Blend over the actual surface so
      // the floor retains its rubber colour, gloss and changing pod glow.
      // Atlas V increases downwards. The top wall faces down into shadow,
      // while the lower wall faces the overhead light.
      vec2 d=vec2((pad?3.:1.65)/1024.,0.);
      float dx=texture2D(uPrint,vUV+d.xy).r-texture2D(uPrint,vUV-d.xy).r;
      float dy=texture2D(uPrint,vUV-d.yx).r-texture2D(uPrint,vUV+d.yx).r;
      vec3 right=normalize(cross(vec3(0.,1.,0.),n));
      vec3 up=cross(n,right);
      float slope=clamp(2.*dot(right*dx+up*dy,key),-1.,1.);
      float shade=.12+.5*max(0.,-slope);
      float light=.49*max(0.,slope);
      gl_FragColor=vec4(vec3(light/(shade+light)),alpha*(shade+light));
      return;
    }
    base=ink.rgb/max(.01,ink.a)*(vUV.y>.75?vec3(1.):base);
  }
  vec3 ambient=mix(vec3(.17,.18,.23),vec3(.49,.55,.68),n.y*.5+.5);
  vec3 c=base*(ambient+vec3(.8,.76,.73)*max(dot(n,key),0.)+
      vec3(.32,.37,.45)*max(dot(n,fill),0.)+uEmissive);
  // Broad strip reflections on the moulded shell and a cool grazing light.
  vec3 r=reflect(-v,n);
  float strip=pow(max(0.,dot(normalize(vec3(r.x,r.y*.32,r.z)),normalize(vec3(-.78,.21,.58)))),36.);
  float rim=pow(1.-clamp(dot(n,v),0.,1.),3.);
  c+=uGloss*(vec3(.38,.42,.5)*strip+vec3(.34)*pow(max(dot(n,normalize(key+v)),0.),55.)
      +vec3(.32,.43,.59)*rim+vec3(.21,.26,.37)*pow(max(0.,r.y),14.));
  gl_FragColor=vec4(mix(c,uFog,smoothstep(uFogRange.x,uFogRange.y,distance(uEye,vWorld))),alpha);
}`;
const FLOOR_VS=`attribute vec3 aPos;uniform mat4 uViewProj;varying vec3 vWorld;void main(){vWorld=aPos;gl_Position=uViewProj*vec4(aPos,1.);}`;
const FLOOR_FS=`precision mediump float;uniform vec3 uEye;uniform vec3 uFog;uniform vec2 uFogRange;uniform vec3 uPodPos[4];uniform vec3 uPodColor[4];uniform float uPodGlow[4];varying vec3 vWorld;
void main(){
  vec2 p=vWorld.xz;float d=distance(uEye,vWorld);vec2 q=abs(fract(p+.5)-.5);float w=.012+d*.0016;
  float grid=(1.-smoothstep(w*.5,w*1.5,min(q.x,q.y)))*(1.-smoothstep(6.,24.,d));
  vec3 c=vec3(.035,.05,.062)+vec3(.07,.12,.14)*grid;
  for(int i=0;i<4;i++){
    float r=distance(p,uPodPos[i].xz);
    float ring=(r-.87)*10.;
    c+=uPodColor[i]*uPodGlow[i]*(.46*exp(-ring*ring)+.075*exp(-r*r*.95));
    c*=.2+.8*smoothstep(.56,.83,r);
  }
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

const FOG=[.039,.063,.086],BODY=[.185,.18,.236],PLATE=[.54,.56,.59],INNER=[.055,.057,.07];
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
    artwork(gl,gl.TEXTURE1,1024,drawPrint);
    artwork(gl,gl.TEXTURE2,128,drawTread);
    gl.activeTexture(gl.TEXTURE0);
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
  // On launch: the view grows from the room panel to the whole game area, still on the player's pod.
  toStage(){
    if(this.lost||!this.mine)return;
    // Restart can arrive inside the visor or during the return flight.
    // Begin again at the selected pod, without reusing a game-sized pose.
    if(this.place==='stage'){this.toBox();this.pose=null;}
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
    gl.uniform1i(L.uniforms.uPrint,1);gl.uniform1i(L.uniforms.uTread,2);
    const draw=(mesh,color,gloss,emissive=0,finish=0)=>{
      gl.uniform3fv(L.uniforms.uColor,color);gl.uniform1f(L.uniforms.uGloss,gloss);
      gl.uniform1f(L.uniforms.uEmissive,emissive);gl.uniform1i(L.uniforms.uFinish,finish);
      bind(L,mesh);gl.drawElements(gl.TRIANGLES,mesh.count,gl.UNSIGNED_SHORT,0);
    };
    for(const p of this.pods){
      gl.uniformMatrix4fv(L.uniforms.uModel,false,podMatrix(p.node));
      const accent=p.color.map(v=>v*v*(.78+.22*Math.min(1,p.glow)));
      draw(this.mesh.body,BODY,.8);
      draw(this.mesh.plate,PLATE,.65);
      draw(this.mesh.inner,INNER,.24);
      draw(this.mesh.red,[.93,.066,.05],.44);
      draw(this.mesh.tread,PLATE,.42,0,1);
      draw(this.mesh.accent,accent,.33,.12+.19*p.glow);
      gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
      draw(this.mesh.print,accent,0,.36,2);
      gl.depthMask(true);gl.disable(gl.BLEND);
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
