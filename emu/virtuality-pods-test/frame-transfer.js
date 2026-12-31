// Compact just the repetitive numeric part of a worker reply. Doubles retain
// projected coordinates and colors exactly. The bitmap records, scene, timing
// and all order-sensitive metadata still use the browser's structured clone.
export function packCommands(native){
  let size=0;
  for(const c of native.commands)
    size+=c.kind==='polygon'||c.kind==='cross'?7+2*c.points.length:1;
  const words=new Float64Array(size),extras=[],styles=[];
  let i=0;
  for(const c of native.commands){
    if(c.kind!=='polygon'&&c.kind!=='cross'){
      words[i++]=-1;
      extras.push(c);
      continue;
    }
    let style=0;
    if(c.kind==='cross'){
      style=styles.findIndex(s=>s.origin===c.origin&&s.pixel_offsets===c.pixel_offsets)+1;
      if(!style)style=styles.push({origin:c.origin,pixel_offsets:c.pixel_offsets});
    }
    words[i++]=style;
    words[i++]=c.object_index;
    words[i++]=c.primitive_index;
    words[i++]=c.points.length;
    for(const point of c.points){words[i++]=point[0];words[i++]=point[1];}
    words[i++]=c.rgb[0];words[i++]=c.rgb[1];words[i++]=c.rgb[2];
  }
  native.commands={words,extras,styles};
  return words.buffer;
}

export function unpackCommands(native){
  const {words,extras,styles}=native.commands;
  const commands=[];
  let i=0,j=0;
  while(i<words.length){
    const style=words[i++];
    if(style===-1){commands.push(extras[j++]);continue;}
    const object_index=words[i++],primitive_index=words[i++],length=words[i++];
    const points=[];
    for(let k=0;k<length;k++)points.push([words[i++],words[i++]]);
    const rgb=[words[i++],words[i++],words[i++]];
    // Match the original field order too, including effect vs mesh crosses.
    if(!style)commands.push({kind:'polygon',object_index,primitive_index,points,rgb});
    else{
      const {pixel_offsets,origin}=styles[style-1];
      commands.push(origin==='mesh-point'
        ?{kind:'cross',object_index,primitive_index,points,rgb,pixel_offsets,origin}
        :{kind:'cross',object_index,primitive_index,points,pixel_offsets,origin,rgb});
    }
  }
  if(i!==words.length||j!==extras.length||commands.length!==native.command_count)
    throw Error('Incomplete graphics command transfer');
  native.commands=commands;
}
