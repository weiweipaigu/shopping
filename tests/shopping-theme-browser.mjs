// Real Chrome layout/interaction checks, with all tracking writes intercepted.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createServer} from 'node:https';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {tmpdir} from 'node:os';
const root=resolve('.'),out=resolve('qa-shopping');
await mkdir(out,{recursive:true});
const profile=await mkdtemp(resolve(tmpdir(),'shopping-chrome-'));
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',resolve(profile,'key.pem'),'-out',resolve(profile,'cert.pem'),'-days','1','-subj','/CN=localhost'],{stdio:'ignore'});
const publicProducts=JSON.parse(await readFile('products.json','utf8'));
const qa=[{id:'qa-active',title:'測試｜野外觀察好物',brand:'測試合作',startDate:'2026-12-01',endDate:'2027-01-10',couponCode:'TEST-ONLY',shopUrl:'https://example.com/qa-only',postUrl:'https://example.com/post',image:'images/wuosea.jpg',imageOptimized:'images/optimized/3d2cd79797b35767143603bf-1920.webp',purchaseInfo:'僅供驗收',offerHighlights:['測試優惠'],description:'這是測試用的推薦心得。'.repeat(20),visible:true},{id:'qa-upcoming',title:'測試｜即將開始',startDate:'2027-01-01',endDate:'2027-01-10',couponCode:'NOT-ACTIVE',shopUrl:'https://example.com/qa-only',image:'images/doit.jpg',visible:true},{id:'qa-ended',title:'測試｜過往合作',startDate:'2026-10-01',endDate:'2026-12-01',couponCode:'NOT-ACTIVE',shopUrl:'https://example.com/qa-only',visible:true}];
let fixtures=false;
// Resolve the deployed shared files once, and serve the exact bytes locally.
const shared=new Map();
for(const path of ['shared/brand-v1.css','shared/brand-v1.js','assets/07_Logo/logo.webp','assets/07_Logo/favicon.png']){
 const data=process.env.WW_ASSET_DIR
  ?await readFile(resolve(process.env.WW_ASSET_DIR,path))
  :await (async()=>{const r=await fetch('https://www.weiweipaigu.com/'+path);assert.ok(r.ok,path);return Buffer.from(await r.arrayBuffer());})();
 shared.set('/'+path,data);
}
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp'};
const server=createServer({key:await readFile(resolve(profile,'key.pem')),cert:await readFile(resolve(profile,'cert.pem'))},async(req,res)=>{
 const p=new URL(req.url,'https://127.0.0.1').pathname;
 try{
  if(shared.has(p))return res.writeHead(200,{'content-type':types[extname(p)]}).end(shared.get(p));
  const file=resolve(root,'.'+p+(p.endsWith('/')?'index.html':''));
  if(!file.startsWith(root+sep))return res.writeHead(403).end();
  let data=p==='/products.json'?JSON.stringify(fixtures?qa:publicProducts):await readFile(file);
  if(extname(file)==='.html')data=data.toString().replaceAll('https://www.weiweipaigu.com/shared/brand-v1','/shared/brand-v1').replaceAll('https://www.weiweipaigu.com/assets/07_Logo/','/assets/07_Logo/');
  res.writeHead(200,{'content-type':types[extname(file)]||'application/octet-stream','cache-control':'no-store'}).end(data);
 }catch(e){res.writeHead(404).end(String(e));}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--ignore-certificate-errors','--remote-debugging-port=0','--user-data-dir='+resolve(profile,'chrome'),'about:blank'],{stdio:['ignore','ignore','pipe']});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let ws,log='';chrome.stderr.on('data',b=>log=(log+b).slice(-3000));chrome.on('error',e=>log+=e.message);
try{
 let port;for(let i=0;i<200&&chrome.exitCode===null;i++){try{port=Number((await readFile(resolve(profile,'chrome/DevToolsActivePort'),'utf8')).split('\n')[0]);if(port)break;}catch{}await sleep(100);}
 assert.ok(port,'Chrome startup '+log);
 const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});
 let seq=0;const pending=new Map(),errors=[];
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text+' '+(m.params.exceptionDetails.exception?.description||''));});
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 await call('Runtime.enable');await call('Page.enable');await call('Network.enable');
 await call('Network.setBlockedURLs',{urls:['*aexhjnpskprtvpqbxriy.supabase.co*','*example.com/qa-only*','https://www.weiweipaigu.com/*']});
 await call('Emulation.setTimezoneOverride',{timezoneId:'Asia/Taipei'});
 const ev=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
 const base='https://127.0.0.1:'+server.address().port+'/';
 const mock='window.__stats=[];const actualFetch=window.fetch;window.fetch=function(input,options){const u=new URL(typeof input==="string"?input:input.url,location.href);if(u.pathname.includes("/rpc/shop_record_event")){window.__stats.push(JSON.parse(options.body));return Promise.resolve(new Response("null",{status:200}));}return actualFetch.call(window,input,options);};Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async value=>{window.__clipboard=value}}});document.addEventListener("click",e=>{if(e.target.closest?.("a[data-shop-click]"))e.preventDefault()},true);';
 async function waitFor(expr){for(let i=0;i<100;i++){if(await ev(expr).catch(()=>false))return;await sleep(100)}throw Error('Timed out: '+expr)}
 async function shot(name,mobile){
  await ev("(async()=>{const imgs=[...document.querySelectorAll('img')];imgs.forEach(img=>img.loading='eager');await Promise.race([Promise.all(imgs.map(img=>img.decode().catch(()=>{}))),new Promise(r=>setTimeout(r,6500))]);await document.fonts.ready;})()");
  await ev("window.scrollTo({top:0,behavior:'instant'})");await sleep(150);
  const metrics=await call('Page.getLayoutMetrics'),size=metrics.cssContentSize;
  const s=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width:size.width,height:Math.min(size.height,mobile?1590:1240),scale:1}});
  await writeFile(resolve(out,name+'.png'),Buffer.from(s.data,'base64'));
 }
 let oldScript;
 for(const [mode,time] of [['day','2026-12-23T02:00:00Z'],['night','2026-12-23T12:00:00Z']]){
  if(oldScript)await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:oldScript});
  oldScript=(await call('Page.addScriptToEvaluateOnNewDocument',{source:'{const OriginalDate=Date;const mockNow=OriginalDate.parse('+JSON.stringify(time)+');window.Date=class extends OriginalDate{constructor(...args){super(...(args.length?args:[mockNow]));}static now(){return mockNow;}};'+mock+'}'})).identifier;
  for(const [label,width,height,mobile] of [['desktop',1280,1000,false],['mobile',390,844,true],['narrow',320,640,true]]){
   fixtures=false;
   await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
   await call('Page.navigate',{url:base});
   await waitFor("document.querySelectorAll('.product-card').length>0 && document.documentElement.dataset.wwTheme");
   await waitFor("document.querySelector('.product-banner img')?.naturalWidth>0");
   const state=await ev(`(()=>{const d=document.documentElement,art=document.querySelector('.hero-forest'),card=document.querySelector('.product-card'),img=card.querySelector('img'),copy=document.querySelector('.copy-code'),action=document.querySelector('.actions .btn');return {theme:d.dataset.wwTheme,day:getComputedStyle(art.querySelector('.day-detail')).display,night:getComputedStyle(art.querySelector('.night-detail')).display,bg:getComputedStyle(document.body).backgroundColor,card:getComputedStyle(card).backgroundColor,overflow:d.scrollWidth>innerWidth,copy:copy?.getBoundingClientRect().height>=44,action:action?.getBoundingClientRect().height>=44,fit:getComputedStyle(img).objectFit,counts:[...document.querySelectorAll('.section-count')].map(n=>n.textContent),stats:window.__stats.length}})()`);
   assert.equal(state.theme,mode);assert.equal(state.day==='none',mode==='night');assert.equal(state.night==='none',mode==='day');assert.equal(state.bg,mode==='day'?'rgb(243, 246, 245)':'rgb(20, 40, 50)');assert.equal(state.card,mode==='day'?'rgb(255, 255, 255)':'rgb(29, 53, 62)');assert.equal(state.fit,'contain');
   assert.ok(!state.overflow&&state.copy&&state.action);assert.equal(state.stats,0);
   await waitFor("document.querySelector('.ww-brand img')?.naturalWidth>0");
   const shell=await ev(`(()=>{const h=document.querySelector('.ww-header'),f=document.querySelector('.ww-footer'),select=h.querySelector('select');return {links:[...h.querySelectorAll('.ww-nav a')].map(a=>a.dataset.wwLink),current:h.querySelector('[aria-current=page]').dataset.wwLink,logo:h.querySelector('img').naturalWidth>0,theme:select.value,enabled:!select.disabled,legal:[...f.querySelectorAll('a')].map(a=>a.href)}})()`);
   assert.deepEqual(shell.links,['home','explore','calendar','shopping','about']);
   assert.equal(shell.current,'shopping');assert.ok(shell.logo&&shell.enabled);assert.equal(shell.theme,'auto');
   assert.deepEqual(shell.legal,['https://privacy.weiweipaigu.com/','https://terms.weiweipaigu.com/']);
   await ev("(()=>{const s=document.querySelector('[data-ww-theme-control]');s.value='"+(mode==='day'?'night':'day')+"';s.dispatchEvent(new Event('change'))})()");
   assert.equal(await ev("document.documentElement.dataset.wwTheme"),mode==='day'?'night':'day');
   await ev("(()=>{const s=document.querySelector('[data-ww-theme-control]');s.value='auto';s.dispatchEvent(new Event('change'))})()");
   assert.equal(await ev("document.documentElement.dataset.wwTheme"),mode);
   if(label!=='narrow')await shot(mode+'-'+label,mobile);
   console.log(mode,label,'OK');
  }
  fixtures=true;
  await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await call('Page.navigate',{url:base+'?from=home#product-qa-active'});
  await waitFor("document.querySelector('#product-qa-active.is-target') && window.__stats.length===1");
  assert.deepEqual(await ev("window.__stats"),[{p_product:'qa-active',p_event:'landing',p_source:'home'}]);
  assert.deepEqual(await ev("[...document.querySelectorAll('.product-card')].map(x=>x.dataset.status)"),['active','upcoming','ended']);
  assert.equal(await ev("document.querySelectorAll('a[data-shop-click]').length"),1);
  assert.equal(await ev("document.querySelectorAll('.copy-code').length"),1);
  assert.equal(await ev("document.querySelector('a[data-shop-click]').href"),'https://example.com/qa-only');
  await ev("document.querySelector('.copy-code').click()");
  await waitFor("document.querySelector('.copy-result').textContent==='已複製'");
  assert.equal(await ev("window.__clipboard"),'TEST-ONLY');
  await ev("document.querySelector('.offer-details summary').click();document.querySelector('.product-story summary').click()");
  assert.ok(await ev("document.querySelector('.offer-details').open&&document.querySelector('.product-story').open"));
  const point=await ev("(()=>{const a=document.querySelector('a[data-shop-click]');a.scrollIntoView({block:'center',behavior:'instant'});const r=a.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
  await call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
  await waitFor("window.__stats.length===2");
  assert.deepEqual(await ev("window.__stats.at(-1)"),{p_product:'qa-active',p_event:'shop_click',p_source:'home'});
  assert.ok(await ev("location.hash==='#product-qa-active'"));
  console.log(mode,'fixture groups, coupon, anchors, tracking interception, expanded details OK');
 }
 assert.deepEqual(errors,[],'uncaught errors');
 console.log('Shopping responsive and behavioral QA passed; no production statistic was sent.');
}finally{ws?.close();chrome.kill();server.close();await sleep(250);await rm(profile,{recursive:true,force:true}).catch(()=>{});}
