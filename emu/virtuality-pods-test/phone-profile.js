import {GraphicsProfile} from './graphics-profile.js?v=20261231-frames6';
import {coreLines} from './core-profile.js?v=20261231-frames6';
// Opt-in, local timings. Never include credentials, media, guest data or inputs.
const warmup=10000,duration=15000;
const fixed=n=>n.toFixed(1);
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
function p95(xs){
  const sorted=xs.slice().sort((a,b)=>a-b);
  return sorted[Math.ceil(xs.length*.95)-1];
}

export class PhoneProfile {
  constructor(network,now,progress,ready,mode='1'){
    this.mode=mode;
    this.network=network;this.now=now;this.progress=progress;this.ready=ready;
    this.start=now();this.podFrames=0;this.done=false;this.resetWindow();
  }
  resetWindow(){
    this.graphics=this.mode==='graphics'||this.mode==='frames'?new GraphicsProfile():null;
    this.warmupStart=null;this.first=null;this.gaps=[];this.board=[];this.draws=[];this.finish=[];this.lastDraw=null;
  }
  pod(now){
    if(this.done||this.warmupStart!==null)return;
    this.podStart??=now;this.podEnd=now;this.podFrames++;
  }
  draw(boardMs,drawMs,finishMs,trace,begin,decoded){
    if(this.done)return;
    const now=this.now();
    this.firstPicture??=now;
    if(!this.first)return;
    if(this.lastDraw!==null)this.gaps.push(now-this.lastDraw);
    this.graphics?.draw(trace,begin,decoded,performance.timeOrigin+now);
    this.lastDraw=now;
    this.board.push(boardMs);this.draws.push(drawMs);this.finish.push(finishMs);
  }
  speed(data,underruns){
    if(this.done||!data.profile||this.firstPicture===undefined)return;
    if(!this.first){
      // Start on the first eligible foreground tick after the camera flight.
      // Wait for a complete worker snapshot before taking any counter baselines.
      // Queued worker messages can arrive close together on a busy phone.
      // Give the player the full countdown on the visible page as well.
      if(this.warmupStart===null){
        this.warmupStart=data.activeMs;this.warmupShown=this.now();
      }
      const remaining=warmup-Math.min(data.activeMs-this.warmupStart,this.now()-this.warmupShown);
      if(remaining>0){this.progress(Math.ceil(remaining/1000),true);return;}
      this.first=data;this.audioStart=underruns;this.windowStart=this.now();
    }
    const active=data.activeMs-this.first.activeMs;
    if(active<duration){this.progress(Math.ceil((duration-active)/1000),false);return;}
    const calls=data.frame-this.first.frame;
    if(calls<=0)return;
    this.done=true;
    const elapsed=this.now()-this.windowStart;
    const cpu=(data.profile.workMs-this.first.profile.workMs)/calls;
    const core=(data.profile.coreMs-this.first.profile.coreMs)/calls;
    const slip=(data.profile.timerSlipMs-this.first.profile.timerSlipMs)/calls;
    const late=(data.profile.late-this.first.profile.late)/calls;
    const excess=(data.profile.excessMs-this.first.profile.excessMs)/calls;
    const rate=calls*20/active;
    const fps=elapsed>0?this.board.length*1000/elapsed:0;
    const lines=[
      'Virtuality · '+(this.network?'Multiplayer':'Solo')+' · '+fixed(active/1000)+' s',
      'Build · '+profileLabel(this.mode),
      'Warm-up excluded · '+fixed((this.first.activeMs-this.warmupStart)/1000)+' s',
      'First game frame '+fixed((this.firstPicture-this.start)/1000)+' s after start',
      this.podFrames>1&&this.podEnd>this.podStart?'Pod intro '+fixed((this.podFrames-1)*1000/(this.podEnd-this.podStart))+' FPS':'Pod intro unavailable',
      'Game '+fixed(fps)+' FPS · Amiga '+Math.round(rate*100)+'%',
      'World '+fixed((data.updates-this.first.updates)*1000/active)+' updates/s',
      'CPU worker '+fixed(cpu)+' ms/call · '+Math.round(late*100)+'% over 20 ms',
      'Amiga core inside worker '+fixed(core)+' ms/call',
      'Call interval '+fixed(active/calls)+' ms · target 20 ms',
      'Mean overrun '+fixed(excess)+' ms · timer slip '+fixed(slip)+' ms',
    ];
    const blocks=this.mode==='blocks'||this.mode==='graphics';
    if(blocks){
      const [instructions,chains,joined]=data.profile.blocks.map((v,i)=>(v-this.first.profile.blocks[i])>>>0);
      const coverage=instructions?100*(chains+joined)/instructions:0;
      lines.push('68030 blocks · '+Math.round(chains/calls)+'/call · '+fixed(coverage)+'% of instructions',
        'Instructions per block '+fixed(chains?1+joined/chains:0)+' · '+Math.round(joined/calls)+' joined/call');
    }
    const quick=this.mode==='speed'||this.mode==='frames';
    if(quick){
      const [registers,memory,hits]=data.profile.quick.map((v,i)=>((v-this.first.profile.quick[i])>>>0)/calls);
      lines.push('Direct FPU per call · '+Math.round(registers)+' register, '+Math.round(memory)+' memory',
        'Reused math results '+fixed(hits)+'/call');
    }
    const dispatch=quick||blocks||this.mode==='dispatch'||this.mode==='dispatch-deep';
    const moves=dispatch||this.mode==='moves'||this.mode==='moves-deep';
    if(dispatch){
      const [reads,writes,batches]=data.profile.dispatch.map((v,i)=>((v-this.first.profile.dispatch[i])>>>0)/calls);
      lines.push('Direct RAM doubles per call · '+Math.round(reads)+' reads, '+Math.round(writes)+' writes',
        'Idle floppy batches '+fixed(batches)+'/call');
    }
    const chip=moves||this.mode==='chip'||this.mode==='chip-deep';
    if(moves){
      const paths=['FP registers','operand reads','stores'].filter((_,i)=>data.profile.moveMask&(1<<i));
      lines.push('Direct dispatch since boot · '+(paths.join(', ')||'none'));
    }
    if(chip){
      const scans=(data.profile.scans-this.first.profile.scans)>>>0;
      lines.push('Bitplane pipeline scans '+fixed(scans/calls)+'/call');
    }
    if(this.mode==='fpu'||chip){
      const ops=['FMOVE','FADD','FMUL','FSUB'].filter((_,i)=>data.profile.fpuMask&(1<<i));
      lines.push('FPU fast paths since boot · '+(ops.join(', ')||'none'));
    }
    lines.push(...coreLines(this.first.profile.probe,data.profile.probe,calls,data.profile.coreMs-this.first.profile.coreMs));
    if(this.gaps.length)lines.push('Frame gap p95 '+fixed(p95(this.gaps))+' ms');
    if(this.board.length){
      lines.push('Mean / p95 in ms per frame');
      for(const [name,values] of [['Graphics worker round trip',this.board],['Draw incl. sync',this.draws],['Of which WebGL sync',this.finish]])
        lines.push(name+' '+fixed(mean(values))+' / '+fixed(p95(values)));
    }
    if(this.graphics)lines.push(...this.graphics.lines(this.gaps.length,xs=>fixed(mean(xs))+' / '+fixed(p95(xs))));
    if(Number.isFinite(underruns)&&Number.isFinite(this.audioStart))lines.push('Audio underruns '+(underruns-this.audioStart));
    // Indicators only. CPU and graphics overlap. Sync includes driver and queue waits.
    const hints=[];
    if(rate<.95){
      if(excess>=(active/calls-20)/2)hints.push(core>=20
        ?'The Amiga core alone averages at least its full 20 ms budget.'
        :'Slow CPU calls account for much of the delay. Check the share over 20 ms.');
      else if(slip>=(active/calls-20)/2)hints.push('The browser often wakes the CPU worker late. This accounts for much of the slowdown.');
      else hints.push('The Amiga runs slowly. Check delays between CPU calls as well as CPU work.');
    }
    if(!this.board.length)hints.push('No completed game frames during the sample.');
    else if(this.graphics)hints.push('Compare CPU turnaround, graphics work and drawing in the frame gap breakdown.');
    else if(mean(this.board)+mean(this.draws)>=40)hints.push(mean(this.board)>mean(this.draws)
      ?'Graphics processing and messaging take most of the frame work.'
      :'Drawing and waiting for WebGL take most of the frame work.');
    if(!hints.length)hints.push('No clear sustained slowdown in these averages. Check the frame gaps or repeat when it slows down.');
    this.ready(lines.join('\n'),hints.join(' '));
  }
}

function profileLabel(mode){
  if(mode==='frames')return 'Graphics stream 6';
  if(mode==='speed')return 'Phone throughput 5';
  if(mode==='graphics')return '68030 blocks 4 (graphics profile)';
  if(mode==='blocks')return '68030 blocks 4';
  if(mode==='dispatch-deep')return 'CPU + RAM 3 (light probe)';
  if(mode==='dispatch')return 'CPU + RAM 3';
  if(mode==='moves-deep')return 'FPU moves + chipset 2 (deep)';
  if(mode==='moves')return 'FPU moves + chipset 2';
  if(mode==='chip-deep')return 'Lean RAM + FPU + chipset 1 (deep)';
  if(mode==='chip')return 'Lean RAM + FPU + chipset 1';
  if(mode==='fpu')return 'Lean RAM + FPU test 1';
  return mode==='lean'?'Lean RAM test 1':mode==='core'?'Amiga core profile':'Standard core';
}

export function installProfile(scene,mode){
  const note=document.createElement('p');
  note.className='small';note.textContent=profileLabel(mode)+' · After the intro, take 10 seconds to face the action. Play for 15 seconds, then tap View report. Timings stay on this device.';
  document.getElementById('start').before(note);
  const badge=document.createElement('button');
  badge.id='profileBadge';badge.hidden=true;
  document.getElementById('stage').append(badge);
  const dialog=document.createElement('dialog');
  dialog.id='profileReport';dialog.setAttribute('aria-labelledby','profileTitle');
  dialog.innerHTML=`<h2 id="profileTitle">Performance report</h2>
    <p></p><textarea readonly aria-label="Timing results" spellcheck="false"></textarea>
    <div><button class="primary">Copy report</button><button>Close</button></div>`;
  document.body.append(dialog);
  const field=dialog.querySelector('textarea'),[copy,close]=dialog.querySelectorAll('button');
  copy.onclick=async()=>{
    try{await navigator.clipboard.writeText(field.value);copy.textContent='Copied';}
    catch{field.focus();field.select();copy.textContent='Select Copy';}
  };
  close.onclick=()=>dialog.close();
  badge.onclick=()=>{document.exitPointerLock?.();dialog.showModal();};
  let current;
  document.addEventListener('visibilitychange',()=>current?.resetWindow());
  return {
    start(network,inRound){
      badge.hidden=true;badge.disabled=true;copy.textContent='Copy report';
      const sample=current=new PhoneProfile(network,()=>performance.now(),(seconds,preparing)=>{
        badge.hidden=false;badge.textContent=(preparing?'Get ready':'Profiling')+' · '+seconds+'s';
      },(text,hint)=>{
        field.value=text;dialog.querySelector('p').textContent=hint;
        badge.disabled=false;badge.hidden=false;badge.textContent='View report';
        if(scene)scene.onDraw=null;
      },mode);
      if(scene)scene.onDraw=now=>sample.pod(now);
      return {
        mode,
        draw:(...args)=>sample.draw(...args),
        resetWindow:()=>sample.resetWindow(),
        speed(data,underruns){
          if(current!==sample||document.hidden||scene?.staged||!inRound())return;
          sample.speed(data,underruns);
          return sample.done;
        },
      };
    },
    stop(){
      if(scene)scene.onDraw=null;
      if(!current?.done)badge.hidden=true;
      current=null;
    },
  };
}
