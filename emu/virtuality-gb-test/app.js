import {AudioOutput} from './audio-output.js?v=20261210-gb2';
import {hostedAssets} from './asset-config.js?v=20261210-gb2';
import {hostedMedia} from './hosted-media.js?v=20261210-gb2';
import {describeError} from './errors.js?v=20261210-gb2';
import {Engine} from './engine.js?v=20261210-gb2';
import {Controls} from './controls.js?v=20261210-gb2';
import {savedMedia,saveMedia,forgetMedia} from './store.js?v=20261210-gb2';
import {readLocalFile} from './media-input.js?v=20261210-gb2';
import {RoomClient} from './room-client.js';
import {relayBase} from './relay-config.js';
const $=id=>document.getElementById(id),canvas=$('game');
let disk,rom,engine,audio,playing=false,loading=false,frameTimes=[],noticeTimer;
let game=new URLSearchParams(location.search).get('game')==='gb'?'gb':'nm',multiplayer=false,bootSequence=0,activeLease=null,lastGeneration=null,roomClockOffset=0;
const status=text=>{canvas.dataset.startupStage=text;$('status').textContent=text;$('loadingText').textContent=text;};
const inform=text=>{$('hint').textContent=text;$('hint').hidden=false;clearTimeout(noticeTimer);if(playing)noticeTimer=setTimeout(()=>$('hint').hidden=true,5000);};
function panel(show){$('setup').hidden=!show;canvas.tabIndex=show?-1:0;canvas.setAttribute('aria-hidden',String(show));$('menu').setAttribute('aria-expanded',String(show));$('menu').textContent=show?'Close':'Controls';}
function update(){if(disk)$('diskName').textContent=disk.name??'Saved virtuality.hdf';if(rom)$('romName').textContent=rom.name??'Saved A3000 Kickstart';$('start').disabled=loading||(!(disk&&rom)&&!hostedAssets);$('start').textContent=playing?'Restart game':(disk&&rom)||hostedAssets?'Play':'Choose game files';$('start').hidden=multiplayer;$('room').hidden=!multiplayer;$('menu').hidden=!playing;$('credit').hidden=!playing||(multiplayer&&game==='nm');$('pause').hidden=!playing||multiplayer;$('leaveGame').hidden=!playing||!activeLease;}
const controls=new Controls(canvas,state=>engine?.input(state),()=>playing&&!engine?.paused,inform);
$('touchMode').checked=controls.coarse;
function describeControls(){$('quickControls').textContent=controls.coarse?'Drag to aim · Hold Walk · Tap Fire':'Mouse aim · W walk · Space fire';$('keyboardHelp').hidden=controls.coarse;}
describeControls();
$('touchMode').addEventListener('change',e=>{controls.release();controls.coarse=e.target.checked;document.body.classList.toggle('touch',controls.coarse);describeControls();fit();});
window.virtualityApp={get engine(){return engine;},controls,get playing(){return playing;},get room(){return room;}};
function error(problem){const wasPlaying=playing;loading=false;playing=false;document.body.classList.remove('playing');$('loading').hidden=true;panel(true);const info=describeError(problem);status((wasPlaying?'Game stopped: ':'Could not start: ')+info.summary);$('errorDetails').hidden=false;$('errorText').textContent=problem.details||info.details;update();console.error(problem);}
$('disk').addEventListener('change',e=>{disk=e.target.files[0];update();});$('rom').addEventListener('change',e=>{rom=e.target.files[0];update();});
const titles={nm:'Dactyl Nightmare',gb:'Grid Busters'},years={nm:'1991',gb:'1993'}; // GB's own log: (c) W. Industries Ltd. 1993
function chooseGame(value){if(playing||loading||multiplayer)return;game=value;showGame();}
function showGame(){$('gameNm').setAttribute('aria-pressed',String(game==='nm'));$('gameGb').setAttribute('aria-pressed',String(game==='gb'));$('title').textContent=titles[game];$('edition').textContent=titles[game].toUpperCase()+' / '+years[game];$('eyebrow').textContent=years[game]+' · Virtuality 1000CS';$('game').setAttribute('aria-label',titles[game]+' game. Click for mouse look; W walks, Space fires, Escape releases.');$('state').textContent=titles[game].toUpperCase();document.title='Virtuality · '+titles[game];}
$('gameNm').addEventListener('click',()=>chooseGame('nm'));$('gameGb').addEventListener('click',()=>chooseGame('gb'));chooseGame(game);
async function startGame(network=null){
  if(loading||(!(disk&&rom)&&!hostedAssets))return;
  // A room decides its game for every pod; a solo pod plays the chosen one.
  const playGame=network?.game??game;if(network){game=playGame;showGame();}
  const sequence=++bootSequence;
  controls.release();engine?.stop();$('errorDetails').hidden=true;$('errorText').textContent='';loading=true;playing=false;frameTimes=[];status('Starting…');$('loading').hidden=false;update();
  try{
    audio=new AudioOutput(info=>{canvas.dataset.audio=JSON.stringify(info);$('sound').textContent=info.error||(!info.paused&&info.state!=='running')?'Enable sound':info.muted?'Unmute':'Mute';$('sound').setAttribute('aria-pressed',String(info.muted));});
    $('sound').hidden=false;try{await audio.start();}catch(problem){inform('Sound unavailable: '+problem.message);}
    let hdf,romBytes;
    if(disk&&rom){
      status('Reading your game hard disk on this device…');
      hdf=await readLocalFile(disk,'game hard disk',status);
      status('Reading your Kickstart ROM on this device…');
      romBytes=await readLocalFile(rom,'Kickstart ROM',status);
    }else{
      status('Downloading game files…');
      ({hdf,romBytes}=await hostedMedia(hostedAssets,status));
    }
    if(sequence!==bootSequence)return;
    // Own the bytes before saving: Android picker handles and stored Blob
    // references must not be rewritten before they have been read.
    disk=new File([hdf],disk?.name||'virtuality.hdf');rom=new File([romBytes],rom?.name||'kickstart.rom');
    if($('remember').checked){try{await saveMedia(disk,rom);}catch{status('Browser storage is unavailable; playing without saving files.');}}
    if(sequence!==bootSequence)return;
    engine=new Engine(canvas,{status,error:problem=>{if(network){room.leave();stopRound(problem.message);}error(problem);},audio,networkEvent:event=>{
      if(!activeLease||activeLease.generation!==network?.generation)return;
      if(event.type==='loaded')room.command('loaded');
      else if(event.type==='native')room.command('native',{native:event.native});
      else if(event.type==='telemetry')room.command('telemetry',{telemetry:event.telemetry});
      else if(event.type==='round-closed')stopRound(event.reason||'Round complete. Join the wait-list to play again.');
    },frame:()=>{
      if(!playing){playing=true;loading=false;status('Running');$('loading').hidden=true;panel(false);document.body.classList.add('playing');update();fit();inform(network?'Waiting for all pods to load…':playGame==='gb'?'Click to aim · C credit · Enter start · Space/W buttons':controls.coarse?'Drag to aim · Hold Walk · Tap Fire':'Click to aim · W walk · Space fire');controls.changed();}
      const now=performance.now();frameTimes.push(now);while(frameTimes[0]<now-2000)frameTimes.shift();if(frameTimes.length>2)$('fps').textContent=((frameTimes.length-1)*1000/(now-frameTimes[0])).toFixed(1)+' FPS';
    }});
    await engine.start(hdf,romBytes,network,playGame);
  }catch(problem){if(sequence!==bootSequence)return;audio?.close();engine?.stop();if(network){room.leave();activeLease=null;}error(problem);}
}
$('start').addEventListener('click',()=>startGame());
$('sound').addEventListener('click',async()=>{if(!audio)return;try{if(!audio.paused&&(audio.context?.state!=='running'||audio.problem))await audio.start();else audio.mute(!audio.muted);}catch(problem){inform('Sound unavailable: '+problem.message);}});
$('menu').addEventListener('click',()=>{const show=$('setup').hidden;if(show)$('controlSettings').open=true;panel(show);controls.release();document.exitPointerLock?.();});
$('fullscreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{inform('Use your browser’s full-screen option, or add this app to the home screen.');}});
$('pause').addEventListener('click',()=>{controls.release();engine?.pause(!engine.paused);$('pause').textContent=engine?.paused?'Resume':'Pause';if(engine?.paused)inform('Paused');else inform('Click or tap the view to continue.');});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&(playing||loading)){controls.release();if(activeLease){room.leave();stopRound('You left the round when the page moved to the background.');}else if(engine?.running){engine.pause(true);$('pause').textContent='Resume';}}});
$('credit').addEventListener('click',()=>{if(!playing)return;controls.pulse('credit');setTimeout(()=>controls.pulse('start',300),700);});
$('useIncluded').addEventListener('click',()=>{disk=rom=undefined;$('disk').value=$('rom').value='';$('diskName').textContent='Choose disk image';$('romName').textContent='Choose ROM';status('');update();});
$('forget').addEventListener('click',async()=>{try{await forgetMedia();disk=rom=undefined;$('disk').value=$('rom').value='';$('diskName').textContent='Choose disk image';$('romName').textContent='Choose ROM';status('Saved files removed from this browser.');update();}catch{status('Could not remove saved files. Check your browser storage settings.');}});
function fit(){const rect=$('stage').getBoundingClientRect(),portrait=controls.coarse&&rect.height>rect.width;const h=Math.max(100,rect.height-(portrait?115:0)),w=Math.min(rect.width,h*416/280);canvas.style.width=w+'px';canvas.style.height=w*280/416+'px';}
new ResizeObserver(fit).observe($('stage'));window.addEventListener('orientationchange',()=>setTimeout(fit,100));
if(hostedAssets){$('localFiles').open=false;$('useIncluded').hidden=false;$('mediaPrivacy').textContent='Use the included files or choose your own.';update();}
try{const saved=await savedMedia();disk=saved.disk;rom=saved.rom;if(disk&&rom)status('');else if(hostedAssets)status('');update();}catch{status(hostedAssets?'':'Choose files to play.');update();}

$('diagnostics').hidden=!new URLSearchParams(location.search).has('debug');
$('diagnostics').addEventListener('click',async()=>{
  if(!engine?.running)return;controls.release();if(!activeLease){engine.pause(true);$('pause').textContent='Resume';}
  try{const report=await engine.diagnostics();const url=URL.createObjectURL(new Blob([JSON.stringify(report)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='virtuality-diagnostics.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}catch(problem){inform(problem.message);}
});
function stopRound(reason){
  ++bootSequence;controls.release();engine?.stop();audio?.close();activeLease=null;playing=loading=false;document.body.classList.remove('playing');$('loading').hidden=true;panel(true);$('state').textContent=titles[game].toUpperCase();$('fps').textContent='';status(reason);update();
}
const podColors={red:'#ed6865',yellow:'#ead271',blue:'#6caff0',orange:'#eda069'};
function showRoom(snapshot,own){
  roomClockOffset=snapshot.now-(performance.timeOrigin+performance.now());
  if(activeLease&&snapshot.generation!==activeLease.generation)stopRound(snapshot.lastRound?.reason||'Round complete. Join the wait-list to play again.');
  lastGeneration=snapshot.generation;
  $('pods').replaceChildren(...snapshot.pods.map(p=>{
    const card=document.createElement('div');card.className='pod';card.style.setProperty('--pod-color',podColors[p.color]);
    const label=document.createElement('strong');label.textContent=p.label;
    const person=document.createElement('span');person.textContent=p.name||'Available';
    const state=document.createElement('span');state.textContent=p.state==='next-round'?'Available next round':p.state;
    card.append(label,person,state);return card;
  }));
  const p=own.pod;
  $('joinRoom').hidden=Boolean(p||own.position);$('readyRoom').hidden=p?.state!=='offered';$('leaveRoom').hidden=!p&&!own.position;
  $('displayName').disabled=Boolean(p||own.position);
  $('waitList').replaceChildren(...snapshot.queue.map(s=>{const li=document.createElement('li');li.textContent=s.name+(s.reconnecting?' · reconnecting':'');return li;}));
  if(p?.state==='offered')$('roomStatus').textContent=p.label+' offered. Choose Ready to load the original game.';
  else if(p)$('roomStatus').textContent=({loading:'Loading your pod…',ready:'Waiting for the other pods…',playing:'Round in progress',ending:'The original game is finishing the round…'})[p.state]||'Waiting for all pods…';
  else if(own.position)$('roomStatus').textContent='Wait-list position '+own.position+(snapshot.waitingTotal>12?' of '+snapshot.waitingTotal:'');
  else $('roomStatus').textContent='Join the wait-list for the next round.';
  if(activeLease&&p)$('state').textContent=p.label+' · '+own.name;
  const r=snapshot.lastRound;
  if(snapshot.game&&snapshot.game!==game&&!playing&&!loading){game=snapshot.game;showGame();}
  $('roundResults').textContent=!r?'':r.reason?'Previous round ended: '+r.reason:r.agree?'Round complete · '+r.players.map(p=>p.name+': '+p.scores[p.node-1]+' kills / '+p.deaths+' deaths').join(' · '):'Round ended with different native score reports. Results need investigation.';
  update();
}
const room=new RoomClient({state:showRoom,event:event=>{
  if(event.type==='start'&&activeLease?.generation===event.generation){engine?.roundStart(event.at);inform('Pods ready · round starting…');}
  else if(event.type==='abort')stopRound(event.reason);
},error:problem=>{if(activeLease)stopRound(problem.message);$('roomStatus').textContent=problem.message;}},relayBase);
function chooseMode(value){if(playing||loading)return;multiplayer=value;document.body.classList.toggle('multiplayer',value);$('soloMode').setAttribute('aria-pressed',String(!value));$('multiMode').setAttribute('aria-pressed',String(value));if(!value)room.leave();update();}
$('soloMode').addEventListener('click',()=>chooseMode(false));$('multiMode').addEventListener('click',()=>chooseMode(true));
$('joinRoom').addEventListener('click',async()=>{try{if(!(disk&&rom)&&!hostedAssets){$('localFiles').open=true;throw Error('Choose game files before joining.');}await room.join($('displayName').value);}catch(e){$('roomStatus').textContent=e.message;}});
$('readyRoom').addEventListener('click',()=>{try{if(activeLease)return;activeLease=room.network();room.command('ready');startGame(activeLease);}catch(e){$('roomStatus').textContent=e.message;}});
for(const id of ['leaveRoom','leaveGame'])$(id).addEventListener('click',()=>{room.leave();if(activeLease)stopRound('You left the round.');});
window.addEventListener('pagehide',()=>{controls.release();engine?.stop();room.close();});
setInterval(()=>{const p=room.own?.pod;if(p?.state==='offered')$('readyRoom').textContent='Ready · '+Math.max(0,Math.ceil((p.deadline-performance.timeOrigin-performance.now()-roomClockOffset)/1000))+'s';},500);
