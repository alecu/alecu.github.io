// The AudioContext is opened from Enter Virtuality's user gesture, before downloads.
export class AudioOutput {
  constructor(onStatus=()=>{}){this.onStatus=onStatus;this.muted=false;this.paused=false;this.stats={};}
  snapshot(){return {...this.stats,state:this.context?.state||'unavailable',sampleRate:this.context?.sampleRate,muted:this.muted,paused:this.paused,error:this.problem||null};}
  changed(){this.onStatus(this.snapshot());}
  async start(){
    try{
      if(this.processorFailed){this.node?.disconnect();this.gain?.disconnect();this.context.onstatechange=null;this.context.close().catch(()=>{});this.context=this.node=this.gain=null;this.processorFailed=false;}
      if(!this.context){const Context=globalThis.AudioContext||globalThis.webkitAudioContext;if(!Context)throw Error('Web Audio is unavailable in this browser');this.context=new Context({latencyHint:'interactive'});this.context.onstatechange=()=>this.changed();}
      const resume=this.context.resume();resume.catch(()=>{});
      if(!this.node){await this.context.audioWorklet.addModule('audio-worklet.js?v=20261129-audio1');this.node=new AudioWorkletNode(this.context,'virtuality-paula',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]});this.gain=this.context.createGain();this.node.connect(this.gain).connect(this.context.destination);this.node.port.onmessage=({data})=>{this.stats=data;this.changed();};this.node.onprocessorerror=()=>{this.processorFailed=true;this.problem='Audio playback stopped. Enable sound to retry.';this.changed();};}
      await resume;this.problem=null;this.volume();this.changed();
    }catch(error){this.problem=error.message;this.changed();throw error;}
  }
  volume(){if(this.gain)this.gain.gain.setValueAtTime(this.muted||this.paused?0:1,this.context.currentTime);}
  push(left,right){this.node?.port.postMessage({type:'pcm',left,right},[left.buffer,right.buffer]);}
  mute(value){this.muted=value;this.volume();this.changed();}
  pause(value){this.paused=value;this.volume();this.node?.port.postMessage({type:'pause',paused:value});if(this.context){const p=value?this.context.suspend():this.context.resume();p.catch(error=>{this.problem=error.message;this.changed();});}this.changed();}
  close(){this.onStatus=()=>{};if(this.context)this.context.onstatechange=null;this.node?.disconnect();this.gain?.disconnect();if(this.context)this.context.close().catch(()=>{});}
}
