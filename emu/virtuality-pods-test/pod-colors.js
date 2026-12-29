// Physical cabinet positions stay fixed, even while the camera flies out.
export const podColors={red:'#ed6865',yellow:'#ead271',blue:'#6caff0',orange:'#eda069'};
const colors=Object.keys(podColors);
export const podSlot=color=>colors.indexOf(color)+1;
export const soloColor=(random=Math.random)=>colors[Math.floor(random()*colors.length)];

// Older relays bind colors to wire addresses. Their generation is shared by
// late arrivals and reconnects too. Use it to seed the same Fisher-Yates
// shuffle on every browser until that relay supports random offers.
function legacyColors(generation){
  const order=colors.slice();
  let seed=generation;
  for(let i=order.length-1;i>0;i--){
    // Mulberry32
    let x=seed=(seed+0x6d2b79f5)|0;
    x=Math.imul(x^(x>>>15),x|1);
    x^=x+Math.imul(x^(x>>>7),x|61);
    const j=Math.floor(((x^(x>>>14))>>>0)/2**32*(i+1));
    [order[i],order[j]]=[order[j],order[i]];
  }
  return order;
}

export function coloredRoom(snapshot,own){
  const order=snapshot.randomPodColors?null:legacyColors(snapshot.generation);
  function present(pod){
    if(!order)return pod;
    const color=order[pod.node-1];
    return {...pod,color,label:color[0].toUpperCase()+color.slice(1)+' pod'};
  }
  const pods=snapshot.pods.map(present).sort((a,b)=>podSlot(a.color)-podSlot(b.color));
  return {snapshot:{...snapshot,pods},own:own.pod?{...own,pod:present(own.pod)}:own};
}
