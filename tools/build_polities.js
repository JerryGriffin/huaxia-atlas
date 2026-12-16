const fs=require('fs'),path=require('path'),vm=require('vm');
const root=process.argv[2];
const ctx={window:{}}; vm.createContext(ctx);
const srcDir=path.join(root,'.build','jsm');
for(const f of ['js__atlas_boot.js','js__atlas_snapshots.js','js__map_data.js']) vm.runInContext(fs.readFileSync(path.join(srcDir,f),'utf8'),ctx,{timeout:180000});
const A=ctx.window.ATLAS_SNAPSHOTS, D=ctx.window.DYNASTY_DATA;
const custom=JSON.parse(fs.readFileSync(path.join(root,'.build','out','custom_polities.json'),'utf8'));
const dynasty=Object.fromEntries(D.map(d=>[d.key,d]));
const srcPhases=dynasty.zhanguo?Object.fromEntries(D.map(d=>[d.key,d.phases||[]])):{};

function normGeom(g){ if(!g)return null; let c=g.coordinates; return {t:g.type,c}; }
function normPol(f){ if(!f||!f.shape) return null; const p={n:f.title||'',r:f.role||'neighbor',t:f.tint||null,a:f.anchor||null,g:normGeom(f.shape)}; if(f.category)p.k=f.category; return p; }
function normReg(f){ if(!f||!f.shape) return null; return {n:f.title||'',k:f.category||'',a:f.anchor||null,g:normGeom(f.shape)}; }
const snapCache={};
function getSnap(key){
  if(snapCache[key]) return snapCache[key];
  const s=A[key];
  if(!s) return null;
  const po=(s.polities||[]).map(normPol).filter(Boolean);
  let regs=s.regions;
  let ref=s.regionRef;
  let guard=0;
  while((!regs||regs.length===0)&&ref&&guard++<4){ const r=A[ref]; if(!r) break; regs=r.regions; ref=r.regionRef; }
  const rg=(regs||[]).map(normReg).filter(Boolean);
  const out={key,cap:s.caption||'',note:s.note||'',po,rg};
  snapCache[key]=out; return out;
}
function mkPhase(f,u,key,cap,note){
  const s=getSnap(key);
  if(!s) throw new Error('missing snapshot '+key);
  return {f,u,key,cap:cap||s.cap,note:note||s.note,po:s.po,rg:s.rg};
}
function pick(dynKey,S,E){
  const d=dynasty[dynKey];
  if(!d||!d.phases) return [];
  let prev=d.fromYear-1; const out=[];
  for(const ph of d.phases){
    const f0=prev+1; const u0=ph.until;
    prev=u0;
    const f=Math.max(f0,S), u=Math.min(u0,E);
    if(f<=u){
      const s=getSnap(ph.snap); if(!s) throw new Error('missing snapshot '+ph.snap);
      out.push({f,u,key:ph.snap,cap:s.cap,note:s.note,po:s.po,rg:s.rg});
    }
  }
  // fix contiguous wrapping: first phase f may be > S because source interval started earlier? clamp handled.
  return out;
}
function customPhase(key,field,f,u,cap){
  const c=custom[field]; if(!c) throw new Error('missing custom '+field);
  return {f,u,key:cap||('custom:'+field),cap:cap||'',note:'',po:c.polities,rg:c.regions};
}
function writePeriod(id,phases){
  if(!phases.length) throw new Error('no phases for '+id);
  // sort by f just in case, dedupe contiguous overlap by keeping order
  phases.sort((a,b)=>a.f-b.f);
  const data={phases};
  const js='(function(){\nwindow.AtlasData=window.AtlasData||{};window.AtlasData.polities=window.AtlasData.polities||{};\nwindow.AtlasData.polities['+JSON.stringify(id)+']='+JSON.stringify(data)+';\n})();\n';
  const out=path.join(root,'data','polities',id+'.js');
  fs.writeFileSync(out,js);
  let size=0; for(const p of phases) size+=p.po.length+p.rg.length;
  console.log(id, phases.length+' phases', phases[0].f+'..'+phases[phases.length-1].u, 'features',size, (js.length/1024/1024).toFixed(2)+'MB');
}

const P={};
// The detailed pre-Qin vassal-state phases are written afterwards by
// tools/build_preqin_polities.py; this line only keeps the legacy rebuild
// path free of the obsolete label.
P.zhanguo=[customPhase('pre','zhanguo_pre',-475,-404,'前 475 — 前 404 · 战国初期：越灭吴，晋室犹存，田氏专齐'),...pick('zhanguo',-403,-221)];
P.qin=pick('qin',-221,-207);
P.chuhan=[mkPhase(-206,-206,'s_qin_d','前 206 · 戏下分封：项羽分封十八诸侯，刘邦王巴蜀汉中'),mkPhase(-205,-205,'s_qin_206','前 205 · 还定三秦：刘邦东出，楚汉战争全面爆发'),mkPhase(-204,-203,'s_qin_chuhan','前 204 — 前 203 · 楚汉相持：荥阳成皋拉锯，韩信破赵下齐'),...[]];
P.xihan=pick('xihan',-202,8);
P.xin=pick('xihan',9,24);
P.donghan=pick('donghan',25,219);
P.sanguo=pick('sanguo',220,264);
P.xijin=[mkPhase(265,279,'s_sanguo_c','265 — 279 · 西晋代魏：司马炎定都洛阳，孙吴仍据江东'),...pick('xijin',280,316)];
P.dongjin=pick('dongjin',317,419);
P.nanbei=pick('nanbei',420,580);
P.sui=pick('sui',581,617);
P.tang=pick('tang',618,906);
P.wudai=pick('wudai',907,959);
P.beisong=pick('beisong',960,1126);
P.nansong=pick('nansong',1127,1270);
P.yuan=[mkPhase(1271,1271,'s_nansong_1259','1271 · 忽必烈建国号大元，定都大都；南宋仍据江南'),mkPhase(1272,1276,'s_nansong_f','1272 — 1276 · 元军破襄阳、下临安：南宋朝廷南奔'),mkPhase(1277,1278,'s_nansong_g','1277 — 1278 · 崖山前夕：文天祥、陆秀夫拥立二王抗元'),...pick('yuan',1279,1367)];
P.ming=pick('ming',1368,1643);
P.qing=pick('qing',1644,1911);
P.roc=pick('roc',1912,1948);
P.xizhou=[customPhase('xizhou','xizhou',-1046,-771,'前 1046 — 前 771 · 西周：武王克商，封建诸侯，制礼作乐')];
P.chunqiu=[customPhase('chunqiu','chunqiu',-770,-476,'前 770 — 前 476 · 春秋：平王东迁，王室衰微，五霸迭兴')];
P.prc=[customPhase('prc','prc',1949,2026,'1949 — 今 · 中华人民共和国')];

for(const [id,ph] of Object.entries(P)) writePeriod(id,ph);
// sanity: check contiguity
for(const [id,ph] of Object.entries(P)){ for(let i=1;i<ph.length;i++){ if(ph[i].f>ph[i-1].u+1) console.log('GAP',id,ph[i-1].u,'->',ph[i].f); if(ph[i].f<=ph[i-1].u) console.log('OVERLAP',id,ph[i-1].u,ph[i].f); } if(ph[0].f>ph[ph.length-1].u) console.log('empty?',id); }
