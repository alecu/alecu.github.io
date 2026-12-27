// The only cross-origin media source is the user's already authorized site.
export const existingMediaUrl='https://alecu.protocultura.net/emu/virtuality/assets.bin';
export function checkAssetSource(config){
  if(!config||(config.url!=='assets.bin'&&config.url!=='../virtuality/assets.bin'&&config.url!==existingMediaUrl)||
     !Number.isInteger(config.bytes)||config.bytes<36||config.bytes>64*1024*1024||
     !/^[0-9a-f]{64}$/.test(config.sha256))throw Error('Invalid hosted asset configuration');
  return config.url+'?v='+config.sha256;
}
