// Default multiplayer names: a warrior-like or futuristic adjective and a tough
// animal. The chosen name is kept in this browser for later rounds.
export const ADJECTIVES=['Lava','Virtual','Chrome','Neon','Rust','Iron','Feral','Savage','Rogue','Cyber',
  'Plasma','Nitro','Turbo','Atomic','Toxic','Laser','Hyper','Neural','Razor','Molten','Fusion','Diesel',
  'Scrap','Wasteland','Static','Vector','Binary','Phantom','Thunder','Wired','Holo','Quantum','Steel',
  'Outlaw','Dust','Mnemonic','Orbital','Black Ice','Synth','Road'];
export const ANIMALS=['Shark','Monkey','Wolf','Rhino','Viper','Scorpion','Jackal','Hyena','Badger',
  'Barracuda','Cobra','Grizzly','Panther','Raptor','Hawk','Mamba','Wolverine','Bull','Gorilla','Croc',
  'Komodo','Mantis','Hornet','Piranha','Lynx','Jaguar','Boar','Falcon','Condor','Orca','Tiger','Bison',
  'Dingo','Warthog'];
// The room accepts 1–24 characters without control or format characters.
export const NAME_LIMIT=24;
const pick=(list,random)=>list[Math.min(list.length-1,Math.floor(random()*list.length))];
export function randomName(random=Math.random){return pick(ADJECTIVES,random)+' '+pick(ANIMALS,random);}
export function cleanName(value){
  const clean=typeof value==='string'?value.trim().replace(/\s+/g,' '):'';
  return clean&&[...clean].length<=NAME_LIMIT&&!/[\p{Cc}\p{Cf}]/u.test(clean)?clean:null;
}
// Test pages open several pods in one browser with ?slot=…; each keeps its own name.
export function nameKey(search=''){const slot=new URLSearchParams(search).get('slot');return 'virtuality-player-name'+(slot?'-'+slot:'');}
export function loadName(storage,key){try{return cleanName(storage?.getItem(key));}catch{return null;}}
export function saveName(storage,key,value){
  const clean=cleanName(value);if(!clean||!storage)return false;
  try{storage.setItem(key,clean);return true;}catch{return false;}
}
