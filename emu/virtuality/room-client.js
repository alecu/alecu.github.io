// The lobby owns admission; native guests own all gameplay and results.
import {coloredRoom} from './pod-colors.js?v=20261230-logo2';
export function relaySocketURL(path,base,page){
  const target=new URL(base||page),local=new URL(page);
  if(!['http:','https:'].includes(target.protocol)||target.username||target.password||
     (target.protocol!=='https:'&&target.origin!==local.origin))throw Error('Use a secure relay origin');
  const url=new URL(path,target);url.protocol=target.protocol==='https:'?'wss:':'ws:';return url.href;
}
export class RoomClient {
  constructor({state,event,error},relayBase=null){this.base=relayBase;this.onstate=state;this.onevent=event;this.onerror=error;this.own=null;this.snapshot=null;this.id=null;this.connection=null;this.closed=false;this.storageKey='virtuality-room-'+(new URLSearchParams(location.search).get('slot')||'default');}
  async connect(){
    if(this.connection)return this.connection;
    const url=relaySocketURL('/room',this.base,location.href);
    this.closed=false;
    this.connection=new Promise((resolve,reject)=>{
      const ws=this.socket=new WebSocket(url);let greeted=false;
      const timer=setTimeout(()=>{ws.close();reject(Error('The room service did not respond'));},15000);
      ws.onopen=()=>{let resume;try{resume=sessionStorage.getItem(this.storageKey)||undefined;}catch{}this.send({type:'hello',resume});};
      ws.onmessage=({data})=>{
        try{
          const v=JSON.parse(data);
          if(v.type==='error'){try{sessionStorage.removeItem(this.storageKey);}catch{}throw Error(v.error);}
          if(v.type==='hello'){
            greeted=true;this.id=v.id;try{sessionStorage.setItem(this.storageKey,v.resume);}catch{}clearTimeout(timer);resolve();
          }
          if(v.type==='hello'||v.type==='state'){
            const {snapshot,own}=coloredRoom(v.snapshot,v.own);
            this.own=own;this.snapshot=snapshot;this.onstate(snapshot,own);
          }
          else this.onevent(v);
        }catch(e){clearTimeout(timer);reject(e);this.onerror(e);}
      };
      ws.onerror=()=>{if(!greeted){clearTimeout(timer);reject(Error('The preview room service is unavailable'));}};
      ws.onclose=()=>{clearTimeout(timer);this.connection=null;if(!greeted)reject(Error('The room connection closed'));if(!this.closed)this.onerror(Error('The room connection closed. Join again to reconnect.'));};
    });
    try{await this.connection;}catch(e){this.connection=null;throw e;}
  }
  send(value){if(this.socket?.readyState===WebSocket.OPEN){if(this.socket.bufferedAmount>65536){this.socket.close();throw Error('Room connection backlog');}this.socket.send(JSON.stringify(value));}}
  async join(name){
    const request=this.joinRequest={};
    await this.connect();
    if(this.joinRequest!==request)return;
    // A resumed ticket or offer is already included in the hello snapshot.
    if(!this.own.position&&!this.own.pod)this.send({type:'join',name});
  }
  command(type,extra={}){const p=this.own?.pod;if(!p)return;this.send({type,token:p.token,generation:p.generation,...extra});}
  network(){const p=this.own?.pod;if(!p)throw Error('No pod admitted');return {...p,id:this.id,url:relaySocketURL('/wire',this.base,location.href)};}
  leave(){
    this.joinRequest=null;
    this.send({type:'leave'});
    if(this.own)this.own={...this.own,position:null,pod:null};
  }
  close(){this.closed=true;this.socket?.close();}
}
