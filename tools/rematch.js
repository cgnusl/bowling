const WebSocket=require('ws');const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function client(onState){const ws=new WebSocket('ws://127.0.0.1:8080/ws');const inbox=[];const waiters=[];
ws.on('message',raw=>{const m=JSON.parse(raw);if(m.t==='state'&&onState)onState(m);const i=waiters.findIndex(w=>w.match(m));if(i>=0){const w=waiters.splice(i,1)[0];w.resolve(m);}else inbox.push(m);});
return{ws,send:o=>ws.send(JSON.stringify(o)),open:()=>new Promise(r=>ws.on('open',r)),next:(match,timeout=8000)=>new Promise((res,rej)=>{const i=inbox.findIndex(match);if(i>=0)return res(inbox.splice(i,1)[0]);const to=setTimeout(()=>rej(new Error('timeout')),timeout);waiters.push({match,resolve:m=>{clearTimeout(to);res(m);}});})};}
(async()=>{
  let latest=null;
  const host=client(m=>{latest=m;});
  await host.open();host.send({t:'host'});
  const room=await host.next(m=>m.t==='room');
  const p1=client();await p1.open();p1.send({t:'join',code:room.code,name:'Ali'});
  await p1.next(m=>m.t==='joined');
  host.send({t:'start'});await sleep(800);
  p1.send({t:'throw',power:0.9,angle:0.04,spin:0});await sleep(4500);
  console.log('oyun faz:',latest.phase,'frame:',latest.frameNo,'rolls:',JSON.stringify(latest.players.map(p=>p.rolls)));
  host.send({t:'rematch'});
  await sleep(1200);
  console.log('rematch sonrasi faz:',latest.phase,'frame:',latest.frameNo,'rolls:',JSON.stringify(latest.players.map(p=>p.rolls)));
  host.ws.close();p1.ws.close();setTimeout(()=>process.exit(0),200);
})().catch(e=>{console.error('HATA',e.message);process.exit(1);});

