// Best-effort screen wake lock for a foreground multiplayer load/round.
// A late request must never keep the screen awake after that round has ended.
export class ScreenAwake {
  constructor(api=globalThis.navigator?.wakeLock){this.api=api;this.generation=0;this.lock=null;}
  async acquire(){
    const generation=++this.generation;
    if(!this.api?.request)return false;
    try{
      const lock=await this.api.request('screen');
      if(generation!==this.generation){await lock.release();return false;}
      const previous=this.lock;this.lock=lock;
      if(previous&&previous!==lock)void previous.release().catch(()=>{});
      lock.addEventListener('release',()=>{if(this.lock===lock)this.lock=null;},{once:true});
      return !lock.released;
    }catch{return false;}
  }
  release(){
    ++this.generation;const lock=this.lock;this.lock=null;
    if(lock)void lock.release().catch(()=>{});
  }
}
