/**
 * בדיקה מקצה לקצה: במעבר אוטומטי של המשחק, טבלת המובילים שנפתחת לבד כל N שאלות
 * נסגרת לבד, ומסך המנצחים בסוף חושף את המקומות לבד.   node tools/auto-overlays-e2e.mjs
 */
import http from 'node:http';
import { Server as SocketServer } from 'socket.io';
import { createReport, launchBrowser, sleep, startViteServer, testGame } from './live-e2e-kit.mjs';
const ROOM='5007', GAME_ID='auto-overlays-e2e';
const game = testGame({ id: GAME_ID, room: ROOM, name: 'אוטומטי', setting: { limit:{type:'phones',number:50}, showWinnersListAfter: 1, multiWinners: 3,
  autoTransition: { showAnswersAfterQuestion:true, startTimerAfterLastAnswer:true, showCorrectAnswerAfterTimer:true, nextSlide:{active:true,seconds:1}, media:{image:{active:true,seconds:1},video:{playToEnd:true}} } } });
game.questions = game.questions.filter(q=>q.type==='trivia').slice(0,2).map(q=>({...q, question:{...q.question,timeForQue:3}}));
game.users = JSON.stringify(Object.fromEntries(['0501','0502','0503'].map((p,i)=>[p,{remoteId:p,name:'שחקן '+(i+1),participantId:'p'+i}])));
game.pendingUsers=[];
const server = http.createServer((req,res)=>{const c={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET, POST, OPTIONS'};
 if(req.method==='OPTIONS')return void res.writeHead(204,c).end();
 if(req.url?.startsWith('/game.json'))return void res.writeHead(200,{...c,'content-type':'application/json'}).end(JSON.stringify(game));
 if(req.url?.startsWith('/backup')){req.resume();return void res.writeHead(200,{...c,'content-type':'application/json'}).end('null');}
 res.writeHead(404,c).end();});
const io=new SocketServer(server,{transports:['websocket'],cors:{origin:'*'}});
io.on('connection',s=>s.on('join/room',d=>{const r=String(d?.gameId??'');void s.join(r);s.emit('room/joined',{gameId:r});}));
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${server.address().port}`;
const report=createReport(); const logs=[];
const {vite,base:appBase}=await startViteServer([]); const browser=await launchBrowser();
try{
 const page=await browser.newPage();
 page.on('console',m=>{const t=m.text(); if(t.includes('[auto]')||t.includes('מובילים')) logs.push(t);});
 page.on('pageerror',e=>logs.push('ERR '+e.message));
 page.on('dialog',d=>void d.accept());
 const q=new URLSearchParams({voteServer:base,liveRelay:'http://127.0.0.1:9/live',backupUrl:`${base}/backup`,game:`${base}/game.json`});
 await page.goto(`${appBase}?${q}`);
 const start=page.getByRole('button',{name:/התחל משחק/}); await start.waitFor({timeout:30000}); await start.click();
 await page.locator('.lobby-screen').waitFor({timeout:30000});
 await page.keyboard.press('Space'); // start from lobby
 let sawLeaders=false, leadersClosed=false;
 const t0=Date.now();
 while(Date.now()-t0<60000){
   for (const p of ['0501','0502','0503']) io.to(ROOM).emit('voting',{gameId:ROOM,phone:p,vote:1+Math.floor(Math.random()*2)});
   const lo=await page.locator('.leaders-overlay').count();
   if(lo>0) sawLeaders=true; else if(sawLeaders) leadersClosed=true;
   if(logs.some(l=>l.includes('חשיפת מקום במסך המנצחים')) && logs.filter(l=>l.includes('חשיפת מקום במסך המנצחים')).length>=3) break;
   await sleep(400);
 }
 report.check('טבלת המובילים האוטומטית נפתחה', sawLeaders);
 report.check('ונסגרה לבד', leadersClosed && logs.some(l=>l.includes('סגירת טבלת המובילים')));
 const reveals=logs.filter(l=>l.includes('חשיפת מקום במסך המנצחים')).length;
 report.check('מסך המנצחים חשף מקומות לבד', reveals>=3, `חשיפות: ${reveals}`);
 report.check('בלי שגיאות', !logs.some(l=>l.startsWith('ERR')));
 console.log(logs.slice(-25).join('\n'));
} finally { await browser.close(); await vite.close(); io.close(); server.close(); }
