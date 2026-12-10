let hostedAssets=null,timer;
try {
  const {hostedAssets:original}=await Promise.race([
    import('https://alecu.protocultura.net/emu/virtuality/asset-config.js'),
    new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Media reference timeout')),15000);})
  ]);
  hostedAssets={...original,url:'https://alecu.protocultura.net/emu/virtuality/assets.bin'};
} catch { console.warn('Included media unavailable; choose local game files.'); }
finally { clearTimeout(timer); }
export {hostedAssets};
