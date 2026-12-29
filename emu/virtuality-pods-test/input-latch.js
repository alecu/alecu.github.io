// A short tap survives the original game's following input pass. Use logic
// updates rather than graphics completions, including when drawing is skipped.
export class PulseLatch {
  constructor(){this.bits=0;this.until=[0,0,0,0];}
  update(bits,updates,force=false){
    if(force){this.bits=bits;this.until.fill(0);return;}
    // Walking is strictly held. Only fire/start/credit need short-tap latching.
    for(let i=1;i<4;i++)if((bits&(1<<i))&&!(this.bits&(1<<i)))this.until[i]=updates+2;
    this.bits=bits;
  }
  sample(updates){let bits=this.bits;for(let i=0;i<4;i++)if(updates<this.until[i])bits|=1<<i;return bits;}
  clear(){this.update(0,0,true);}
}
