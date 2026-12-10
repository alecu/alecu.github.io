// Read-only observation of original guest logs and submitted HUD controls.
// These reports never drive, patch or acknowledge game state.
export class NativeRound {
  constructor(){this.log='';this.started=false;this.ended=false;this.done=false;this.scores=null;this.deaths=null;this.previous='';}
  observeLog(text){
    this.log=text;
    if(/SINGLE PLAY ONLY|Single (?:play|player) game starting/.test(text))throw Error('The original guest entered single-player mode');
    this.started=text.includes('Multi play game starting')&&text.includes('Starting PLAYING_GAME');
    this.ended=this.started&&text.includes('Starting END_GAME');
    return this.changed();
  }
  observeScene(scene){
    const c=scene.control_words;
    if(c[1]&128){
      this.scores=[0,1,2,3].map(p=>{const w=c[p<2?0:1],shift=p%2===0?24:16;return ((w>>>shift)&15)*10+((w>>>(shift+4))&15);});
      this.deaths=((c[2]>>>24)&15)*10+(c[2]>>>28);
    }
    if(this.ended&&((c[1]>>>4)&3)&&this.scores&&this.deaths!==null)this.done=true;
    return this.changed();
  }
  changed(){
    if(!this.started)return null;
    const report={started:this.started,ended:this.ended,done:this.done,...(this.scores?{scores:this.scores,deaths:this.deaths}:{})};
    const key=JSON.stringify(report);if(key===this.previous)return null;this.previous=key;return report;
  }
}
