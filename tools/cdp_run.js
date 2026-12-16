const fs=require('fs'), path=require('path'), {spawn}=require('child_process');
(async()=>{
  const root=path.resolve(process.argv[2]), exprFile=process.argv[3], shot=process.argv[4], waitMs=Number(process.argv[5]||7000), size=process.argv[6]||'1440,900';
  const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
  const port=9333+Math.floor(Math.random()*300);
  const prof=path.join(root,'.build','cdp-'+Date.now());
  const url='file:///'+root.replace(/\\/g,'/')+'/index.html';
  const child=spawn(chrome,['--headless=new','--disable-gpu','--hide-scrollbars','--no-first-run','--no-sandbox','--disable-crash-reporter','--disable-breakpad','--allow-file-access-from-files','--disable-cache','--user-data-dir='+prof,'--remote-debugging-port='+port,'--window-size='+size,url],{stdio:'ignore'});
  let list=null;
  for(let i=0;i<80;i++){
    try{ const r=await fetch('http://127.0.0.1:'+port+'/json'); list=await r.json(); if(list.some(t=>t.type==='page')) break; }catch(e){}
    await new Promise(r=>setTimeout(r,250));
  }
  if(!list){console.log('CHROME FAILED TO START');child.kill();return;}
  const page=list.find(t=>t.type==='page');
  const ws=new WebSocket(page.webSocketDebuggerUrl);
  let id=0; const pend=new Map(); const logs=[];
  ws.onmessage=(ev)=>{try{const m=JSON.parse(ev.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);} else if(m.method==='Runtime.exceptionThrown'){const ed=m.params.exceptionDetails; logs.push('EXC '+(ed.exception&&ed.exception.description||ed.text||'').slice(0,1200));} else if(m.method==='Runtime.consoleAPICalled'){logs.push('LOG '+m.params.type+' '+m.params.args.map(a=>a.value||a.description||'').join(' ').slice(0,800));} }catch(e){}};
  await new Promise(r=>ws.onopen=r);
  function send(method,params={}){return new Promise(res=>{const i=++id;pend.set(i,res);ws.send(JSON.stringify({id:i,method,params}));});}
  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable'); const dims=size.split(',').map(Number); await send('Emulation.setDeviceMetricsOverride',{width:dims[0],height:dims[1],deviceScaleFactor:1,mobile:false});
  await new Promise(r=>setTimeout(r,waitMs));
  if(exprFile){
    const expr=fs.readFileSync(exprFile,'utf8');
    const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true,userGesture:true});
    if(r.result&&r.result.exceptionDetails) console.log('EVAL EXC',JSON.stringify(r.result.exceptionDetails).slice(0,2000));
    else console.log('RESULT\n'+JSON.stringify(r.result&&r.result.result&&r.result.result.value,null,2).slice(0,12000));
  }
  console.log('CONSOLE_LOGS\n'+logs.join('\n').slice(0,5000));
  if(shot){
    const s=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    if(s.result&&s.result.data){fs.writeFileSync(shot,Buffer.from(s.result.data,'base64'));console.log('SCREENSHOT',shot);} else console.log('SHOT_FAIL',JSON.stringify(s).slice(0,300));
  }
  try{ws.close();}catch(e){}
  child.kill();
  setTimeout(()=>{try{child.kill('SIGKILL')}catch(e){};process.exit(0)},600);
})();

