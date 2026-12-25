import {AudioQueue} from './audio-queue.js?v=20261225-motion1';
class PaulaOutput extends AudioWorkletProcessor {
  constructor(){super();this.queue=new AudioQueue(sampleRate);this.paused=false;this.frames=0;
    this.port.onmessage=({data})=>{if(data.type==='pause'){this.paused=data.paused;this.queue.clear();}else if(data.type==='pcm'&&!this.paused)this.queue.push(data.left,data.right);};
  }
  process(inputs,outputs){
    const channels=outputs[0];if(!channels?.length)return true;
    if(this.paused){for(const channel of channels)channel.fill(0);}else this.queue.render(channels[0],channels[1]||channels[0]);
    this.frames+=channels[0].length;if(this.frames>=sampleRate){this.frames=0;this.port.postMessage(this.queue.stats());}return true;
  }
}
registerProcessor('virtuality-paula',PaulaOutput);
