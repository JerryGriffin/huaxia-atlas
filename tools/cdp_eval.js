const fs=require('fs');
(async()=>{
  const list=await (await fetch('http://127.0.0.1:9222/json')).json();
  const page=list.find(t=>t.type==='page');
  if(!page){console.log('NO PAGE',JSON.stringify(list));return;}
  const ws=new WebSocket(page.webSocketDebuggerUrl);
  let id=0; const pend=new Map(); const logs=[];
  ws.onmessage=(ev)=>{try{const m=JSON.parse(ev.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);} else if(m.method==='Runtime.exceptionThrown'){logs.push('EXC '+JSON.stringify(m.params.exceptionDetails).slice(0,600));} else if(m.method==='Runtime.consoleAPICalled'){logs.push('LOG '+m.params.type+' '+m.params.args.map(a=>a.value||a.description||'').join(' ').slice(0,500));} }catch(e){}};
  await new Promise(r=>ws.onopen=r);
  function send(method,params={}){return new Promise(res=>{const i=++id;pend.set(i,res);ws.send(JSON.stringify({id:i,method,params}));});}
  await send('Runtime.enable');
  console.log('TARGET',page.url);
  console.log('LOGS',logs.join('\n').slice(0,2000));
  const expr=fs.readFileSync(process.argv[2],'utf8');
  const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true,userGesture:true});
  if(r.result&&r.result.exceptionDetails) console.log('EVAL EXC',JSON.stringify(r.result.exceptionDetails).slice(0,1500));
  else console.log(JSON.stringify(r.result&&r.result.result&&r.result.result.value,null,2).slice(0,6000));
  ws.close();
})();
