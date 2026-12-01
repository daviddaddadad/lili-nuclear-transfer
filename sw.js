const files = [{"name":"index.html","hash":"LYKwIZ1l0WXt+Qy6ox5c0pQ5pWiDFn0yP8PvLyypbig="},{"name":"classroom.css","hash":"s5AZu4GqH++KxtgH8XhB+xqcB8YZps+rEyw5vyU//zw="},{"name":"portable.js","hash":"IlxxgXEyVWOipz7eudO8X2gp719FYUQ9S0++PBDKdpM="},{"name":"lesson.js","hash":"rHj7MoBRaw9+CEup9KlOS/BwFm4BevLMJrAaJdHAPZc="},{"name":"offline.js","hash":"ee/qA82INPNM8fTzEPwtxAhANHJJ5VLB2BMZ1KZCdIo="},{"name":"app.webmanifest","hash":"4lGC58+P9iizyQS6+dAZYiwX5nzCOf1P0fyVh8WpGWw="},{"name":"icon-192.png","hash":"pBnzgG3iqWkmcrBRrSr8CwGw6U1NbEJuFdu/rS89rOg="},{"name":"icon-512.png","hash":"VIHT6TDGnM1Hkc7cXr9GSTfr0+bwuv3d3JaJ1aI2rZw="},{"name":"assets/dish-scene.png","hash":"G0FH6JksAOfroJasTyR72fVl6+4ak70Eef7oGAtJLrk="},{"name":"assets/experiment-parts.png","hash":"yFHBlaCCPCLJ1t5KF49LwzeuWRfQ6//XlLrdJAFEuKs="},{"name":"assets/development-stages.png","hash":"+S3HM2VUH3Bd+QMgpmvUvXTh/m2o9ptKEY0hVu+OFjA="},{"name":"assets/pipette-open.png","hash":"5autItSKlmNo1k50X7rB0cwgKY0u72b4uI5WF10uiaQ="},{"name":"assets/scientist.glb","hash":"dE3nSF2EGfyhIilDtQPOKKny6JQXNXnWXzLgUTlCSqk="},{"name":"assets/portrait.png","hash":"BJneLSaeFMGlhFBC7f0ePAjmILhF4CFJgjf5B4XiGq8="},{"name":"audio/n01.wav","hash":"3Lah2l0Lhc+yD5dw3o8r6xIU2F3aTn0Oi+Brjj4rvNQ="},{"name":"audio/n02.wav","hash":"7o21siuiipNRSkYU0royM0qUz4+Hp49TWZm5XVbZJv0="},{"name":"audio/n03.wav","hash":"Tnrsh5CZK7LmumDSPmT4CNWx2E5RlR6E65bu/tK2kfM="},{"name":"audio/n04.wav","hash":"h0HY6mwag5X7K6xskwpGDFh/AcRe/0mdnr9/Eiv1xPU="},{"name":"audio/n05.wav","hash":"k754qW+d8P2+dAG9jXygYtgBx0x1Dy/pnKPA6uwBsDM="},{"name":"audio/n06.wav","hash":"TGO6dwEk+2JDio7vKtW8EEM1hlxcDnj81bet2KZtoYQ="},{"name":"audio/n07.wav","hash":"TCyN0rQUk6zQsgkYC+kJ7xUCDiG+9xLh/qgxQFlb/GQ="},{"name":"audio/n08.wav","hash":"PEjzQhtk3RrEqtgtyDYHH48ViVizjvod6ebLWmT+DKM="},{"name":"audio/n09.wav","hash":"qRdfaeIo/SCbS2vnjM+vMCh1djMjkO0wr69+1s6fOMI="},{"name":"audio/n10.wav","hash":"Ir0wMiQ0no02VnGGKge28327nLepjrXMTD2vzhM5WdI="},{"name":"audio/n11.wav","hash":"sZIIe6H4orsT/p3zKdSt/TbyU8gpTPuoe5+dXKl4fYI="},{"name":"audio/n12.wav","hash":"+pz3qwZgzrk591LxjqGtmmgdA4xI2kTyQK8IcZ1yXts="},{"name":"speech/engine.wasm","hash":"4qMxlurNbNfYYzkvh3uTYGZNdhTOl83fneW15jfizPk="},{"name":"speech/worker.js","hash":"OiuK8DtOYof21rnkzYvXhK9ytBc3x18aHcax/nIC3vg="},{"name":"speech/mandarin.bin","hash":"lxhVi6SzCI5OBBMtErLfjQFExu8LJiErqtM9vBUa1Cs="},{"name":"licenses.txt","hash":"O2uzcpmvhUVCNMk0X0Q+3NK75LPGXwHd0lawQFtw6LE="}];
const version = "5f064b836c2242e7";
const root = self.registration.scope;
const prefix = 'lili-lesson:' + new URL(root).pathname + ':';
const cacheName = prefix + version;
const index = new URL('index.html',root).href;
const entries = new Map(files.map(file=>[new URL(file.name,root).href,file]));
let saving;
async function populate(){
  if(saving)return saving;
  saving=(async()=>{
    const cache=await caches.open(cacheName);
    const existing=new Set((await cache.keys()).map(key=>key.url));
    const todo=[...entries].filter(([url])=>!existing.has(url));
    async function load(){
      while(todo.length){
        const [url,file]=todo.shift();
        const response=await fetch(new Request(url,{cache:'no-cache',integrity:'sha256-'+file.hash}));
        if(!response.ok || response.status!==200)throw Error('Incomplete resource');
        await cache.put(url,response);
      }
    }
    const results=await Promise.allSettled([load(),load(),load()]);
    if(results.some(item=>item.status==='rejected'))throw Error('Incomplete download');
  })();
  try {await saving;} finally {saving=null;}
}
self.addEventListener('install',event=>event.waitUntil(populate()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith(prefix)&&name!==cacheName)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('message',event=>event.waitUntil((async()=>{
  const type=event.data?.type;
  if(type!=='offline-check' && type!=='offline-repair')return;
  try {
    if(type==='offline-repair')await populate();
    const cached=new Set((await (await caches.open(cacheName)).keys()).map(request=>request.url));
    event.source?.postMessage({type:'offline-status',complete:[...entries.keys()].every(url=>cached.has(url))});
  } catch {event.source?.postMessage({type:'offline-status',complete:false});}
})()));
async function serve(request,key){
  const cache=await caches.open(cacheName), response=await cache.match(key);
  if(!response)return fetch(request);
  const range=request.headers.get('range');
  if(!range || !/\/audio\//.test(new URL(key).pathname))return response;
  const match=/^bytes=(\d*)-(\d*)$/.exec(range);
  if(!match || (!match[1]&&!match[2]))return response;
  const blob=await response.blob(), size=blob.size;
  const start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]));
  const end=match[1]&&match[2]?Math.min(size-1,Number(match[2])):size-1;
  if(start>end || start>=size)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
  return new Response(blob.slice(start,end+1),{status:206,headers:{
    'Content-Type':'audio/wav','Accept-Ranges':'bytes','Content-Range':'bytes '+start+'-'+end+'/'+size,
    'Content-Length':String(end-start+1)
  }});
}
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);url.search='';url.hash='';
  const key=url.href===root?index:url.href;
  if(entries.has(key))event.respondWith(serve(event.request,key));
});
