// The four Virtuality 1000CS pods of the multiplayer room: geometry, layout
// and camera poses for the 3-D lobby view. Plain math with no WebGL, so tests
// can check that the headset's screens land exactly on the game view.
//
// Units are metres and y is up. Each pod's entrance (the step) faces +z,
// toward the room camera, and so does the headset worn at head height. The
// headset is modelled in its own coordinates, looking along -z, and turned to
// face the room by HELMET_FRAME. The camera enters it from behind, through the
// open back of the head shell, and looks along the visor at its two screens.

export const GAME_ASPECT=416/280;
export const TAN=Math.tan(20*Math.PI/180); // vertical half-angle tangent of the room camera
// Headset coordinates: about 1.3 times life size so it reads at room-view distance.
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
export const POD_LAYOUT=[[-2.94,-.44],[-.98,0],[.98,0],[2.94,-.44]].map(([x,z],i)=>({node:i+1,position:[x,0,z],angle:Math.atan2(-x,7.5-z)}));
export function podMatrix(node){const pod=POD_LAYOUT[node-1];return multiply(translation(pod.position),rotationY(pod.angle));}
export const podPoint=(node,local)=>transformPoint(podMatrix(node),local);

// Camera poses: eye, target, the view window and its half-angle tangent.
export function overviewPose(win,sway=0){
  const aspect=win.w/win.h,D=Math.max(3.92/(TAN*aspect)+.65,1.3/TAN+.9,5.1);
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
// Join successive closed contours. Average unit tangents, so that a narrow
// bevel next to a long side still catches the light. Rows run along the
// object, columns around it. A repeated end row closes a hollow moulding.
function skin(b,rows,closed=false){
  const tangent=(a,p,c)=>normalize(add(normalize(sub(p,a)),normalize(sub(c,p))));
  const last=rows.length-1,K=rows[0].length;
  const ids=rows.map((row,i)=>row.map((p,j)=>{
    const across=tangent(row[(j+K-1)%K],p,row[(j+1)%K]);
    const along=tangent(rows[i?i-1:closed?last-1:0][j],p,rows[i<last?i+1:closed?1:last][j]);
    return b.vertex(p,normalize(cross(across,along)));
  }));
  for(let i=0;i<last;i++)for(let j=0;j<K;j++){
    const k=(j+1)%K;
    b.quad(ids[i][j],ids[i][k],ids[i+1][k],ids[i+1][j]);
  }
}

// Rounded rectangular cross-sections [z, centre y, width, height, corner radius].
// Optional mapping bends the moulding around the waist rail or up a pillar.
function mould(b,sections,map=p=>p,{steps=4,open=false}={}){
  const rows=sections.map(([z,y,w,h,radius])=>{
    const r=Math.min(radius,w*.49,h*.49);
    const row=[];
    for(let c=0;c<4;c++)for(let i=0;i<=steps;i++){
      const a=(c+i/steps)*Math.PI/2;
      row.push(map([(c===0||c===3?1:-1)*(w/2-r)+r*Math.cos(a),
        y+(c<2?1:-1)*(h/2-r)+r*Math.sin(a),z]));
    }
    return row;
  });
  skin(b,rows);
  for(const i of open?[0]:[0,rows.length-1]){
    const [z,y]=sections[i],centre=map([0,y,z]),row=rows[i];
    const n=normalize(sub(centre,map([0,y,z+(i?-.001:.001)])));
    const m=b.vertex(centre,n),edge=row.map(p=>b.vertex(p,n));
    edge.forEach((v,j)=>b.triangle(m,v,edge[(j+1)%edge.length]));
  }
}

function block(b,[x,y,z],[w,h,d],r,m=IDENTITY){
  const e=Math.min(r*.55,d*.35);
  mould(b,[[-d/2,0,w-e,h-e,r-e/2],[-d/2+e,0,w,h,r],
    [d/2-e,0,w,h,r],[d/2,0,w-e,h-e,r-e/2]],
    p=>transformPoint(m,add(p,[x,y,z])),{steps:3});
}

const polar=(a,r,y)=>[Math.sin(a)*r,y,Math.cos(a)*r];
const turn=([x,y,z])=>[x,z,-y];
const range=(n,f)=>Array.from({length:n},(_,i)=>f(i/n,i));
function lathe(b,profile,map=p=>p,segments=64){
  skin(b,[...profile,profile[0]].map(([r,y])=>range(segments,t=>map(polar(t*2*Math.PI,r,y)))),true);
}

// Keep the tube frame continuous through vertical tangents and tight bends.
function tube(b,points,radius,sides=8,ribs=0){
  let axis;
  const rows=points.map((p,i)=>{
    const t=normalize(sub(points[Math.min(i+1,points.length-1)],points[Math.max(i-1,0)]));
    axis=normalize(cross(t,axis?cross(axis,t):Math.abs(t[1])>.95?[1,0,0]:[0,1,0]));
    const other=cross(t,axis),r=radius*(i%2?1+ribs:1);
    return range(sides,u=>add(p,add(scale(axis,r*Math.cos(u*2*Math.PI)),scale(other,r*Math.sin(u*2*Math.PI)))));
  });
  // Offset alternating rows to give each corrugation a steeper flank.
  if(ribs){
    for(let i=1;i<rows.length-1;i+=2){
      const crest=rows[i],next=rows[i+1];
      rows[i]=crest.map((p,j)=>lerp3(p,next[j],.34));
    }
  }
  skin(b,rows);
}
function curve(points,steps){
  const p=i=>points[Math.max(0,Math.min(points.length-1,i))];
  return [...points.slice(1).flatMap((_,i)=>range(steps,t=>catmull(p(i-1),p(i),p(i+1),p(i+2),t))),points.at(-1)];
}

// Atlas rows, from the top: recessed wordmark, upright pillar graphics,
// side panel graphics and warning. Each patch follows the plastic beneath it.
function label(b,band,cols,rows,point){
  for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
    const u=j/cols,v=i/rows,p=point(u,v);
    const n=normalize(cross(sub(point(u+.001,v),p),sub(p,point(u,v+.001))));
    // Turn the tall CYBER panel sideways in the atlas. Matching texel
    // density on both axes keeps the fine outlines intact in the mipmaps.
    const uv=band===1?[1-v,(band+u)/4]:band===3?[.375+.25*u,(band+v)/4]:[u,(band+v)/4];
    const k=b.vertex(p,n,uv);
    if(i&&j)b.quad(k-cols-2,k-cols-1,k,k-1);
  }
}

function buildBase({body,inner,tread,plate,print}){
  // Recessed plinth, five horizontal cooling louvres and the projecting lip.
  cylinder(inner,{r0:.544,r1:.56,h:.226,seg:64});
  lathe(body,[[.51,0],[.537,0],[.55,.012],[.558,.068],[.55,.074],[.51,.074]]);
  for(let i=0;i<5;i++){
    const y=.074+.026*i,r=.564+.003*i;
    lathe(body,[[.54,y],[r,y],[r+.004,y+.005],[r+.003,y+.012],[.54,y+.018]]);
  }
  // The coaming rises at the rear and scoops down over the front threshold.
  const rise=a=>.105*(1-Math.cos(a))+.096*ease(Math.min(1,Math.max(0,(Math.abs(a)-.24)/.19)));
  const rim=[[.48,.21,0],[.567,.197,0],[.598,.212,0],[.617,.244,0],[.62,.281,.1],
    [.609,.31,.75],[.588,.321,1],[.575,.324,1],[.52,.324,1],[.504,.313,.95],[.504,.296,0],[.48,.28,0]];
  skin(body,[...rim,rim[0]].map(([r,y,k])=>range(96,t=>{
    const a=(2*t-1)*Math.PI;
    return polar(a,r,y+rise(a)*k);
  })),true);
  cylinder(inner,{r0:.508,y0:.272,h:.035,seg:64});
  cylinder(tread,{r0:.492,y0:.298,h:.013,seg:64});
  for(const s of [-1,1]){
    cylinder(plate,{r0:.023,h:.003,y0:.311,seg:12},translation([s*.32,0,.28]));
    cylinder(inner,{r0:.011,h:.004,y0:.311,seg:10},translation([s*.32,0,.28]));
    label(print,2,22,4,(u,v)=>polar(s*1.62+(u-.5)*.9,.621-.004*(1-v),.386-v*.103));
  }
  // Brushed sill and a separate shallow oval tread in front of the entrance.
  block(plate,[0,.326,.555],[.342,.015,.116],.007);
  const step=([x,y,z])=>[x,y,.596+z*.69];
  lathe(body,[[.32,.005],[.372,.005],[.38,.018],[.38,.066],[.401,.089],[.405,.116],
    [.397,.139],[.38,.154],[.356,.157],[.35,.143],[.32,.14]],step,48);
  const start=tread.count;
  cylinder(tread,{r0:.359,y0:.122,h:.035,seg:48});
  for(let i=start*3;i<tread.positions.length;i+=3){
    tread.positions[i+2]=.596+.69*tread.positions[i+2];
    const [x,y,z]=tread.normals.slice(i,i+3);
    const n=normalize([x,y,z/.69]);
    for(let k=0;k<3;k++)tread.normals[i+k]=n[k];
  }
}

function buildPillars({body,inner,plate,print}){
  // Two bowed cheeks straddle the entrance. The third carries the harness.
  // y, centre radius, width, depth, corner radius
  const profile=[[0,.554,.318,.197,.06],[.018,.554,.333,.213,.064],
    [.19,.573,.35,.235,.071],[.48,.587,.368,.257,.08],[.74,.58,.349,.243,.073],
    [.965,.562,.31,.208,.058],[1.048,.55,.287,.188,.052]];
  const crown=[[1.062,.548,.285,.186,.053],[1.147,.542,.268,.177,.055],
    [1.183,.541,.246,.162,.056],[1.215,.54,.199,.141,.054],
    [1.239,.537,.123,.107,.044],[1.246,.535,.058,.072,.026]];
  for(const a of [-.94,.94,Math.PI]){
    const m=rotationY(a),at=p=>transformPoint(m,p);
    const moulding=sections=>mould(body,sections.map(([y,r,w,d,c])=>[y,-r,w,d,c]),p=>at(turn(p)));
    moulding(profile);
    for(let i=0;i<3;i++){
      const y=1.044+.028*i,r=.55-.002*i,w=.287-.004*i;
      moulding([[y,r,w-.008,.177,.05],[y+.007,r,w+.005,.193,.05],
        [y+.016,r,w+.005,.193,.05],[y+.026,r,w-.008,.177,.05]]);
    }
    moulding(crown);
    // Interpolate the front of the ABS along the same section boundaries.
    const face=(sections,y)=>{
      const i=Math.max(1,sections.findIndex(row=>row[0]>=y));
      const [y0,r0,,d0]=sections[i-1],[y1,r1,,d1]=sections[i];
      return mix(r0+d0/2,r1+d1/2,(y-y0)/(y1-y0));
    };
    label(print,1,2,44,(u,v)=>{
      const y=1.012-.862*v;
      return at([.139*(u-.5),y,face(profile,y)+.0016]);
    });
    label(print,3,2,10,(u,v)=>{
      const y=1.211-.082*v;
      return at([.086*(u-.5),y,face(crown,y)+.0016]);
    });
    if(a===Math.PI){
      block(inner,[0,.89,.436],[.26,.38,.098],.045,m);
      block(body,[0,.91,.39],[.223,.303,.057],.026,m);
      for(const s of [-1,1]){
        block(plate,[s*.043,.708,.414],[.067,.036,.024],.006,m);
        // The hanging webbing folds back onto the rear harness.
        mould(inner,[[.55,-.36,.055,.014,.005],[.64,-.318,.056,.012,.005],
          [.805,-.327,.056,.012,.005],[.99,-.358,.056,.012,.005],[1.063,-.421,.056,.017,.006]],
          p=>at(add(turn(p),[s*.087,0,0])));
        block(body,[s*.087,.755,.32],[.067,.042,.024],.006,m);
      }
      for(const y of [.8,1.165]){
        cylinder(inner,{r0:.087,h:.029,seg:32},alignY(at([0,y,.672]),at([0,y,.71])));
        cylinder(body,{r0:.064,h:.008,seg:24},alignY(at([0,y,.7]),at([0,y,.71])));
      }
    }
  }
}

function buildRail({body,accent,inner,print}){
  lathe(body,[[.455,1.128],[.479,1.115],[.542,1.115],[.568,1.128],[.58,1.159],
    [.58,1.236],[.568,1.261],[.55,1.276],[.482,1.276],[.459,1.264],[.45,1.24],[.45,1.16]]);
  lathe(inner,[[.455,1.112],[.54,1.112],[.548,1.118],[.462,1.122]]);
  for(let i=0;i<8;i++){
    const centre=(i+.5)*Math.PI/4;
    for(const outside of [true,false]){
      const s=outside?1:-1,r=outside?.574:.455,w=outside?.378:.307;
      const pad=([x,y,z])=>polar(centre+s*z/r,r+s*y,1.198+x);
      // Rounded pad ends with three moulded flutes on each side of the name.
      const section=(z,d)=>[z,0,.078,d,.015];
      const end=[section(-w/2,.024),section(-w/2+.006,.041),section(-w/2+.019,.048)];
      for(const f of [.29,.26,.23])end.push(section(-f*w-.004,.048),section(-f*w,.038),section(-f*w+.004,.048));
      const sections=[...end,section(-.1*w,.048),section(0,.048),section(.1*w,.048),
        ...end.slice().reverse().map(([z,...rest])=>[-z,...rest])];
      mould(accent,sections,pad,{steps:2});
      // The logo occupies a 4:1 atlas strip, including its clear margins.
      const width=w*.43;
      label(print,0,10,1,(u,v)=>pad([(.5-v)*width/4,.025,(u-.5)*width]));
    }
  }
}

// The space joystick has a hollow, forward-swept knuckle guard. The two
// controls sit on opposite sides of the grip, with a coiled lead at its heel.
function buildJoystick({body,accent,inner,red,plate}){
  const m=multiply(translation([.29,1.415,.324]),rotationY(-.48));
  const at=p=>transformPoint(m,p),upright=p=>at(turn(p));
  const handle=[[-.115,0,.042,.055,.018],[-.105,0,.06,.08,.024],
    [-.081,0,.067,.089,.027],[-.057,.012,.055,.064,.023],
    [.035,.026,.046,.052,.021],[.062,.023,.054,.062,.022],
    [.077,.014,.059,.073,.023],[.088,.012,.048,.06,.021]];
  mould(inner,curve(handle,3),upright);
  const guard=[[-.092,-.024,.057,.042,.014],[-.064,-.047,.054,.04,.014],
    [.025,-.099,.048,.035,.014],[.045,-.104,.05,.035,.015],
    [.063,-.101,.052,.038,.016],[.073,-.093,.053,.045,.018],
    [.079,-.058,.055,.104,.02],[.085,-.048,.055,.115,.021],
    [.095,-.046,.051,.105,.02],[.101,-.044,.037,.088,.016]];
  mould(body,curve(guard,3),upright);
  const pad=multiply(m,rotationX(.52));
  block(accent,[0,.031,.085],[.054,.133,.029],.013,pad);
  for(let i=0;i<4;i++)block(inner,[0,-.018+i*.012,.1],[.05,.003,.003],.001,pad);
  block(body,[0,.085,-.02],[.049,.014,.044],.006,m);
  block(red,[0,.096,-.023],[.033,.018,.032],.006,m);
  block(red,[0,.038,.009],[.028,.035,.016],.006,m);
  for(const s of [-1,1])cylinder(plate,{r0:.006,h:.003,seg:10},alignY(at([s*.032,-.085,.003]),at([s*.04,-.085,.003])));
  const lead=curve([at([0,-.11,0]),[.219,1.213,.232],[.144,1.052,.161],[.183,.79,-.151],[.08,.84,-.387]],16);
  tube(inner,lead,.006,8,.32);
  tube(inner,lead.slice(0,10),.011,10,.22);
}

function buildVisette({body,accent,inner,plate,print,screen}){
  // Headset coordinates, looking down -z. Keep the rear clear of the
  // camera path, including the aperture through the padded crown strap.
  const head=HELMET_FRAME,at=helmetToPod;
  mould(body,[[-.253,1.644,.274,.081,.02],[-.242,1.641,.301,.101,.026],
    [-.201,1.632,.316,.137,.033],[-.127,1.625,.318,.177,.041],
    [-.065,1.631,.32,.18,.041],[-.014,1.65,.309,.155,.038],[.034,1.652,.292,.154,.035]],at,{steps:6,open:true});
  // The bumper wraps down the sides of the optical housing. It has a
  // gently crowned face, a dark reveal above and a ribbed grey band below.
  mould(accent,[[-.269,1.662,.272,.065,.011],[-.266,1.662,.304,.076,.015],
    [-.254,1.662,.329,.084,.019],[-.225,1.662,.337,.087,.02],[-.219,1.662,.33,.08,.017]],at);
  label(print,0,1,1,(u,v)=>at([(.5-u)*.255,1.662+(.5-v)*.255/4,-.2696]));
  block(inner,[0,1.612,-.25],[.284,.016,.018],.006,head);
  mould(body,[[-.254,1.708,.264,.012,.005],[-.201,1.714,.281,.02,.009],
    [-.12,1.719,.271,.024,.011],[-.047,1.723,.232,.024,.011],[.024,1.726,.135,.017,.008]],at);
  mould(inner,[[-.221,1.721,.171,.006,.002],[-.16,1.73,.187,.008,.003],
    [-.087,1.735,.162,.007,.003],[-.046,1.736,.128,.006,.002]],at);
  // Centre adjuster underneath the optics.
  cylinder(inner,{r0:.012,r1:.009,h:.025,seg:16},alignY(at([0,1.588,-.224]),at([0,1.562,-.22])));
  cylinder(plate,{r0:.009,h:.005,seg:16},translation(at([0,1.56,-.22])));
  // A curved bridge over an open head band.
  const arch=(b,y,r,w,d)=>tube(b,range(33,(_,i)=>{
    const a=Math.PI*i/32;
    return at([r*Math.cos(a),y+w*Math.sin(a),d]);
  }),.016,12);
  arch(body,1.651,.132,.112,.04);
  arch(inner,1.641,.117,.097,.04);
  arch(accent,1.651,.111,.091,.039);
  cylinder(inner,{r0:.033,h:.015,y0:1.767,seg:32},multiply(head,translation([0,0,.04])));
  cylinder(body,{r0:.026,h:.02,y0:1.781,seg:32},multiply(head,translation([0,0,.04])));
  for(let i=0;i<20;i++){
    const p=add(polar(i*Math.PI/10,.026,1.784),[0,0,.04]);
    cylinder(plate,{r0:.002,h:.014,seg:5},translation(at(p)));
  }
  // The back handle rises above the sight line to both displays.
  const hoop=range(41,(_,i)=>{
    const a=Math.PI*i/40;
    return at([.161*Math.cos(a),1.647+.071*Math.sin(a),.067+.197*Math.sin(a)]);
  });
  tube(inner,hoop,.015,12);
  tube(body,hoop.slice(11,30),.019,12);
  for(const s of [-1,1]){
    mould(accent,[[-.231,1.662,.033,.085,.014],[-.15,1.664,.039,.088,.015],
      [-.121,1.665,.038,.086,.015],[-.111,1.665,.029,.073,.012]],p=>at(add(p,[s*.152,0,0])));
    for(let i=0;i<3;i++){
      const x=s*(.137+.008*i);
      block(accent,[x,1.662,-.266+i*.004],[.005,.07,.009],.002,head);
      const fin=multiply(head,multiply(translation([s*(.164+i*.004),1.594,-.193+i*.019]),rotationX(-.33)));
      block(plate,[0,0,0],[.008,.039,.011],.003,fin);
    }
    // Separate tapered cheek pieces, split seam, round ear cushions,
    // external switches and cable sockets.
    const side=p=>at(add([s*.148,0,0],p));
    mould(body,[[-.21,1.593,.029,.041,.012],[-.156,1.581,.049,.083,.016],
      [-.066,1.561,.06,.142,.02],[.022,1.567,.071,.161,.022],
      [.097,1.579,.069,.142,.022],[.116,1.581,.056,.115,.018]],side);
    const alongX=(x,y,z)=>alignY(at([s*x,y,z]),at([s*(x+.01),y,z]));
    cylinder(inner,{r0:.056,r1:.052,h:.026,seg:28},alongX(.098,1.566,.032));
    cylinder(body,{r0:.05,r1:.043,h:.012,seg:28},alongX(.181,1.567,.032));
    block(inner,[s*.188,1.557,.014],[.014,.05,.124],.006,head);
    for(let i=0;i<4;i++)cylinder(plate,{r0:.006,h:.004,seg:10},alongX(.195,1.558,-.026+.026*i));
    tube(inner,[[-.149,1.563,.173],[-.062,1.532,.178],[.032,1.522,.183],[.102,1.533,.181]]
      .map(([z,y,x])=>at([s*x,y,z])),.0016);
    const cable=curve([[s*.15,1.558,.106],[s*.171,1.536,.171],[s*.19,1.397,.241],
      [s*.237,1.225,.28],[s*.2,.98,.294],[s*.088,.865,.384]].map(at),19);
    tube(inner,cable,.0095,9,.27);
    tube(body,cable.slice(0,12),.018,12,.1);
  }
  block(inner,[0,1.625,-.18],[.244,.113,.013],.006,head);
  // Set the bezel outside the moving screens' combined rectangle.
  for(const s of [-1,1]){
    block(body,[0,1.625+s*.041,-.166],[.21,.013,.012],.005,head);
    block(body,[s*.101,1.625,-.166],[.013,.077,.012],.005,head);
  }
  const [x,y,z]=SCREEN_CENTER,w=EYE_SEP/2+SCREEN_W/2,h=SCREEN_H/2,u=w/SCREEN_W,n=[0,0,1];
  screen.quad(screen.vertex([x-w,y-h,z],n,[-u,-.5]),screen.vertex([x+w,y-h,z],n,[u,-.5]),
    screen.vertex([x+w,y+h,z],n,[u,.5]),screen.vertex([x-w,y+h,z],n,[-u,.5]));
  screen.transform(0,head);
}

// One shared set of buffers for all four pods, batched by finish.
export function buildPod(){
  const parts=Object.fromEntries(['body','accent','plate','inner','tread','red','print','screen'].map(k=>[k,new MeshBuilder()]));
  buildBase(parts);
  buildPillars(parts);
  buildRail(parts);
  buildJoystick(parts);
  buildVisette(parts);
  return parts;
}
