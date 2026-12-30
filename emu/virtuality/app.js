import {AudioOutput} from './audio-output.js?v=20261230-logo2';
import {hostedAssets} from './asset-config.js?v=20261230-logo2';
import {hostedMedia} from './hosted-media.js?v=20261230-logo2';
import {describeError} from './errors.js?v=20261230-logo2';
import {Engine} from './engine.js?v=20261230-logo2';
import {Controls} from './controls.js?v=20261230-logo2';
import {savedMedia,saveMedia,forgetMedia} from './store.js?v=20261230-logo2';
import {readLocalFile} from './media-input.js?v=20261230-logo2';
import {RoomClient} from './room-client.js?v=20261230-logo2';
import {podColors,podSlot,soloColor} from './pod-colors.js?v=20261230-logo2';
import {ScreenAwake} from './screen-awake.js?v=20261230-logo2';
import {relayBase} from './relay-config.js';
import {cameraTest} from './features.js?v=20261230-logo2';
import {installCameraPanel} from './camera-panel.js?v=20261230-logo2';
import {randomName,cleanName,nameKey,loadName,saveName} from './names.js?v=20261230-logo2';
import {qrSVG} from './qr.js?v=20261230-logo2';
import {inviteURL,playMode} from './share.js?v=20261230-logo2';
import {PodScene,wordmark} from './pod-scene.js?v=20261230-logo2';
import {speedLabel} from './speed-meter.js?v=20261230-logo2';
const $=id=>document.getElementById(id),canvas=$('game');
let disk,rom,engine,audio,playing=false,loading=false,frameTimes=[],noticeTimer,fpsText='',speedText='';
// Drawn frames per second, then the emulated Amiga's speed: below 100% the game's own clock runs slow.
function showRate(){$('fps').textContent=[fpsText,speedText].filter(Boolean).join(' · ');}
$('wordmark').setAttribute('d',wordmark);
const screenAwake=new ScreenAwake();
// The 3-D room: all four pods, then the player's pod, then into its headset once the game draws.
const podScene=PodScene.create($('podScene'),{box:$('podSceneBox'),stage:$('stage'),game:canvas});
document.body.classList.toggle('no-pod-scene',!podScene);
// Solo keeps the original Startup-Sequence's su1. This selection is local
// to the camera and never reserves a place in the multiplayer room.
function selectSoloPod(){
  const color=soloColor();
  accent(color);
  podScene?.setRoom(idlePods,podSlot(color));
}
const idlePods=Object.values(podColors).map((color,i)=>({node:i+1,color,taken:false,state:'available'}));
let multiplayer=true,joining=false,bootSequence=0,activeLease=null;
const hasMedia=()=>Boolean((disk&&rom)||hostedAssets);
const status=text=>{canvas.dataset.startupStage=text;$('status').textContent=text;$('loadingText').textContent=text;};
const inform=(text,duration=5000)=>{$('hint').textContent=text;$('hint').hidden=false;clearTimeout(noticeTimer);if(playing)noticeTimer=setTimeout(()=>$('hint').hidden=true,duration);};
function panel(show){$('setup').hidden=!show;canvas.tabIndex=show?-1:0;canvas.setAttribute('aria-hidden',String(show));$('menu').setAttribute('aria-expanded',String(show));$('menu').textContent=show?'Close':'Controls';}
function update(){
  if(disk)$('diskName').textContent=disk.name??'Saved virtuality.hdf';
  if(rom)$('romName').textContent=rom.name??'Saved A3000 Kickstart';
  $('modes').hidden=joining||playing||loading;
  $('multiMode').disabled=$('soloMode').disabled=!hasMedia();
  $('waiting').hidden=!joining;
  $('playerSettings').hidden=joining||playing;
  $('localFiles').hidden=joining;
  $('restart').hidden=!playing||multiplayer;
  $('restart').disabled=!hasMedia()||loading;
  $('room').hidden=!multiplayer||!(joining||playing);
  $('menu').hidden=!playing;
  $('credit').hidden=$('pause').hidden=!playing||multiplayer;
  $('leaveGame').hidden=!playing;
  $('leaveGame').textContent=multiplayer?'Leave round':'Leave game';
  layout();
}
const controls=new Controls(canvas,state=>engine?.input(state),()=>playing&&!engine?.paused,inform);
const shortLandscape=matchMedia('(orientation: landscape) and (max-height: 600px)'),homes=new Map();
$('touchMode').checked=controls.coarse;
$('directConnections').addEventListener('change',e=>engine?.rtc?.setEnabled(e.target.checked));
function describeControls(){$('quickControls').textContent=controls.coarse?'Move the phone or drag to aim · Hold Walk · Tap Fire':'Mouse aim · W walk · Space fire';$('keyboardHelp').hidden=controls.coarse;}
describeControls();
controls.cameraTest=cameraTest;
controls.camera=installCameraPanel({stage:$('stage'),controls,inform,test:cameraTest,game:()=>({fps:frameTimes.length>2?(frameTimes.length-1)*1000/(performance.now()-frameTimes[0]):null,heartbeat:engine?.heartbeat})});
if(cameraTest)$('quickControls').textContent='Choose a mode, then tap Use camera and turn the phone to aim. Camera pictures stay on this device.';
$('touchMode').addEventListener('change',e=>{controls.release();controls.coarse=e.target.checked;document.body.classList.toggle('touch',controls.coarse);describeControls();fit();});
window.virtualityApp={get engine(){return engine;},controls,get playing(){return playing;},get room(){return room;},get podScene(){return podScene;}};
function error(problem){
  const wasPlaying=playing;
  if(activeLease)room.leave();
  const info=describeError(problem);
  stopRound((wasPlaying?'Game stopped: ':'Could not start: ')+info.summary);
  $('errorDetails').hidden=false;$('errorText').textContent=problem.details||info.details;
  console.error(problem);
}
$('disk').addEventListener('change',e=>{disk=e.target.files[0];update();});$('rom').addEventListener('change',e=>{rom=e.target.files[0];update();});
// Start all gesture-gated APIs before waiting for files or the room's offer.
function launch(networked){
  if(joining||loading||!hasMedia()||(playing&&(multiplayer||networked)))return;
  const name=cleanName($('displayName').value);
  if(networked&&!name){$('playerSettings').open=true;$('displayName').focus();status('Use a display name of 1–24 characters.');return;}
  multiplayer=networked;
  document.body.classList.toggle('multiplayer',multiplayer);
  $('errorDetails').hidden=true;$('errorText').textContent='';$('roundResults').textContent='';status('');
  engine?.stop();engine=null;
  controls.autoMotion();
  const output=audio=new AudioOutput(info=>{
    canvas.dataset.audio=JSON.stringify(info);
    $('sound').textContent=info.error||(!info.paused&&info.state!=='running')?'Enable sound':info.muted?'Unmute':'Mute';
    $('sound').setAttribute('aria-pressed',String(info.muted));
  });
  $('sound').hidden=false;
  output.start().catch(problem=>{if(audio===output)inform('Sound unavailable: '+problem.message);});
  if(!fullscreenElement()&&fullscreenAvailable)void toggleFullscreen();
  if(multiplayer){setName(name);void joinRoom(name);}
  else{selectSoloPod();void startGame();}
}
async function startGame(network=null){
  const sequence=++bootSequence;screenAwake.release();
  if(network)void screenAwake.acquire().then(held=>{
    if(sequence!==bootSequence||!activeLease)return;canvas.dataset.screenAwake=held?'held':'unavailable';
    room.command('telemetry',{telemetry:{kind:'screen-awake',held}});
    if(!held)inform('Keep your screen awake while joining and playing.');
  });
  controls.release();loading=true;playing=false;frameTimes=[];fpsText=speedText='';showRate();status('Starting…');$('loading').hidden=false;update();
  $('pause').textContent='Pause';
  podScene?.toStage();
  try{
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
    engine=new Engine(canvas,{status,error,audio,networkEvent:event=>{
      if(!activeLease||activeLease.generation!==network?.generation)return;
      if(event.type==='loaded')room.command('loaded');
      else if(event.type==='native')room.command('native',{native:event.native});
      else if(event.type==='telemetry')room.command('telemetry',{telemetry:event.telemetry});
      else if(event.type==='round-closed')stopRound(event.reason||'Round complete.');
    },frame:()=>{
      if(sequence!==bootSequence)return;
      if(podScene?.staged)podScene.capture(canvas);
      if(!playing){playing=true;loading=false;status('Running');$('loading').hidden=true;panel(false);document.body.classList.add('playing');update();fit();controls.begin();if(network)inform('Waiting for all pods to load…');}
      const now=performance.now();frameTimes.push(now);while(frameTimes[0]<now-2000)frameTimes.shift();if(frameTimes.length>2){fpsText=((frameTimes.length-1)*1000/(now-frameTimes[0])).toFixed(1)+' FPS';showRate();}
    },speed:value=>{speedText=speedLabel(value);showRate();}});
    await engine.start(hdf,romBytes,network);
  }catch(problem){if(sequence===bootSequence)error(problem);}
}
$('sound').addEventListener('click',async()=>{if(!audio)return;try{if(!audio.paused&&(audio.context?.state!=='running'||audio.problem))await audio.start();else audio.mute(!audio.muted);}catch(problem){inform('Sound unavailable: '+problem.message);}});
for(const id of ['railMenu','resume'])$(id).addEventListener('click',()=>$('menu').click());
// Solo only: in multiplayer the room starts the round.
$('railCredit').addEventListener('click',()=>{if(playing&&!multiplayer)controls.pulse('credit');});
$('railStart').addEventListener('click',()=>{if(playing&&!multiplayer)controls.pulse('start',300);});
$('menu').addEventListener('click',()=>{const show=$('setup').hidden;if(show)$('controlSettings').open=true;panel(show);if(show&&document.body.classList.contains('compact'))$('setup').scrollTop=0;controls.release();document.exitPointerLock?.();});
const fullscreenAvailable=document.fullscreenEnabled||document.webkitFullscreenEnabled;
const fullscreenElement=()=>document.fullscreenElement||document.webkitFullscreenElement;
async function toggleFullscreen(){
  const root=document.documentElement;
  try{
    if(fullscreenElement())await (document.exitFullscreen||document.webkitExitFullscreen).call(document);
    else await (root.requestFullscreen||root.webkitRequestFullscreen).call(root);
  }catch{if(playing)inform('Use your browser’s full-screen option, or add this app to the home screen.');}
}
$('fullscreen').addEventListener('click',toggleFullscreen);
function fullscreenLabel(){
  document.body.classList.toggle('fullscreen',Boolean(fullscreenElement()));
  const label=fullscreenElement()?'Exit full screen':'Full screen';
  $('fullscreen').textContent=label;$('fullscreen').setAttribute('aria-label',label);
}
for(const type of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(type,fullscreenLabel);
$('pause').addEventListener('click',()=>{controls.release();engine?.pause(!engine.paused);$('pause').textContent=engine?.paused?'Resume':'Pause';if(engine?.paused)inform('Paused');else inform('Click or tap the view to continue.');});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&(playing||loading||joining)){controls.release();if(activeLease||joining){room.leave();stopRound('You left the round when the page moved to the background.');}else if(engine?.running){engine.pause(true);$('pause').textContent='Resume';}}});
$('credit').addEventListener('click',()=>{if(!playing)return;controls.pulse('credit');setTimeout(()=>controls.pulse('start',300),700);});
$('useIncluded').addEventListener('click',()=>{disk=rom=undefined;$('disk').value=$('rom').value='';$('diskName').textContent='Choose disk image';$('romName').textContent='Choose ROM';status('');update();});
$('forget').addEventListener('click',async()=>{try{await forgetMedia();disk=rom=undefined;$('disk').value=$('rom').value='';$('diskName').textContent='Choose disk image';$('romName').textContent='Choose ROM';status('Saved files removed from this browser.');update();}catch{status('Could not remove saved files. Check your browser storage settings.');}});
function fit(){layout();const rect=$('stage').getBoundingClientRect(),portrait=controls.coarse&&rect.height>rect.width;const h=Math.max(100,rect.height-(portrait?115:0)),w=Math.min(rect.width,h*416/280);canvas.style.width=w+'px';canvas.style.height=w*280/416+'px';}
new ResizeObserver(fit).observe($('stage'));window.addEventListener('orientationchange',()=>setTimeout(fit,100));
if(hostedAssets){$('localFiles').open=false;$('useIncluded').hidden=false;$('mediaPrivacy').textContent='Use the included files or choose your own.';}
try{const saved=await savedMedia();disk=saved.disk;rom=saved.rom;if(disk&&rom)$('localFiles').open=false;update();}catch{status(hostedAssets?'':'Choose files to play.');update();}

$('diagnostics').hidden=!new URLSearchParams(location.search).has('debug');
$('diagnostics').addEventListener('click',async()=>{
  if(!engine?.running)return;controls.release();if(!activeLease){engine.pause(true);$('pause').textContent='Resume';}
  try{const report=await engine.diagnostics();const url=URL.createObjectURL(new Blob([JSON.stringify(report)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='virtuality-diagnostics.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}catch(problem){inform(problem.message);}
});
function stopRound(reason){
  ++bootSequence;screenAwake.release();if(controls.camera?.active)controls.camera.stop();controls.release();
  activeLease=null;joining=playing=loading=false;
  accent(null);podScene?.setRoom(idlePods,null);
  $('hint').hidden=$('sound').hidden=true;
  document.body.classList.remove('playing');
  $('loading').hidden=true;panel(true);$('state').textContent='DACTYL NIGHTMARE';$('fps').textContent='';status(reason);update();
  $('setup').scrollTop=0;
  // Lay out the return destination before starting the reverse sweep, but
  // capture the game's final image before disposing its renderer.
  podScene?.leaveStage(canvas);
  if(engine)engine.stop();else audio?.close();
  engine=audio=null;
}
// Page accents follow the assigned pod; neutral gray otherwise.
function accent(color){
  const value=podColors[color],root=document.documentElement;
  document.querySelector('meta[name="theme-color"]').content=value||'#b3bbc1';
  if(value){root.style.setProperty('--accent',value);root.dataset.pod=color;}
  else{root.style.removeProperty('--accent');delete root.dataset.pod;}
}
function showRoom(snapshot,own){
  if(!multiplayer)return;
  if(activeLease&&snapshot.generation!==activeLease.generation){
    stopRound(snapshot.lastRound?.reason||'Round complete.');
  }
  const r=snapshot.lastRound;
  $('roundResults').textContent=!r?'':r.reason?'Previous round ended: '+r.reason:r.agree?'Round complete · '+r.players.map(p=>p.name+': '+p.scores[p.node-1]+' kills / '+p.deaths+' deaths').join(' · '):'Round ended with different native score reports. Results need investigation.';
  if(!joining&&!activeLease)return;
  $('pods').replaceChildren(...snapshot.pods.map(p=>{
    const card=document.createElement('div');card.className='pod'+(own.pod?.node===p.node?' mine':'');card.style.setProperty('--pod-color',podColors[p.color]);
    const label=document.createElement('strong');label.textContent=p.label;
    const person=document.createElement('span');
    person.textContent=p.name||(p.state==='next-round'?'Available next round':'Available');
    card.append(label,person);
    if(p.name){
      const state=document.createElement('span');state.textContent=p.state;
      card.append(state);
    }
    return card;
  }));
  const p=own.pod;accent(p?.color);
  podScene?.setRoom(snapshot.pods.map(x=>({node:podSlot(x.color),color:podColors[x.color],state:x.state,taken:Boolean(x.name)})),p?podSlot(p.color):null);
  $('waitList').replaceChildren(...snapshot.queue.map(s=>{const li=document.createElement('li');li.textContent=s.name+(s.reconnecting?' · reconnecting':'');return li;}));
  if(own.position)$('roomStatus').textContent='Wait-list position '+own.position+(snapshot.waitingTotal>12?' of '+snapshot.waitingTotal:'');
  if(p)$('state').textContent=p.label+' · '+own.name;
  // Only a current Multiplayer tap can accept an offer. A queued player
  // receives it in a later snapshot, possibly from the next generation.
  if(joining&&p?.state==='offered'){
    joining=false;
    activeLease=room.network();
    room.command('ready');
    void startGame(activeLease);
  }
}
async function joinRoom(name){
  const sequence=++bootSequence;
  joining=true;
  $('roomStatus').textContent='Joining as '+name+'…';
  $('pods').replaceChildren();$('waitList').replaceChildren();
  update();
  try{
    await room.join(name);
  }catch(problem){if(sequence===bootSequence)stopRound(problem.message);}
}
const room=new RoomClient({state:showRoom,event:event=>{
  if(event.type==='start'&&activeLease?.generation===event.generation){
    engine?.roundStart(event.at);inform('Pods ready · round starting…');
    // The board's first image normally took the camera into the headset already.
    podScene?.enter();
  }
  else if(event.type==='abort'&&activeLease?.generation===event.generation)stopRound(event.reason);
},error:problem=>{if(joining||activeLease)stopRound(problem.message);}},relayBase);
for(const id of ['leaveRoom','leaveGame'])$(id).addEventListener('click',()=>{
  if(multiplayer)room.leave();
  stopRound('');
});
window.addEventListener('pagehide',()=>{screenAwake.release();if(controls.camera?.active)controls.camera.stop();controls.release();engine?.stop();room.close();});

// Default display name: a random adjective and animal, kept in this browser
// with any name the player types for later rounds.
const nameStore=(()=>{try{return localStorage;}catch{return null;}})(),nameSlot=nameKey(location.search);
function setName(name){
  $('displayName').value=$('playerName').textContent=name;
  saveName(nameStore,nameSlot,name);
}
setName(loadName(nameStore,nameSlot)||randomName());
$('displayName').addEventListener('input',()=>saveName(nameStore,nameSlot,$('displayName').value));
$('displayName').addEventListener('change',()=>setName(cleanName($('displayName').value)||loadName(nameStore,nameSlot)||randomName()));
$('newName').addEventListener('click',()=>{let name;do name=randomName();while(name===$('displayName').value);setName(name);});

// Phones held sideways drop the top and bottom bars: the game takes the full
// height, Walk and Fire sit in side rails and the bar controls move to the menu.
document.body.classList.toggle('no-fullscreen',!fullscreenAvailable);
function dock(compact){
  const moves=[['share',document.querySelector('.rail-top')],['fullscreen',document.querySelector('.rail-top')],['state',$('gameStatus')],['connectionStatus',$('gameStatus')],['fps',$('gameStatus')],
    ...['sound','pause','leaveGame','endPreview'].map(id=>[id,$('gameActions')])];
  for(const [id,target] of moves){
    const element=$(id);if(!element)continue;
    if(compact&&!homes.has(element)){const mark=document.createComment(id);element.before(mark);homes.set(element,mark);target.append(element);}
    else if(!compact&&homes.has(element)){homes.get(element).replaceWith(element);homes.delete(element);}
  }
}
function layout(){
  const compact=playing&&controls.coarse&&shortLandscape.matches;
  if(document.body.classList.contains('compact')===compact)return;
  document.body.classList.toggle('compact',compact);dock(compact);
}
shortLandscape.addEventListener('change',()=>fit());

// Invite: a QR code of this page in multiplayer mode, the link, and the system share sheet.
let invite='';
$('share').addEventListener('click',()=>{
  invite=inviteURL(location.href);
  $('shareCode').innerHTML=qrSVG(invite); // markup built only from numbers
  $('shareLink').textContent=invite;$('shareSystem').hidden=!navigator.share;$('shareStatus').textContent='';
  if(document.pointerLockElement)document.exitPointerLock();
  $('shareDialog').showModal();
});
$('shareSystem').addEventListener('click',async()=>{
  try{await navigator.share({title:document.title,text:'Play Virtuality Dactyl Nightmare with me: open the link and tap Multiplayer.',url:invite});}
  catch(error){if(error.name!=='AbortError')$('shareStatus').textContent='Sharing did not work here. Copy the link instead.';}
});
$('copyLink').addEventListener('click',async()=>{
  try{await navigator.clipboard.writeText(invite);$('shareStatus').textContent='Link copied.';}
  catch{getSelection().selectAllChildren($('shareLink'));$('shareStatus').textContent='Select the link and copy it.';}
});
$('closeShare').addEventListener('click',()=>$('shareDialog').close());
$('shareDialog').addEventListener('click',event=>{if(event.target===$('shareDialog'))$('shareDialog').close();});
$('restart').addEventListener('click',()=>launch(false));
$('soloMode').addEventListener('click',()=>launch(false));
$('multiMode').addEventListener('click',()=>launch(true));
// Deep links emphasize a mode without joining or starting before the tap.
$(playMode(location.search)==='solo'?'soloMode':'multiMode').classList.add('primary');
podScene?.setRoom(idlePods,null);
podScene?.show(true);
