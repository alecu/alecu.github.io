// A tap arriving while a submitted frame is rendering must survive until the
// original game's following input pass. Two actual scene completions bound it.
export class PulseLatch {
  constructor(){this.bits=0;this.until=[0,0,0,0];}
  update(bits,completed,force=false){
    if(force){this.bits=bits;this.until.fill(0);return;}
    for(let i=0;i<4;i++)if((bits&(1<<i))&&!(this.bits&(1<<i)))this.until[i]=completed+2;
    this.bits=bits;
  }
  sample(completed){let bits=this.bits;for(let i=0;i<4;i++)if(completed<this.until[i])bits|=1<<i;return bits;}
  clear(){this.update(0,0,true);}
}
