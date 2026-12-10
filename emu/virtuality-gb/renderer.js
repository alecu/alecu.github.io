// Draw the existing HLE's complete ordered command list, never game geometry.
export function triangles(points){
  points=points.filter((p,i)=>p[0]!==points[(i+points.length-1)%points.length][0]||p[1]!==points[(i+points.length-1)%points.length][1]);
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const area=points.reduce((s,p,i)=>{const q=points[(i+1)%points.length];return s+p[0]*q[1]-q[0]*p[1];},0);
  if(!area)return[];
  const sign=area>0?1:-1,remaining=points.map((_,i)=>i),result=[];
  while(remaining.length>3){
    let found=false;
    for(let i=0;i<remaining.length;i++){
      const ids=[remaining[(i+remaining.length-1)%remaining.length],remaining[i],remaining[(i+1)%remaining.length]], [a,b,c]=ids.map(n=>points[n]);
      const turn=sign*cross(a,b,c);
      if(!turn){remaining.splice(i,1);found=true;break;}
      if(turn<0)continue;
      if(remaining.some(n=>!ids.includes(n)&&[[a,b],[b,c],[c,a]].every(([x,y])=>sign*cross(x,y,points[n])>=0)))continue;
      result.push([a,b,c]);remaining.splice(i,1);found=true;break;
    }
    if(!found)throw Error('A submitted polygon cannot be triangulated');
  }
  if(remaining.length===3)result.push(remaining.map(n=>points[n]));
  return result;
}
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
export class Renderer{
  constructor(canvas){
    this.canvas=canvas;this.gl=canvas.getContext('webgl',{alpha:false,antialias:false,depth:false,preserveDrawingBuffer:true});
    if(!this.gl)throw Error('This browser needs WebGL to display Virtuality.');
    const gl=this.gl;
    const shader=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
    this.program=gl.createProgram();
    gl.attachShader(this.program,shader(gl.VERTEX_SHADER,'attribute vec2 position;attribute vec4 color;attribute vec2 uv;varying vec4 col;varying vec2 tex;uniform vec2 scale;void main(){gl_Position=vec4(position*scale+vec2(1.,1.),0.,1.);gl_PointSize=1.;col=color;tex=uv;}'));
    gl.attachShader(this.program,shader(gl.FRAGMENT_SHADER,'precision highp float;varying vec4 col;varying vec2 tex;uniform sampler2D image;uniform bool textured;uniform bool evenRows;void main(){vec4 c=textured?texture2D(image,tex):col;if(c.a<.5)discard;if(evenRows&&mod(floor(gl_FragCoord.y),2.)==0.)discard;gl_FragColor=c;}'));
    gl.linkProgram(this.program);if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(this.program));
    gl.useProgram(this.program);this.buffer=gl.createBuffer();this.textures=new Map();
    gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
    for(const[name,size,offset]of[['position',2,0],['color',4,8],['uv',2,24]]){const p=gl.getAttribLocation(this.program,name);gl.enableVertexAttribArray(p);gl.vertexAttribPointer(p,size,gl.FLOAT,false,32,offset);}
    this.textured=gl.getUniformLocation(this.program,'textured');this.evenRows=gl.getUniformLocation(this.program,'evenRows');
    gl.uniform2f(gl.getUniformLocation(this.program,'scale'),-2/416,-2/280);gl.uniform1i(gl.getUniformLocation(this.program,'image'),0);
    gl.disable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.disable(gl.BLEND);gl.disable(gl.DITHER);
    this.contextLost=e=>{e.preventDefault();this.lost=true;};canvas.addEventListener('webglcontextlost',this.contextLost);
  }
  async texture(command){
    const key=JSON.stringify([command.source_physical_hex,command.channel_weights,command.channel_maxima,Boolean(command.transparent_zero)]);
    if(this.textures.has(key))return this.textures.get(key);
    const raw=Uint8Array.from(command.source_physical_hex.match(/../g),x=>parseInt(x,16));
    if(raw.length!==command.width*command.height*2||await digest(raw)!==command.source_physical_sha256)throw Error('Uploaded bitmap identity differs');
    if(this.disposed)throw Error('Game display stopped');
    const rgba=new Uint8Array(command.width*command.height*4),[green,blue]=command.channel_weights;
    for(let i=0;i<raw.length;i+=2){const w=(raw[i]<<8)|raw[i+1],c=[w%green,Math.floor(w/green)%Math.floor(blue/green),Math.floor(w/blue)];c.forEach((v,j)=>rgba[i*2+j]=Math.round(v*255/command.channel_maxima[j]));rgba[i*2+3]=command.transparent_zero&&w===0?0:255;}
    const gl=this.gl,t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,command.width,command.height,0,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
    if(this.textures.size>=64){const first=this.textures.keys().next().value;gl.deleteTexture(this.textures.get(first));this.textures.delete(first);}
    this.textures.set(key,t);return t;
  }
  async draw(scene){
    if(this.disposed)throw Error('Game display stopped');
    if(this.lost)throw Error('Graphics context was lost. Reload the game to continue.');
    if(scene.constants.width!==416||scene.constants.height!==280)throw Error('Unsupported source viewport');
    const gl=this.gl,counts={triangles:0,points:0,bitmapPixels:0,stippledPolygons:0,fanFallbackPolygons:0};
    gl.viewport(0,0,416,280);gl.clearColor(...(scene.background??[0,0,0,0]));gl.clear(gl.COLOR_BUFFER_BIT);
    let data=[],mode=null,stipple=null;
    const vertex=(x,y,rgb,u=0,v=0)=>data.push(x,y,...rgb,1,u,v);
    const flush=()=>{if(!data.length)return;gl.uniform1i(this.textured,0);gl.uniform1i(this.evenRows,stipple?1:0);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STREAM_DRAW);gl.drawArrays(mode,0,data.length/8);data=[];};
    for(const command of scene.commands){
      if(command.kind==='bitmap'){
        flush();const texture=await this.texture(command);if(this.disposed)throw Error('Game display stopped');gl.bindTexture(gl.TEXTURE_2D,texture);gl.uniform1i(this.textured,1);
        const[x,y]=command.destination??[0,0],w=command.width,h=command.height;
        const quad=[[x,y,0,0],[x+w,y,1,0],[x+w,y+h,1,1],[x,y,0,0],[x+w,y+h,1,1],[x,y+h,0,1]];
        gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(quad.flatMap(([x,y,u,v])=>[x,y,1,1,1,1,u,v])),gl.STREAM_DRAW);gl.drawArrays(gl.TRIANGLES,0,6);counts.bitmapPixels+=command.pixel_count;continue;
      }
      // Grid Busters tag nibble D: alternate board rows (tools/hle/gl_replay.py ROW_STIPPLES). The canvas is
      // 280 rows, so board rows 0, 2, 4… (top down) are odd framebuffer rows counted from the bottom.
      const rows=command.kind==='polygon'?command.row_stipple??null:null;
      if(rows!==null&&rows!=='even-board-rows')throw Error('Unsupported row stipple '+rows);
      const next=command.kind==='polygon'?gl.TRIANGLES:gl.POINTS;if(next!==mode||rows!==stipple){flush();mode=next;stipple=rows;}
      if(command.kind==='polygon'){let faces;try{faces=triangles(command.points);}catch(error){
        // Same rule as the desktop replay: a sliver of up to nine points left by clipping and integer rounding
        // can defeat ear clipping; draw it as a fan and count it. Anything larger still fails.
        const unique=command.points.filter((p,i,a)=>{const q=a[(i+a.length-1)%a.length];return p[0]!==q[0]||p[1]!==q[1];});
        if(unique.length>9)throw error;faces=unique.slice(1,-1).map((p,i)=>[unique[0],p,unique[i+2]]);counts.fanFallbackPolygons++;}
        counts.stippledPolygons+=Number(Boolean(rows));counts.triangles+=faces.length;for(const face of faces)for(const[x,y]of face)vertex(x,y,command.rgb);}
      else if(command.kind==='point'||command.kind==='cross'){const[x,y]=command.points[0],offsets=command.kind==='point'?[[0,0]]:command.pixel_offsets;for(const[dx,dy]of offsets)vertex(x+dx+.5,y+dy+.5,command.rgb);counts.points+=offsets.length;}
      else throw Error('Unsupported native drawing command '+command.kind);
    }
    flush();gl.finish();if(gl.getError()!==gl.NO_ERROR)throw Error('The GPU rejected a submitted frame');
    return counts;
  }
  dispose(){
    if(this.disposed)return;this.disposed=true;
    this.canvas.removeEventListener('webglcontextlost',this.contextLost);
    for(const texture of this.textures.values())this.gl.deleteTexture(texture);this.textures.clear();
    this.gl.deleteBuffer(this.buffer);this.gl.useProgram(null);this.gl.deleteProgram(this.program);
  }
}
