// The four Virtuality 1000CS pods of the multiplayer room: geometry, layout
// and camera poses for the 3-D lobby view. Plain math with no WebGL, so tests
// can check that the headset's screens land exactly on the game view.
//
// Units are metres and y is up. Each pod's front (the tall column) faces +z,
// toward the room camera, and so does the headset worn at head height. The
// headset is modelled in its own coordinates, looking along -z, and turned to
// face the room by HELMET_FRAME. The camera enters it from behind, through the
// open back of the head shell, and looks along the visor at its two screens.

export const GAME_ASPECT=416/280;
export const TAN=Math.tan(20*Math.PI/180); // vertical half-angle tangent of the room camera
// Headset coordinates: about 1.3 times life size so it reads at room-view distance.
// The head shell is an ellipsoid round the head, open within `opening` of an
// axis pointing back and down by `tilt`.
export const HEAD={center:[0,1.645,.07],radii:[.155,.125,.18],tilt:40*Math.PI/180,opening:75*Math.PI/180};
// The visor box in front of the eyes, back to front: [z, top, bottom, width].
export const VISOR=[[.03,1.735,1.535,.3],[-.05,1.73,1.525,.31],[-.13,1.72,1.535,.31],[-.19,1.71,1.556,.3],[-.235,1.7,1.585,.28],[-.262,1.686,1.615,.24]];
// One screen per eye inside the visor, side by side; the game image is shown on both.
export const SCREEN_CENTER=[0,1.625,-.17];
export const SCREEN_W=.085,SCREEN_H=SCREEN_W/GAME_ASPECT;
export const EYE_SEP=.096; // centre to centre
// Distance at which one screen fills the camera's nominal view window.
export const SCREEN_DISTANCE=SCREEN_H/2/TAN;
// Distance at which both screens together fill nine tenths of the game view's width.
export const PAIR_DISTANCE=(EYE_SEP+SCREEN_W)/2/(TAN*GAME_ASPECT*.9);
// Seconds per stretch of the flights into and out of the headset.
export const ENTRY_WEIGHTS=[1.5,1.3,1.4,1.5]; // to the side, behind, both screens, one merged screen
export const EXIT_WEIGHTS=[.9,1,1.1,1.1,1.6]; // both screens, behind, the side, the pod, all four pods

export const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
export const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
export const scale=(a,s)=>[a[0]*s,a[1]*s,a[2]*s];
export const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const length=a=>Math.hypot(a[0],a[1],a[2]);
export const normalize=a=>{const l=length(a)||1;return [a[0]/l,a[1]/l,a[2]/l];};
const mix=(a,b,t)=>a+(b-a)*t;
export const lerp3=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)];
export const lerpRect=(a,b,t)=>({x:mix(a.x,b.x,t),y:mix(a.y,b.y,t),w:mix(a.w,b.w,t),h:mix(a.h,b.h,t)});

// 4x4 matrices, column-major as WebGL expects.
export const IDENTITY=Object.freeze([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
export function multiply(a,b){
  const out=new Array(16);
  for(let c=0;c<4;c++)for(let r=0;r<4;r++){let s=0;for(let k=0;k<4;k++)s+=a[k*4+r]*b[c*4+k];out[c*4+r]=s;}
  return out;
}
export const translation=([x,y,z])=>[1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1];
export function rotationY(a){const c=Math.cos(a),s=Math.sin(a);return [c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1];}
export function rotationX(a){const c=Math.cos(a),s=Math.sin(a);return [1,0,0,0,0,c,s,0,0,-s,c,0,0,0,0,1];}
// Maps the local y axis onto the segment from `from` to `to`.
export function alignY(from,to){
  const y=normalize(sub(to,from)),x=normalize(Math.abs(y[2])>.99?cross(y,[1,0,0]):cross(y,[0,0,1])),z=cross(x,y);
  return [...x,0,...y,0,...z,0,...from,1];
}
export function transformPoint(m,p){
  const w=m[3]*p[0]+m[7]*p[1]+m[11]*p[2]+m[15];
  return [(m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12])/w,(m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13])/w,(m[2]*p[0]+m[6]*p[1]+m[10]*p[2]+m[14])/w];
}
export const transformDirection=(m,v)=>[m[0]*v[0]+m[4]*v[1]+m[8]*v[2],m[1]*v[0]+m[5]*v[1]+m[9]*v[2],m[2]*v[0]+m[6]*v[1]+m[10]*v[2]];
export function lookAt(eye,target,up=[0,1,0]){
  const f=normalize(sub(target,eye));let s=cross(f,up);
  if(length(s)<1e-6)s=cross(f,[0,0,-1]);
  s=normalize(s);const u=cross(s,f);
  return [s[0],u[0],-f[0],0,s[1],u[1],-f[1],0,s[2],u[2],-f[2],0,-dot(s,eye),-dot(u,eye),dot(f,eye),1];
}
export function frustum(l,r,b,t,n,f){
  return [2*n/(r-l),0,0,0,0,2*n/(t-b),0,0,(r+l)/(r-l),(t+b)/(t-b),-(f+n)/(f-n),-1,0,0,-2*f*n/(f-n),0];
}
// Perspective for a canvas of cw x ch CSS pixels in which the camera's nominal
// view (vertical half-angle tangent `tan`) fills the rectangle `win`. With
// `win` the whole canvas this is an ordinary centred perspective; a smaller or
// offset window is how the scene grows out of the room panel and how the
// helmet screen lands on the game view.
export function windowProjection(cw,ch,win,tan,near,far){
  const k=win.h/2/tan,cx=win.x+win.w/2,cy=win.y+win.h/2;
  return frustum(-cx/k*near,(cw-cx)/k*near,(cy-ch)/k*near,cy/k*near,near,far);
}
// CSS pixel position of a world point, for tests and checks.
export function projectToCanvas(viewProjection,p,cw,ch){
  const m=viewProjection,x=m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12],y=m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13],w=m[3]*p[0]+m[7]*p[1]+m[11]*p[2]+m[15];
  return [(x/w+1)/2*cw,(1-y/w)/2*ch,w];
}

// Pods stand in a shallow arc, each turned toward the room camera.
export const POD_LAYOUT=[[-3.45,-.55],[-1.15,0],[1.15,0],[3.45,-.55]].map(([x,z],i)=>({node:i+1,position:[x,0,z],angle:Math.atan2(-x,9.5-z)}));
export function podMatrix(node){const pod=POD_LAYOUT[node-1];return multiply(translation(pod.position),rotationY(pod.angle));}
export const podPoint=(node,local)=>transformPoint(podMatrix(node),local);

// Camera poses: eye, target, the view window and its half-angle tangent.
export function overviewPose(win,sway=0){
  const aspect=win.w/win.h,D=Math.max(4.7/(TAN*aspect)+.9,1.3/TAN+.9,6);
  return {eye:[sway,.78+D*.17,D-.2],target:[0,.78,-.2],tan:TAN,win};
}
// Far enough that a sphere round the whole pod fits the narrower field of view,
// from the outer side of the row so no neighbour stands in the foreground.
export function focusPose(node,win,orbit=0){
  const half=Math.min(Math.atan(TAN),Math.atan(TAN*win.w/win.h)),D=1.36/Math.sin(half),az=(node<=2?-.3:.3)+orbit,el=.36;
  return {eye:podPoint(node,[D*Math.sin(az)*Math.cos(el),.88+D*Math.sin(el),D*Math.cos(az)*Math.cos(el)]),target:podPoint(node,[0,.88,0]),tan:TAN,win};
}
export const HELMET_FRAME=rotationY(Math.PI);
export const helmetToPod=p=>transformPoint(HELMET_FRAME,p);
export const helmetPoint=(node,p)=>podPoint(node,helmetToPod(p));
// Level with the headset on the outer side of the row, on the way round to its back.
export function swingPose(node,win){const s=node<=2?-1:1;return {eye:podPoint(node,[s*1.05,1.74,-.05]),target:podPoint(node,[0,1.64,0]),tan:TAN,win};}
// Behind the headset, looking through the open back of the head shell at the screens.
export function behindPose(node,win){return {eye:helmetPoint(node,[0,1.655,.95]),target:helmetPoint(node,SCREEN_CENTER),tan:TAN,win};}
// Inside the head shell: both eye screens side by side across the game view.
export function pairPose(node,win){return {eye:helmetPoint(node,add(SCREEN_CENTER,[0,0,PAIR_DISTANCE])),target:helmetPoint(node,SCREEN_CENTER),tan:TAN,win,merge:0};}
// Inside the visor: the two images have merged into one screen that exactly fills `win`, the game view.
export function insidePose(node,win){return {eye:helmetPoint(node,add(SCREEN_CENTER,[0,0,SCREEN_DISTANCE])),target:helmetPoint(node,SCREEN_CENTER),tan:TAN,win,merge:1};}
// Corners of the merged screen (offset 0) or of one eye's screen (offset -EYE_SEP/2 or +EYE_SEP/2):
// top left, top right, bottom right, bottom left as the camera inside sees them.
export function screenCorners(node,offset=0){
  const [x,y,z]=SCREEN_CENTER,w=SCREEN_W/2,h=SCREEN_H/2;
  return [[x+offset-w,y+h,z],[x+offset+w,y+h,z],[x+offset+w,y-h,z],[x+offset-w,y-h,z]].map(p=>helmetPoint(node,p));
}

// Smoothstep: gentle at both ends without a slow start on the longer flights.
export const ease=t=>t*t*(3-2*t);
const catmull=(p0,p1,p2,p3,t)=>p1.map((_,i)=>.5*(2*p1[i]+(p2[i]-p0[i])*t+(2*p0[i]-5*p1[i]+4*p2[i]-p3[i])*t*t+(3*p1[i]-p0[i]-3*p2[i]+p3[i])*t*t*t));
// A smooth path through poses: eye and target on Catmull-Rom curves, the window,
// angle and merge of the eye screens straight. `weights` gives each segment's share of the time.
export function chainPose(poses,weights,e){
  if(poses.length===1||e>=1)return poses[poses.length-1];
  const total=weights.reduce((a,b)=>a+b,0)||1;let x=Math.max(0,e)*total,i=0;
  while(i<weights.length-1&&x>weights[i]){x-=weights[i];i++;}
  const t=weights[i]?Math.min(1,x/weights[i]):1,p=k=>poses[Math.max(0,Math.min(poses.length-1,k))];
  return {eye:catmull(p(i-1).eye,p(i).eye,p(i+1).eye,p(i+2).eye,t),target:catmull(p(i-1).target,p(i).target,p(i+1).target,p(i+2).target,t),
    tan:mix(p(i).tan,p(i+1).tan,t),win:lerpRect(p(i).win,p(i+1).win,t),merge:mix(p(i).merge??0,p(i+1).merge??0,t)};
}

// Indexed triangle meshes. Each triangle is wound so that its face points the
// same way as its vertex normals: outward faces are front faces, and the
// inside of the open headset shell renders as back faces.
export class MeshBuilder{
  constructor(){this.positions=[];this.normals=[];this.uvs=[];this.indices=[];}
  get count(){return this.positions.length/3;}
  vertex(p,n,uv=[0,0]){this.positions.push(...p);this.normals.push(...n);this.uvs.push(...uv);return this.count-1;}
  triangle(a,b,c){
    const P=i=>this.positions.slice(i*3,i*3+3),N=i=>this.normals.slice(i*3,i*3+3);
    const g=cross(sub(P(b),P(a)),sub(P(c),P(a)));
    if(length(g)<1e-12)return;
    if(dot(g,add(add(N(a),N(b)),N(c)))<0)this.indices.push(a,c,b);else this.indices.push(a,b,c);
  }
  quad(a,b,c,d){this.triangle(a,b,c);this.triangle(a,c,d);}
  transform(from,m){
    const P=this.positions,N=this.normals;
    for(let i=from*3;i<P.length;i+=3){
      const p=transformPoint(m,[P[i],P[i+1],P[i+2]]),n=normalize(transformDirection(m,[N[i],N[i+1],N[i+2]]));
      for(let k=0;k<3;k++){P[i+k]=p[k];N[i+k]=n[k];}
    }
  }
}
export function cylinder(b,{r0,r1=r0,h,y0=0,seg=32,caps=true,arc=[0,2*Math.PI]},m=IDENTITY){
  const start=b.count,slope=(r0-r1)/h,ring=[];
  for(let i=0;i<=seg;i++){
    const a=arc[0]+(arc[1]-arc[0])*i/seg,c=Math.cos(a),s=Math.sin(a),n=normalize([c,slope,s]);
    ring.push([b.vertex([r0*c,y0,r0*s],n),b.vertex([r1*c,y0+h,r1*s],n),c,s]);
  }
  for(let i=0;i<seg;i++)b.quad(ring[i][0],ring[i+1][0],ring[i+1][1],ring[i][1]);
  if(caps)for(const [y,r,ny] of [[y0,r0,-1],[y0+h,r1,1]]){
    const centre=b.vertex([0,y,0],[0,ny,0]),edge=ring.map(([,,c,s])=>b.vertex([r*c,y,r*s],[0,ny,0]));
    for(let i=0;i<seg;i++)b.triangle(centre,edge[i],edge[i+1]);
  }
  b.transform(start,m);
}
export function torus(b,{R,r,seg=48,tube=12,arc=[0,2*Math.PI]},m=IDENTITY){
  const start=b.count,grid=[];
  for(let i=0;i<=seg;i++){
    const u=arc[0]+(arc[1]-arc[0])*i/seg,row=[];
    for(let j=0;j<=tube;j++){const v=2*Math.PI*j/tube,n=[Math.cos(v)*Math.cos(u),Math.sin(v),Math.cos(v)*Math.sin(u)];row.push(b.vertex([(R+r*Math.cos(v))*Math.cos(u),r*Math.sin(v),(R+r*Math.cos(v))*Math.sin(u)],n));}
    grid.push(row);
  }
  for(let i=0;i<seg;i++)for(let j=0;j<tube;j++)b.quad(grid[i][j],grid[i+1][j],grid[i+1][j+1],grid[i][j+1]);
  b.transform(start,m);
}
export function box(b,{size:[w,h,d],center:[x,y,z]},m=IDENTITY){
  const start=b.count,hx=w/2,hy=h/2,hz=d/2;
  for(const [axis,sign] of [[0,1],[0,-1],[1,1],[1,-1],[2,1],[2,-1]]){
    const n=[0,0,0];n[axis]=sign;const u=(axis+1)%3,v=(axis+2)%3,half=[hx,hy,hz],ids=[];
    for(const [su,sv] of [[-1,-1],[1,-1],[1,1],[-1,1]]){const p=[0,0,0];p[axis]=sign*half[axis];p[u]=su*half[u];p[v]=sv*half[v];ids.push(b.vertex([p[0]+x,p[1]+y,p[2]+z],n));}
    b.quad(...ids);
  }
  b.transform(start,m);
}
// Ellipsoid shell around the +z axis, open within `opening` of that axis.
// `select` gets each quad's centre (after `m`) and direction and keeps the
// quads it accepts, so the shell can be cut and split between materials.
export function shell(b,{radii:[rx,ry,rz],opening,seg=40,rings=22,select=()=>true},m=IDENTITY){
  const start=b.count,grid=[],dir=(a,c)=>[Math.sin(a)*Math.cos(c),Math.sin(a)*Math.sin(c),Math.cos(a)];
  for(let i=0;i<=rings;i++){
    const a=opening+(Math.PI-opening)*i/rings,row=[];
    for(let j=0;j<=seg;j++){const d=dir(a,2*Math.PI*j/seg);row.push(b.vertex([rx*d[0],ry*d[1],rz*d[2]],normalize([d[0]/rx,d[1]/ry,d[2]/rz])));}
    grid.push(row);
  }
  for(let i=0;i<rings;i++)for(let j=0;j<seg;j++){
    const d=dir(opening+(Math.PI-opening)*(i+.5)/rings,2*Math.PI*(j+.5)/seg);
    if(!select(transformPoint(m,[rx*d[0],ry*d[1],rz*d[2]]),d))continue;
    b.quad(grid[i][j],grid[i+1][j],grid[i+1][j+1],grid[i][j+1]);
  }
  b.transform(start,m);
}
// A tube through rounded-rectangle sections [z, top, bottom, width], listed
// back to front: open at the back and closed by a flat cap at the front.
// Each corner is `steps` facets and each straight side `edge` facets.
// `select` gets each face's centre and keeps the faces it accepts.
export function loft(b,{sections,corner=.05,steps=4,edge=1,select=()=>true},m=IDENTITY){
  const start=b.count,K=4*(steps+edge);
  const rings=sections.map(([z,top,bottom,width])=>{
    const h=(top-bottom)/2,w=width/2,yc=(top+bottom)/2,r=Math.min(corner,h*.9,w*.9),ring=[];
    const corners=[[1,1,0],[-1,1,.5],[-1,-1,1],[1,-1,1.5]];
    corners.forEach(([sx,sy,a0],c)=>{
      for(let k=0;k<=steps;k++){const a=(a0+.5*k/steps)*Math.PI;ring.push({p:[sx*(w-r)+r*Math.cos(a),yc+sy*(h-r)+r*Math.sin(a),z],out:[Math.cos(a),Math.sin(a),0]});}
      // `edge` - 1 more points along the straight side to the next corner.
      const last=ring[ring.length-1],[nx,ny,na]=corners[(c+1)%4],a=na*Math.PI,next=[nx*(w-r)+r*Math.cos(a),yc+ny*(h-r)+r*Math.sin(a),z];
      for(let k=1;k<edge;k++)ring.push({p:last.p.map((v,i)=>v+(next[i]-v)*k/edge),out:last.out});
    });
    return ring;
  }),n=rings.length;
  const ids=rings.map((ring,i)=>ring.map((v,j)=>{
    const along=sub(rings[Math.min(n-1,i+1)][j].p,rings[Math.max(0,i-1)][j].p),round=sub(ring[(j+1)%K].p,ring[(j+K-1)%K].p);
    let normal=normalize(cross(round,along));if(dot(normal,v.out)<0)normal=scale(normal,-1);
    return b.vertex(v.p,normal);
  }));
  const centre=(...ps)=>scale(ps.reduce(add,[0,0,0]),1/ps.length);
  for(let i=0;i<n-1;i++)for(let j=0;j<K;j++){
    const k=(j+1)%K;
    if(select(centre(rings[i][j].p,rings[i][k].p,rings[i+1][j].p,rings[i+1][k].p)))b.quad(ids[i][j],ids[i][k],ids[i+1][k],ids[i+1][j]);
  }
  const front=rings[n-1],[z,top,bottom]=sections[n-1],c=[0,(top+bottom)/2,z],cap=b.vertex(c,[0,0,-1]),rim=front.map(v=>b.vertex(v.p,[0,0,-1]));
  for(let j=0;j<K;j++)if(select(centre(c,front[j].p,front[(j+1)%K].p)))b.triangle(cap,rim[j],rim[(j+1)%K]);
  b.transform(start,m);
}
// A round tube along `points`; with `ribs` every other ring is that much
// thicker, for the corrugated cable conduit.
export function tube(b,{points,radius,sides=8,ribs=0},m=IDENTITY){
  const start=b.count,rings=[];
  for(let i=0;i<points.length;i++){
    const t=normalize(sub(points[Math.min(i+1,points.length-1)],points[Math.max(i-1,0)])),n=normalize(Math.abs(t[1])>.95?cross(t,[1,0,0]):cross(t,[0,1,0])),bn=cross(t,n),row=[],r=radius*(1+(i%2?ribs:0));
    for(let j=0;j<=sides;j++){const a=2*Math.PI*j/sides,d=add(scale(n,Math.cos(a)),scale(bn,Math.sin(a)));row.push(b.vertex(add(points[i],scale(d,r)),d));}
    rings.push(row);
  }
  for(let i=0;i<rings.length-1;i++)for(let j=0;j<sides;j++)b.quad(rings[i][j],rings[i+1][j],rings[i+1][j+1],rings[i][j+1]);
  b.transform(start,m);
}
const bezier=(p0,p1,p2,n)=>Array.from({length:n+1},(_,i)=>{const t=i/n;return add(add(scale(p0,(1-t)**2),scale(p1,2*t*(1-t))),scale(p2,t*t));});

// One pod, after the photographed 1000CS: a round base with a tread plate,
// a waist-high ring on three leaning legs and a tall front column, the
// headset with its cables, and the hand controller resting on the ring.
// Accent parts take the pod's colour: the ring's outer band, the column's
// stripe, and the headset's visor cap and forehead pad.
export function buildPod(){
  const body=new MeshBuilder(),accent=new MeshBuilder(),plate=new MeshBuilder(),inner=new MeshBuilder(),screen=new MeshBuilder();
  cylinder(body,{r0:1,h:.14,seg:48});
  torus(body,{R:.95,r:.055,seg:48,tube:10},translation([0,.14,0]));
  cylinder(plate,{r0:.86,h:.012,y0:.14,seg:48});
  torus(body,{R:.66,r:.075,seg:56,tube:12},translation([0,1.02,0]));
  cylinder(accent,{r0:.742,h:.07,y0:.985,seg:56,caps:false});
  for(const a of [Math.PI*.62,Math.PI,Math.PI*1.38]){
    const from=[Math.sin(a)*.88,.14,Math.cos(a)*.88],to=[Math.sin(a)*.7,.99,Math.cos(a)*.7];
    cylinder(body,{r0:.085,r1:.06,h:length(sub(to,from)),seg:16},alignY(from,to));
  }
  box(body,{size:[.44,.92,.26],center:[0,.6,.78]});
  cylinder(body,{r0:.22,h:.26,seg:24,arc:[0,Math.PI]},multiply(translation([0,1.06,.91]),rotationX(-Math.PI/2)));
  box(accent,{size:[.075,.62,.012],center:[0,.58,.916]});
  const grip=alignY([.6,1.095,.23],[.58,1.2,.2]);
  box(body,{size:[.045,.13,.055],center:[0,.065,0]},grip);
  box(body,{size:[.05,.04,.09],center:[0,.14,.03]},grip);
  buildVisette({body,accent,plate,inner,screen});
  return {body,accent,plate,inner,screen};
}

// The Visette headset of the 1000 series, after photographs of the 1000CS:
// a head shell open at the back and below; a long visor box over the eyes
// whose top front is a coloured cap with ribs at its rear edge; a grey vent
// band with slots across the visor's front; the optics housing sloping back
// toward the face; tall ear panels with buttons; a knob on the crown; a loop
// handle round the back; two corrugated cables down to the ring. Built in
// headset coordinates and turned by HELMET_FRAME.
function buildVisette(parts){
  const starts=Object.fromEntries(Object.entries(parts).map(([k,b])=>[k,b.count]));
  const {body,accent,plate,inner,screen}=parts;
  // The face below the visor is open, and so is the shell where the visor joins it.
  const head=multiply(translation(HEAD.center),rotationX(HEAD.tilt));
  shell(body,{radii:HEAD.radii,opening:HEAD.opening,seg:36,rings:18,select:p=>!(p[2]<-.01&&p[1]<1.722)},head);
  // The cap covers the visor's top and sides down to the vent band, from just ahead of the ribs.
  const capEdge=-.115,cap=p=>p[2]<capEdge&&p[1]>1.648;
  const zs=[...new Set([...VISOR.flatMap(([z],i)=>i?[0,1,2].map(k=>VISOR[i-1][0]+(z-VISOR[i-1][0])*k/3):[]),VISOR[VISOR.length-1][0],capEdge])].sort((a,b)=>b-a);
  const sections=zs.map(z=>{const i=Math.max(1,VISOR.findIndex(([zz])=>zz<=z)),[z0,...a]=VISOR[i-1],[z1,...c]=VISOR[i],f=(z-z0)/(z1-z0);return [z,...a.map((v,k)=>v+(c[k]-v)*f)];});
  loft(body,{sections,edge:4,select:p=>!cap(p)});
  loft(accent,{sections,edge:4,select:cap});
  for(const z of [-.122,-.134,-.146]){const [,top]=sections.find(([zz])=>zz<=z);box(body,{size:[.2,.006,.006],center:[0,top+.002,z]});}
  box(plate,{size:[.2,.032,.006],center:[0,1.637,-.2648]});
  for(let k=0;k<6;k++)box(body,{size:[.008,.022,.004],center:[-.075+.03*k,1.637,-.2685]});
  box(accent,{size:[.15,.02,.03],center:[0,1.746,0]});
  for(const s of [-1,1]){
    const ear=multiply(translation([s*.175,1.585,.03]),rotationX(.2));
    box(body,{size:[.04,.17,.15],center:[0,0,0]},ear);
    for(let k=0;k<3;k++)box(plate,{size:[.006,.014,.02],center:[s*.022,-.03,-.04+.035*k]},ear);
  }
  cylinder(body,{r0:.022,h:.045,y0:1.755,seg:16},translation([0,0,.06]));
  tube(body,{points:Array.from({length:25},(_,i)=>{const a=-Math.PI/2+Math.PI*i/24;return [.165*Math.sin(a),1.65+.07*Math.cos(a),.03+.25*Math.cos(a)];}),radius:.016,sides:8});
  for(const points of [bezier([.165,1.53,.09],[.2,1.3,.4],[.227,1.095,.62],36),bezier([.18,1.56,.1],[.3,1.33,.33],[.345,1.095,.56],36)])
    tube(body,{points,radius:.012,sides:7,ribs:.25});
  // Behind the eye screens: a dark panel across the visor.
  box(inner,{size:[.24,.12,.004],center:[0,1.627,-.176]});
  // One quad spans both eye screens; its texture coordinates are positions in
  // screen widths and heights from the centre, and the screen shader cuts out
  // the two images and slides them together as they merge.
  const [x,y,z]=SCREEN_CENTER,w=EYE_SEP/2+SCREEN_W/2,h=SCREEN_H/2,u=w/SCREEN_W,n=[0,0,1];
  screen.quad(screen.vertex([x-w,y-h,z],n,[-u,-.5]),screen.vertex([x+w,y-h,z],n,[u,-.5]),screen.vertex([x+w,y+h,z],n,[u,.5]),screen.vertex([x-w,y+h,z],n,[-u,.5]));
  for(const [k,b] of Object.entries(parts))b.transform(starts[k],HELMET_FRAME);
}
