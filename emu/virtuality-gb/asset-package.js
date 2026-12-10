// Public self-decryption material conceals the raw AES key; it is not access
// control. Anyone with this code and the public material can recover the media.
const magic=new TextEncoder().encode('VIRTAS01');
const limit=64*1024*1024;
const check=(ok,message)=>{if(!ok)throw Error(message);};
const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
export const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
export async function sha256(bytes){return hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));}
export async function assetKey(material,usage){
  check(Array.isArray(material)&&material.length===16&&material.every(v=>Number.isInteger(v)&&v>=0&&v<=0xffffffff),'Invalid asset key material');
  const mixed=new Uint8Array(64),view=new DataView(mixed.buffer);let state=0x6a09e667;
  for(let i=0;i<16;i++){
    state=(state+material[(i*5+7)%16]+Math.imul(i+1,0x9e3779b9))>>>0;
    const shift=(i%23)+5;state=((state<<shift)|(state>>>(32-shift)))>>>0;
    state=(state^material[(i*3+11)%16])>>>0;view.setUint32(i*4,state,true);
  }
  const digest=await crypto.subtle.digest('SHA-256',mixed);
  return crypto.subtle.importKey('raw',digest,{name:'AES-GCM'},false,[usage]);
}
export async function sealAssets(compressedZip,material,iv){
  check(iv.length===12,'Expected a 96-bit nonce');
  const header=new Uint8Array(20);header.set(magic);header.set(iv,8);
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:header,tagLength:128},await assetKey(material,'encrypt'),compressedZip);
  const result=new Uint8Array(header.length+cipher.byteLength);result.set(header);result.set(new Uint8Array(cipher),20);return result;
}
async function inflateZip(bytes,expected){
  check(Number.isInteger(expected)&&expected>0&&expected<=limit,'Invalid asset archive size');
  const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(),parts=[];let total=0;
  try{while(true){const {value,done}=await reader.read();if(done)break;total+=value.length;check(total<=expected,'Asset archive exceeds its declared size');parts.push(value);}}
  catch(error){await reader.cancel().catch(()=>{});throw error;}
  check(total===expected,'Asset archive ended early');
  const result=new Uint8Array(total);let at=0;for(const part of parts){result.set(part,at);at+=part.length;}return result;
}
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n&1)?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
export function crc32(bytes){let value=0xffffffff;for(const b of bytes)value=crcTable[(value^b)&255]^(value>>>8);return (value^0xffffffff)>>>0;}
// ZIP_STORED entries are gzip-compressed as one stream before encryption. This
// uses broadly available gzip decompression, without a CDN or a ZIP dependency.
export function storedArchive(files){
  const encoder=new TextEncoder(),locals=[],central=[];let offset=0,centralSize=0;
  for(const file of files){
    const name=encoder.encode(file.name),bytes=file.bytes,crc=crc32(bytes);
    const local=new Uint8Array(30+name.length+bytes.length),v=new DataView(local.buffer);
    v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint32(14,crc,true);v.setUint32(18,bytes.length,true);v.setUint32(22,bytes.length,true);v.setUint16(26,name.length,true);local.set(name,30);local.set(bytes,30+name.length);
    const entry=new Uint8Array(46+name.length),c=new DataView(entry.buffer);c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint32(16,crc,true);c.setUint32(20,bytes.length,true);c.setUint32(24,bytes.length,true);c.setUint16(28,name.length,true);c.setUint32(42,offset,true);entry.set(name,46);
    locals.push(local);central.push(entry);offset+=local.length;centralSize+=entry.length;
  }
  const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
  const archive=new Uint8Array(offset+centralSize+end.length);let at=0;for(const part of [...locals,...central,end]){archive.set(part,at);at+=part.length;}return archive;
}
function unpackArchive(archive,files){
  const view=new DataView(archive.buffer,archive.byteOffset,archive.byteLength),decoder=new TextDecoder(),entries=[];let offset=0;
  const bounds=(at,n)=>check(at>=0&&at+n<=archive.length,'Truncated asset ZIP');
  for(const file of files){
    bounds(offset,30);check(view.getUint32(offset,true)===0x04034b50,'Invalid asset ZIP entry');
    check(view.getUint16(offset+6,true)===0&&view.getUint16(offset+8,true)===0,'Unsupported asset ZIP method');
    const crc=view.getUint32(offset+14,true),size=view.getUint32(offset+18,true),rawSize=view.getUint32(offset+22,true),n=view.getUint16(offset+26,true),extra=view.getUint16(offset+28,true),start=offset+30+n+extra;
    bounds(offset+30,n+extra);bounds(start,size);
    check(decoder.decode(archive.subarray(offset+30,offset+30+n))===file.name&&size===file.bytes&&rawSize===size&&extra===0,'Unexpected asset ZIP file');
    const bytes=archive.subarray(start,start+size);check(crc32(bytes)===crc,'Asset ZIP checksum failed');
    entries.push({offset,crc,size,name:file.name,bytes});offset=start+size;
  }
  const centralStart=offset;
  for(const entry of entries){
    bounds(offset,46);check(view.getUint32(offset,true)===0x02014b50,'Invalid asset ZIP directory');
    const n=view.getUint16(offset+28,true),extra=view.getUint16(offset+30,true),comment=view.getUint16(offset+32,true);bounds(offset+46,n+extra+comment);
    check(view.getUint16(offset+8,true)===0&&view.getUint16(offset+10,true)===0&&view.getUint32(offset+16,true)===entry.crc&&view.getUint32(offset+20,true)===entry.size&&view.getUint32(offset+24,true)===entry.size&&view.getUint16(offset+34,true)===0&&view.getUint32(offset+42,true)===entry.offset&&decoder.decode(archive.subarray(offset+46,offset+46+n))===entry.name,'Asset ZIP directory differs');
    offset+=46+n+extra+comment;
  }
  bounds(offset,22);check(offset+22===archive.length&&view.getUint32(offset,true)===0x06054b50&&view.getUint16(offset+4,true)===0&&view.getUint16(offset+6,true)===0&&view.getUint16(offset+8,true)===2&&view.getUint16(offset+10,true)===2&&view.getUint32(offset+12,true)===offset-centralStart&&view.getUint32(offset+16,true)===centralStart&&view.getUint16(offset+20,true)===0,'Invalid asset ZIP end');
  return entries.map(entry=>entry.bytes);
}
export async function openAssets(container,config,progress=()=>{}){
  check(config.format==='virtuality-aes256gcm-gzip-zip-v1','Unsupported asset package');
  check(config.bytes===container.length&&container.length>=36&&container.length<=limit,'Incomplete asset download');
  check(equal(container.subarray(0,8),magic),'Invalid asset package header');
  check(await sha256(container)===config.sha256,'Asset download identity differs');
  check(Array.isArray(config.files)&&config.files.length===2&&config.files.every(f=>f&&typeof f.name==='string'&&Number.isInteger(f.bytes)&&f.bytes>0&&f.bytes<=limit&&/^[0-9a-f]{64}$/.test(f.sha256)),'Invalid asset file manifest');
  progress('Opening game files on this device…');
  const compressed=await crypto.subtle.decrypt({name:'AES-GCM',iv:container.subarray(8,20),additionalData:container.subarray(0,20),tagLength:128},await assetKey(config.material,'decrypt'),container.subarray(20));
  const zip=await inflateZip(new Uint8Array(compressed),config.zipBytes),entries=unpackArchive(zip,config.files);
  for(let i=0;i<entries.length;i++)check(await sha256(entries[i])===config.files[i].sha256,'Unpacked asset identity differs');
  return {hdf:entries[0].slice().buffer,romBytes:entries[1].slice().buffer};
}
