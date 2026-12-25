// Bounded stereo PCM queue. PUAE emits 44.1 kHz; the device may use another rate.
export class AudioQueue {
  constructor(outputRate,{inputRate=44100,prebufferMs=60,maxQueueMs=120}={}){
    this.inputRate=inputRate;this.step=inputRate/outputRate;this.target=Math.ceil(inputRate*prebufferMs/1000);this.limit=Math.ceil(inputRate*maxQueueMs/1000);
    this.left=new Float32Array(this.limit+1);this.right=new Float32Array(this.limit+1);this.inputFrames=0;this.playedFrames=0;this.nonzeroSamples=0;this.peak=0;this.underruns=0;this.droppedFrames=0;this.clear();
  }
  clear(){this.read=0;this.write=0;this.count=0;this.phase=0;this.playing=false;}
  push(left,right){
    if(!(left instanceof Float32Array)||!(right instanceof Float32Array)||left.length!==right.length)throw Error('Invalid stereo PCM block');
    this.inputFrames+=left.length;const start=Math.max(0,left.length-this.limit),n=left.length-start,drop=Math.max(0,this.count+n-this.limit);
    this.read=(this.read+drop)%this.left.length;this.count-=drop;this.droppedFrames+=drop+start;if(drop||start)this.phase=0;
    for(let i=start;i<left.length;i++){this.left[this.write]=left[i];this.right[this.write]=right[i];this.write=(this.write+1)%this.left.length;}this.count+=n;
  }
  render(left,right){
    left.fill(0);right.fill(0);
    if(!this.playing){if(this.count<Math.max(this.target,Math.ceil(this.step)+1))return;this.playing=true;}
    for(let i=0;i<left.length;i++){
      if(this.count<Math.ceil(this.step)+1){this.playing=false;this.underruns++;break;}
      const next=(this.read+1)%this.left.length;
      const l=this.left[this.read]+(this.left[next]-this.left[this.read])*this.phase,r=this.right[this.read]+(this.right[next]-this.right[this.read])*this.phase;
      left[i]=l;right[i]=r;this.playedFrames++;this.nonzeroSamples+=Number(l!==0)+Number(r!==0);this.peak=Math.max(this.peak,Math.abs(l),Math.abs(r));
      this.phase+=this.step;const advance=Math.floor(this.phase);this.phase-=advance;this.read=(this.read+advance)%this.left.length;this.count-=advance;
    }
  }
  stats(){return {inputFrames:this.inputFrames,playedFrames:this.playedFrames,nonzeroSamples:this.nonzeroSamples,peak:this.peak,underruns:this.underruns,droppedFrames:this.droppedFrames,queuedMs:this.count/this.inputRate*1000};}
}
