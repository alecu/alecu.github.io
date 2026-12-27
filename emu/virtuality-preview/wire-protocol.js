// Application envelope only. Original SwiftNet bytes are copied unchanged.
function bytes(value){if(value instanceof ArrayBuffer)return new Uint8Array(value);if(value instanceof Uint8Array)return value;throw Error('Binary frame required');}
function integer(n,min,max){if(!Number.isInteger(n)||n<min||n>max)throw Error('Invalid frame envelope identity');}
function time(n){if(!Number.isFinite(n)||n<0)throw Error('Invalid frame envelope time');}
function frame(value){const b=bytes(value);if(b.length<14||b.length>1514)throw Error('Original frame extent');return b;}
export function encodeTransmit(generation,sequence,sentEpoch,value){
  integer(generation,1,0xffffffff);integer(sequence,1,0xffffffff);time(sentEpoch);const data=frame(value),out=new Uint8Array(16+data.length),v=new DataView(out.buffer);
  v.setUint32(0,generation);v.setUint32(4,sequence);v.setFloat64(8,sentEpoch);out.set(data,16);return out;
}
export function decodeTransmit(value){
  const b=bytes(value);if(b.length<30||b.length>1530)throw Error('Transmit envelope extent');const v=new DataView(b.buffer,b.byteOffset,b.byteLength);
  const generation=v.getUint32(0),sequence=v.getUint32(4),sentEpoch=v.getFloat64(8);
  integer(generation,1,0xffffffff);integer(sequence,1,0xffffffff);time(sentEpoch);
  return {generation,sequence,sentEpoch,bytes:Uint8Array.from(b.subarray(16))};
}
// V2 fallback targets one authenticated peer; the enclosed original frame is unchanged.
export function encodeFallback(target,packet){
  integer(target,1,4);decodeTransmit(packet);const b=bytes(packet),out=new Uint8Array(b.length+1);out[0]=target;out.set(b,1);return out;
}
export function decodeFallback(value){
  const b=bytes(value);integer(b[0],1,4);return {target:b[0],...decodeTransmit(b.subarray(1))};
}
export function encodeReceive(generation,source,sequence,sentEpoch,relayEpoch,value){
  integer(generation,1,0xffffffff);integer(source,1,4);integer(sequence,1,0xffffffff);time(sentEpoch);time(relayEpoch);
  const data=frame(value),out=new Uint8Array(25+data.length),v=new DataView(out.buffer);
  v.setUint32(0,generation);v.setUint8(4,source);v.setUint32(5,sequence);v.setFloat64(9,sentEpoch);v.setFloat64(17,relayEpoch);out.set(data,25);return out;
}
export function decodeReceive(value){
  const b=bytes(value);if(b.length<39||b.length>1539)throw Error('Receive envelope extent');const v=new DataView(b.buffer,b.byteOffset,b.byteLength);
  const generation=v.getUint32(0),source=v.getUint8(4),sequence=v.getUint32(5),sentEpoch=v.getFloat64(9),relayEpoch=v.getFloat64(17);
  integer(generation,1,0xffffffff);integer(source,1,4);integer(sequence,1,0xffffffff);time(sentEpoch);time(relayEpoch);
  return {generation,source,sequence,sentEpoch,relayEpoch,bytes:Uint8Array.from(b.subarray(25))};
}
