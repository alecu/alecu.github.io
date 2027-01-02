// Boots the +3 renderer demo disk in ZX-M8XXX and wires the demo keys to
// on-screen buttons. demo.json, written by tools/build_plus3_web.mjs, names the
// disk and ROM files and the renderer variables used to see when it has started.
import { Spectrum } from './zx-m8xxx/core/spectrum.js';

const ENTER_DOWN = 260;      // frame at which Enter picks Loader in the +3 menu
const ENTER_UP = 266;
const GIVE_UP = 1500;        // frames: stop fast-forwarding even if no start was seen
const MIN_HOLD = 250;        // ms: a tap is held this long so the renderer's key read sees it

const canvas = document.getElementById('screen');
const stage = document.getElementById('stage');
const status = document.getElementById('status');

let spectrum = null;
let config, disk, roms;
let frame = 0;
let started = false;

function say(text) {
  status.textContent = text;
  status.hidden = !text;
}

async function fetchBytes(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

// Scale the screen to fill the space. A whole number of device pixels keeps
// every Spectrum pixel the same size, so use it when it loses little space.
function fit() {
  const box = stage.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const { width, height } = canvas;
  let scale = Math.min(box.width * dpr / width, box.height * dpr / height);
  if (scale >= 1 && Math.floor(scale) / scale >= 0.85) scale = Math.floor(scale);
  canvas.style.width = `${width * scale / dpr}px`;
  canvas.style.height = `${height * scale / dpr}px`;
}

// True once the renderer has drawn room 1 and shown it: its variables live in
// bank 5, read directly so the current paging does not matter.
function running() {
  const bank5 = spectrum.memory.getRamBank(5);
  const peek = address => bank5[address - 0x4000];
  const { room, actorCount, follow, shown } = config.symbols;
  return peek(room) === 1 && peek(actorCount) === 3 && peek(follow) === 1 && peek(shown) === 1;
}

// Called after every emulated frame. The boot runs at full speed: choose
// Loader, then drop to real speed once the renderer shows room 1.
function onFrame() {
  frame++;
  if (started) return;
  if (frame === ENTER_DOWN) spectrum.ula.keyDown('Enter');
  else if (frame === ENTER_UP) spectrum.ula.keyUp('Enter');
  else if (frame > ENTER_UP && (running() || frame > GIVE_UP)) {
    started = true;
    spectrum.setSpeed(100);
    say(frame > GIVE_UP ? 'The demo did not start. Try Restart.' : '');
  }
}

function boot() {
  spectrum.stop();
  roms.forEach((rom, bank) => spectrum.memory.loadRom(rom, bank));
  spectrum.romLoaded = true;
  spectrum.reset();
  if (!spectrum.loadDSKImage(disk.slice(), 'Renderer', 0).diskInserted) throw new Error('The disk was not inserted');
  frame = 0;
  started = false;
  spectrum.setSpeed(0);
  say('Booting the +3 from disk…');
  spectrum.start();
}

async function main() {
  const response = await fetch('demo.json');
  if (!response.ok) throw new Error(`demo.json: HTTP ${response.status}`);
  config = await response.json();
  [disk, ...roms] = await Promise.all([fetchBytes(config.disk), ...config.roms.map(fetchBytes)]);

  spectrum = new Spectrum(canvas, { machineType: '+3' });
  spectrum.ula.setBorderPreset('small');
  spectrum.updateDisplayDimensions();
  spectrum.addFrameListener(onFrame);
  spectrum.onError = error => say(`Emulator error: ${error.message}`);
  window.demo = { spectrum, config };
  fit();
  boot();
}

// Touch and mouse: press on pointer down, release on pointer up, but never
// before MIN_HOLD has passed. Keyboard activation of a button is a short tap.
for (const button of document.querySelectorAll('[data-key]')) {
  const key = button.dataset.key;
  let pointer = null;
  let downAt = 0;
  let timer = 0;

  const press = () => {
    clearTimeout(timer);
    downAt = performance.now();
    button.classList.add('down');
    spectrum?.ula.keyDown(key);
  };
  const release = () => {
    timer = setTimeout(() => {
      spectrum?.ula.keyUp(key);
      button.classList.remove('down');
    }, Math.max(0, MIN_HOLD - (performance.now() - downAt)));
  };

  button.addEventListener('pointerdown', event => {
    if (pointer !== null || event.button > 0) return;
    event.preventDefault();
    pointer = event.pointerId;
    try { button.setPointerCapture(pointer); } catch { /* the press still works */ }
    press();
  });
  const up = event => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    release();
  };
  button.addEventListener('pointerup', up);
  button.addEventListener('pointercancel', up);
  button.addEventListener('contextmenu', event => event.preventDefault());
  button.addEventListener('click', event => {
    if (event.detail === 0) { press(); release(); }
  });
}

document.getElementById('restart').addEventListener('click', () => {
  if (spectrum) boot();
});

new ResizeObserver(fit).observe(stage);

main().catch(error => {
  console.error(error);
  say(`Could not start: ${error.message}`);
});
