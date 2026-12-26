import {AudioOutput} from './audio-output.js?v=20261226-hand1';
import {hostedAssets} from './asset-config.js?v=20261226-hand1';
import {hostedMedia} from './hosted-media.js?v=20261226-hand1';
import {cameraTest} from './features.js?v=20261226-hand1';
import {installCameraPanel} from './camera-panel.js?v=20261226-hand1';
import {describeError} from './errors.js?v=20261226-hand1';
import {Engine} from './engine.js?v=20261226-hand1';
import {Controls} from './controls.js?v=20261226-hand1';
import {savedMedia,saveMedia,forgetMedia} from './store.js?v=20261226-hand1';
import {readLocalFile} from './media-input.js?v=20261226-hand1';
const $=id=>document.getElementById(id),canvas=$('game');
let disk,rom,engine,audio,playing=false,loading=false,frameTimes=[],noticeTimer;
const status=text=>{canvas.dataset.startupStage=text;$('status').textContent=text;$('loadingText').textContent=text;};
const inform=(text,duration=5000)=>{$('hint').textContent=text;$('hint').hidden=false;clearTimeout(noticeTimer);if(playing)noticeTimer=setTimeout(()=>$('hint').hidden=true,duration);};
function panel(show){$('setup').hidden=!show;canvas.tabIndex=show?-1:0;canvas.setAttribute('aria-hidden',String(show));$('menu').setAttribute('aria-expanded',String(show));$('menu').textContent=show?'Close':'Controls';}
function update(){if(disk)$('diskName').textContent=disk.name??'Saved virtuality.hdf';if(rom)$('romName').textContent=rom.name??'Saved A3000 Kickstart';$('start').disabled=loading||(!(disk&&rom)&&!hostedAssets);$('start').textContent=playing?'Restart game':(disk&&rom)||hostedAssets?'Play':'Choose game files';$('menu').hidden=!playing;$('credit').hidden=!playing;}
const controls=new Controls(canvas,state=>engine?.input(state),()=>playing&&!engine?.paused,inform);
$('touchMode').checked=controls.coarse;
function describeControls(){$('quickControls').textContent=controls.coarse?'Move the phone or drag to aim · Hold Walk · Tap Fire':'Mouse aim · W walk · Space fire';$('keyboardHelp').hidden=controls.coarse;}
describeControls();
controls.cameraTest=cameraTest;
controls.camera=installCameraPanel({stage:$('stage'),controls,inform,test:cameraTest,game:()=>({fps:frameTimes.length>2?(frameTimes.length-1)*1000/(performance.now()-frameTimes[0]):null,heartbeat:engine?.heartbeat})});
if(cameraTest){document.querySelector('.eyebrow').textContent='Camera aiming test';$('quickControls').textContent='Press Play, then tap Use camera and turn the phone to aim. Camera pictures stay on this device.';}
$('touchMode').addEventListener('change',e=>{controls.release();controls.coarse=e.target.checked;document.body.classList.toggle('touch',controls.coarse);describeControls();fit();});
window.virtualityApp={get engine(){return engine;},controls,get playing(){return playing;}};
function error(problem){const wasPlaying=playing;loading=false;playing=false;document.body.classList.remove('playing');$('loading').hidden=true;panel(true);const info=describeError(problem);status((wasPlaying?'Game stopped: ':'Could not start: ')+info.summary);$('errorDetails').hidden=false;$('errorText').textContent=problem.details||info.details;update();console.error(problem);}
$('disk').addEventListener('change',e=>{disk=e.target.files[0];update();});$('rom').addEventListener('change',e=>{rom=e.target.files[0];update();});
$('start').addEventListener('click',async()=>{
  if(loading||(!(disk&&rom)&&!hostedAssets))return;
  controls.autoMotion();controls.release();engine?.stop();$('errorDetails').hidden=true;$('errorText').textContent='';loading=true;playing=false;frameTimes=[];status('Starting…');$('loading').hidden=false;update();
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
    // Own the bytes before saving: Android picker handles and stored Blob
    // references must not be rewritten before they have been read.
    disk=new File([hdf],disk?.name||'virtuality.hdf');rom=new File([romBytes],rom?.name||'kickstart.rom');
    if($('remember').checked){try{await saveMedia(disk,rom);}catch{status('Browser storage is unavailable; playing without saving files.');}}
    engine=new Engine(canvas,{status,error,audio,frame:()=>{
      if(!playing){playing=true;loading=false;status('Running');$('loading').hidden=true;panel(false);document.body.classList.add('playing');$('pause').hidden=false;update();fit();controls.begin();}
      const now=performance.now();frameTimes.push(now);while(frameTimes[0]<now-2000)frameTimes.shift();if(frameTimes.length>2)$('fps').textContent=((frameTimes.length-1)*1000/(now-frameTimes[0])).toFixed(1)+' FPS';
    }});
    await engine.start(hdf,romBytes);
  }catch(problem){audio?.close();engine?.stop();error(problem);}
});
$('sound').addEventListener('click',async()=>{if(!audio)return;try{if(!audio.paused&&(audio.context?.state!=='running'||audio.problem))await audio.start();else audio.mute(!audio.muted);}catch(problem){inform('Sound unavailable: '+problem.message);}});
$('menu').addEventListener('click',()=>{const show=$('setup').hidden;if(show)$('controlSettings').open=true;panel(show);controls.release();document.exitPointerLock?.();});
$('fullscreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{inform('Use your browser’s full-screen option, or add this app to the home screen.');}});
$('pause').addEventListener('click',()=>{controls.release();engine?.pause(!engine.paused);$('pause').textContent=engine?.paused?'Resume':'Pause';if(engine?.paused)inform('Paused');else inform('Click or tap the view to continue.');});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing&&engine?.running){controls.release();engine.pause(true);$('pause').textContent='Resume';}});
$('credit').addEventListener('click',()=>{if(!playing)return;controls.pulse('credit');setTimeout(()=>controls.pulse('start',300),700);});
$('useIncluded').addEventListener('click',()=>{disk=rom=undefined;$('disk').value=$('rom').value='';$('diskName').textContent='Choose disk image';$('romName').textContent='Choose ROM';status('');update();});
$('forget').addEventListener('click',async()=>{try{await forgetMedia();disk=rom=undefined;$('disk').value=$('rom').value='';$('diskName').textContent='Choose disk image';$('romName').textContent='Choose ROM';status('Saved files removed from this browser.');update();}catch{status('Could not remove saved files. Check your browser storage settings.');}});
function fit(){const rect=$('stage').getBoundingClientRect(),portrait=controls.coarse&&rect.height>rect.width;const h=Math.max(100,rect.height-(portrait?115:0)),w=Math.min(rect.width,h*416/280);canvas.style.width=w+'px';canvas.style.height=w*280/416+'px';}
new ResizeObserver(fit).observe($('stage'));window.addEventListener('orientationchange',()=>setTimeout(fit,100));
if(hostedAssets){$('localFiles').open=false;$('useIncluded').hidden=false;$('mediaPrivacy').textContent='Use the included files or choose your own.';update();}
try{const saved=await savedMedia();disk=saved.disk;rom=saved.rom;if(disk&&rom)status('');else if(hostedAssets)status('');update();}catch{status(hostedAssets?'':'Choose files to play.');update();}

$('diagnostics').hidden=!new URLSearchParams(location.search).has('debug');
$('diagnostics').addEventListener('click',async()=>{
  if(!engine?.running)return;controls.release();engine.pause(true);$('pause').textContent='Resume';
  try{const report=await engine.diagnostics();const url=URL.createObjectURL(new Blob([JSON.stringify(report)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='virtuality-diagnostics.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}catch(problem){inform(problem.message);}
});
