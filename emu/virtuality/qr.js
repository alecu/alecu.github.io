// QR Code (ISO/IEC 18004) encoder for invite links: byte mode, versions 1-40,
// error correction L/M/Q/H, mask chosen by the standard penalty rules.
// Written for this project from the published algorithm; no third-party code.

const LEVELS={L:0,M:1,Q:2,H:3};
const FORMAT_LEVEL=[1,0,3,2]; // L, M, Q, H as written in the format bits
// Error-correction codewords per block and number of blocks, by level and version (index 0 unused).
const ECC_PER_BLOCK=[
  [-1,7,10,15,20,26,18,20,24,30,18,20,24,26,30,22,24,28,30,28,28,28,28,30,30,26,28,30,30,30,30,30,30,30,30,30,30,30,30,30,30],
  [-1,10,16,26,18,24,16,18,22,22,26,30,22,22,24,24,28,28,26,26,26,26,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28],
  [-1,13,22,18,26,18,24,18,22,20,24,28,26,24,20,30,24,28,28,26,30,28,30,30,30,30,28,30,30,30,30,30,30,30,30,30,30,30,30,30,30],
  [-1,17,28,22,16,22,28,26,26,24,28,24,28,22,24,24,30,28,28,26,28,30,24,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30,30],
];
const BLOCKS=[
  [-1,1,1,1,1,1,2,2,2,2,4,4,4,4,4,6,6,6,6,7,8,8,9,9,10,12,12,12,13,14,15,16,17,18,19,19,20,21,22,24,25],
  [-1,1,1,1,2,2,4,4,4,5,5,5,8,9,9,10,10,11,13,14,16,17,17,18,20,21,23,25,26,28,29,31,33,35,37,38,40,43,45,47,49],
  [-1,1,1,2,2,4,4,6,6,8,8,8,10,12,16,12,17,16,18,21,20,23,23,25,27,29,34,34,35,38,40,43,45,48,51,53,56,59,62,65,68],
  [-1,1,1,2,4,4,4,5,6,8,8,11,11,16,16,18,16,19,21,25,25,25,34,30,32,35,37,40,42,45,48,51,54,57,60,63,66,70,74,77,81],
];
const MASKS=[
  (x,y)=>(x+y)%2===0,
  (x,y)=>y%2===0,
  (x,y)=>x%3===0,
  (x,y)=>(x+y)%3===0,
  (x,y)=>(Math.floor(x/3)+Math.floor(y/2))%2===0,
  (x,y)=>x*y%2+x*y%3===0,
  (x,y)=>(x*y%2+x*y%3)%2===0,
  (x,y)=>((x+y)%2+x*y%3)%2===0,
];

// GF(256) with the QR polynomial x^8+x^4+x^3+x^2+1.
function multiply(x,y){let z=0;for(let i=7;i>=0;i--){z=(z<<1)^((z>>>7)*0x11d);z^=((y>>>i)&1)*x;}return z;}
export function rsDivisor(degree){
  const result=new Array(degree).fill(0);result[degree-1]=1;let root=1;
  for(let i=0;i<degree;i++){
    for(let j=0;j<degree;j++){result[j]=multiply(result[j],root);if(j+1<degree)result[j]^=result[j+1];}
    root=multiply(root,2);
  }
  return result;
}
export function rsRemainder(data,divisor){
  const result=divisor.map(()=>0);
  for(const byte of data){const factor=byte^result.shift();result.push(0);divisor.forEach((c,i)=>{result[i]^=multiply(c,factor);});}
  return result;
}
export function formatBits(level,mask){
  const data=FORMAT_LEVEL[LEVELS[level]]<<3|mask;let rem=data;
  for(let i=0;i<10;i++)rem=(rem<<1)^((rem>>>9)*0x537);
  return (data<<10|rem)^0x5412;
}
export function versionBits(version){
  let rem=version;for(let i=0;i<12;i++)rem=(rem<<1)^((rem>>>11)*0x1f25);
  return version<<12|rem;
}
function rawModules(version){
  let result=(16*version+128)*version+64;
  if(version>=2){const n=Math.floor(version/7)+2;result-=(25*n-10)*n-55;if(version>=7)result-=36;}
  return result;
}
function dataCodewords(version,e){return Math.floor(rawModules(version)/8)-ECC_PER_BLOCK[e][version]*BLOCKS[e][version];}
function fits(bytes,version,e){const count=version<=9?8:16;return bytes<1<<count&&4+count+bytes*8<=dataCodewords(version,e)*8;}
export function alignmentPositions(version){
  if(version===1)return [];
  const n=Math.floor(version/7)+2,step=Math.floor((version*8+n*3+5)/(n*4-4))*2,result=[6];
  for(let pos=version*4+10;result.length<n;pos-=step)result.splice(1,0,pos);
  return result;
}
function interleave(data,version,e){
  const blocks=BLOCKS[e][version],eccLength=ECC_PER_BLOCK[e][version],raw=Math.floor(rawModules(version)/8);
  const short=blocks-raw%blocks,shortLength=Math.floor(raw/blocks),divisor=rsDivisor(eccLength),parts=[];
  for(let i=0,k=0;i<blocks;i++){
    const part=data.slice(k,k+shortLength-eccLength+(i<short?0:1));k+=part.length;
    const ecc=rsRemainder(part,divisor);if(i<short)part.push(0);parts.push(part.concat(ecc));
  }
  const result=[];
  for(let i=0;i<parts[0].length;i++)parts.forEach((part,j)=>{if(i!==shortLength-eccLength||j>=short)result.push(part[i]);});
  return result;
}
function penalty(dark,size){
  let score=0;
  const finder=[1,0,1,1,1,0,1,0,0,0,0],reversed=[...finder].reverse(),lines=[];
  for(let y=0;y<size;y++)lines.push(dark[y]);
  for(let x=0;x<size;x++)lines.push(dark.map(row=>row[x]));
  for(const line of lines){
    let run=1;
    for(let i=1;i<=size;i++){if(i<size&&line[i]===line[i-1])run++;else{if(run>=5)score+=run-2;run=1;}}
    for(let i=0;i+11<=size;i++)if(finder.every((v,k)=>line[i+k]===v)||reversed.every((v,k)=>line[i+k]===v))score+=40;
  }
  for(let y=0;y+1<size;y++)for(let x=0;x+1<size;x++){const c=dark[y][x];if(c===dark[y][x+1]&&c===dark[y+1][x]&&c===dark[y+1][x+1])score+=3;}
  let count=0;for(const row of dark)for(const d of row)count+=d;
  return score+Math.max(0,Math.ceil(Math.abs(count*20-size*size*10)/(size*size))-1)*10;
}

// Returns {version, level, mask, size, modules}: modules[y][x] is 1 for dark.
export function encodeQR(text,{level='M',mask=-1}={}){
  const bytes=[...new TextEncoder().encode(text)];let e=LEVELS[level],version=1;
  if(e===undefined)throw RangeError('Unknown error-correction level');
  while(!fits(bytes.length,version,e))if(++version>40)throw RangeError('Text too long for a QR code');
  for(const better of [1,2,3])if(better>e&&fits(bytes.length,version,better))e=better; // free extra correction
  const count=version<=9?8:16,capacity=dataCodewords(version,e)*8,bits=[];
  const put=(value,n)=>{for(let i=n-1;i>=0;i--)bits.push((value>>>i)&1);};
  put(4,4);put(bytes.length,count);for(const b of bytes)put(b,8);
  put(0,Math.min(4,capacity-bits.length));put(0,(8-bits.length%8)%8);
  for(let pad=0xec;bits.length<capacity;pad^=0xec^0x11)put(pad,8);
  const data=[];for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((a,b)=>a<<1|b,0));
  const codewords=interleave(data,version,e),size=version*4+17;
  const dark=Array.from({length:size},()=>new Array(size).fill(0)),fixed=Array.from({length:size},()=>new Array(size).fill(false));
  const set=(x,y,d)=>{dark[y][x]=d?1:0;fixed[y][x]=true;};
  for(let i=0;i<size;i++){set(6,i,i%2===0);set(i,6,i%2===0);}
  for(const [cx,cy] of [[3,3],[size-4,3],[3,size-4]])for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){
    const d=Math.max(Math.abs(dx),Math.abs(dy)),x=cx+dx,y=cy+dy;if(x>=0&&x<size&&y>=0&&y<size)set(x,y,d!==2&&d!==4);
  }
  const align=alignmentPositions(version),n=align.length;
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){
    if((i===0&&j===0)||(i===0&&j===n-1)||(i===n-1&&j===0))continue;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(align[i]+dx,align[j]+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);
  }
  const drawFormat=value=>{
    const bit=i=>(value>>>i)&1;
    for(let i=0;i<=5;i++)set(8,i,bit(i));
    set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8));
    for(let i=9;i<15;i++)set(14-i,8,bit(i));
    for(let i=0;i<8;i++)set(size-1-i,8,bit(i));
    for(let i=8;i<15;i++)set(8,size-15+i,bit(i));
    set(8,size-8,true);
  };
  drawFormat(0);
  if(version>=7){const value=versionBits(version);for(let i=0;i<18;i++){const d=(value>>>i)&1,a=size-11+i%3,b=Math.floor(i/3);set(a,b,d);set(b,a,d);}}
  for(let right=size-1,i=0;right>=1;right-=2){
    if(right===6)right=5;
    for(let vert=0;vert<size;vert++)for(let j=0;j<2;j++){
      const x=right-j,y=((right+1)&2)===0?size-1-vert:vert;
      if(!fixed[y][x]&&i<codewords.length*8){dark[y][x]=(codewords[i>>>3]>>>(7-(i&7)))&1;i++;}
    }
  }
  const level0=['L','M','Q','H'][e];
  const applyMask=m=>{for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(!fixed[y][x]&&MASKS[m](x,y))dark[y][x]^=1;};
  if(mask<0){
    let best=Infinity;
    for(let m=0;m<8;m++){applyMask(m);drawFormat(formatBits(level0,m));const score=penalty(dark,size);if(score<best){best=score;mask=m;}applyMask(m);}
  }
  applyMask(mask);drawFormat(formatBits(level0,mask));
  return {version,level:level0,mask,size,modules:dark};
}

// An SVG string with a white quiet zone of `border` modules.
export function qrSVG(text,{border=4,...options}={}){
  const qr=encodeQR(text,options),dim=qr.size+border*2;let path='';
  for(let y=0;y<qr.size;y++)for(let x=0;x<qr.size;x++)if(qr.modules[y][x])path+=`M${x+border} ${y+border}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges" aria-hidden="true"><rect width="${dim}" height="${dim}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
