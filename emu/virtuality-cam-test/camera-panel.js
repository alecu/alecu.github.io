import {CameraAim} from './camera-aim.js?v=20261225-cam1';
// Test-build interface: camera switch, preview and measurements over the game.
export function installCameraPanel({stage,controls,inform,game}){
  const toggle=document.createElement('button');toggle.id='cameraToggle';toggle.textContent='Camera: off';
  const panel=document.createElement('div');panel.id='cameraPanel';panel.hidden=true;
  panel.innerHTML='<video muted playsinline aria-label="Camera preview"></video><div><pre></pre><label>Turn scale <input type="range" min="0.5" max="3" step="0.1" value="1"><output>1.0</output></label><button>Copy results</button></div>';
  stage.append(toggle,panel);
  const video=panel.querySelector('video'),text=panel.querySelector('pre'),scale=panel.querySelector('input');video.muted=true;
  video.title='Tap to show or hide the measurements';video.addEventListener('click',()=>panel.classList.toggle('small'));
  let before=null,beat=null,speed=null,timer;
  const camera=new CameraAim(controls.rig,video,{moved:()=>controls.changed(),changed:(state,problem)=>{
    toggle.textContent='Camera: '+(state==='starting'?'starting…':state);toggle.dataset.state=state;toggle.setAttribute('aria-pressed',String(state==='on'));
    panel.hidden=state!=='on';clearInterval(timer);
    if(state==='on'){timer=setInterval(show,500);show();inform('Camera aim on. Turn the phone to look; tap Recenter if it drifts. Tap the camera picture to hide the numbers.',8000);}
    else if(problem)inform(problem,15000);else if(state==='off')inform('Camera aim off. Drag the view to aim.');
  }});
  const number=(value,digits=0,unit='')=>value===null||value===undefined?'not reported':value.toFixed(digits)+unit;
  function report(){
    const {fps,heartbeat}=game();
    if(heartbeat&&heartbeat!==beat){if(beat&&heartbeat.activeMs>beat.activeMs)speed=(heartbeat.updates-beat.updates)*1000/(heartbeat.activeMs-beat.activeMs)/25*100;beat=heartbeat;}
    const s=camera.stats;if(!s)return 'Measuring…';
    return ['Game '+number(fps,1,' FPS')+' (before camera: '+number(before,1)+')','Game speed '+number(speed,0,'%'),
      'Camera '+number(s.fps,1,' FPS')+', '+s.picture,'Camera delay '+number(s.delay,0,' ms')+', tracking '+number(s.work,1,' ms'),
      'Tracking lost '+number(s.lost*100,0,'%')+' · Tilt sensor '+(s.gravity?'yes':'no')].join('\n');
  }
  function show(){text.textContent=report();}
  toggle.addEventListener('click',()=>{if(!['on','starting'].includes(camera.state)){before=game().fps;controls.sensors.disable();}camera.toggle();});
  scale.addEventListener('input',()=>{camera.gain=Number(scale.value);panel.querySelector('output').value=camera.gain.toFixed(1);});
  panel.querySelector('button').addEventListener('click',async()=>{
    try{await navigator.clipboard.writeText(['Virtuality camera aim test',report(),'Turn scale '+camera.gain.toFixed(1),navigator.userAgent].join('\n'));inform('Results copied.');}
    catch{inform('Could not copy. Take a screenshot instead.');}
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&['on','starting'].includes(camera.state))camera.stop();});
  return camera;
}
