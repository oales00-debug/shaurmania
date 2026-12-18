// Standalone, private test build for Workers Free. It has no production mode.
import {handle} from '../worker.mjs';
import {initialize} from './config.mjs';
import {maintenance} from './notifications.mjs';
import {stmt,first,check,json,Failure} from './core.mjs';
import {device,promptDevice,redirect,devices,identify,throttle,html} from './devices.mjs';
import {files,source,embedded,schema} from '../deploy/resources.mjs';

const origin='https://shaurmania-staging.oales00-debug.workers.dev';
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',
  css:'text/css; charset=utf-8',png:'image/png',webp:'image/webp',woff2:'font/woff2',svg:'image/svg+xml'};
const enc=new TextEncoder();
const cacheKey=sha=>'release/'+sha;

async function installAsset(media,name,sha){
  // Fetch only from our pinned public snapshot. Never forward a browser request or any client header.
  const response=await fetch('https://raw.githubusercontent.com/oales00-debug/shaurmania/'+source+'/'+name,
    {redirect:'manual',signal:AbortSignal.timeout(16000)}).catch(()=>{throw new Failure(502,'ASSET_FETCH')});
  check(response.ok,502,'SOURCE');
  const data=await response.arrayBuffer();
  check(data.byteLength>0&&data.byteLength<=10*1024*1024,502,'SIZE');
  const prefix=enc.encode('blob '+data.byteLength+'\x00');
  const raw=new Uint8Array(prefix.length+data.byteLength);
  raw.set(prefix);raw.set(new Uint8Array(data),prefix.length);
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-1',raw));
  const blob=Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('');
  check(blob===sha,502,'VERSION');
  try{await media.put(cacheKey(sha),data)}catch{ /* simultaneous KV writes may be throttled */ }
  return data;
}
async function resolveAsset(env,name){
  if(Object.hasOwn(embedded,name))return embedded[name];
  const sha=files[name];
  const saved=await env.MEDIA.get(cacheKey(sha),'arrayBuffer');
  if(saved)return saved;
  return installAsset(env.MEDIA,name,sha);
}
export async function assets(request,env){
  const u=new URL(request.url);
  if(['/admin','/privacy','/order'].includes(u.pathname))return redirect(u.pathname+'/'+u.search);
  const p=u.pathname.slice(1)+(u.pathname.endsWith('/')?'index.html':'');
  if(!Object.hasOwn(files,p)&&!Object.hasOwn(embedded,p))return json({error:'NOT_FOUND'},404);
  const ext=p.split('.').pop();
  const data=request.method==='HEAD'?null:await resolveAsset(env,p);
  return new Response(data,{headers:{'Content-Type':types[ext],
    'Cache-Control':['html','js','mjs','css'].includes(ext)?'private, no-store':'private, max-age=3600',
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
}
async function bootstrap(ctx){
  const db=ctx.db;
  const prior=await first(db,"SELECT count(*) n FROM sqlite_master WHERE type='table' AND name NOT GLOB '_cf_*' AND name NOT GLOB 'sqlite_*'");
  if(prior.n===0 || !await first(db,"SELECT 1 FROM sqlite_master WHERE type='index' AND name='device_expiry'")){
    check(prior.n===0 || await first(db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='test_devices'"),503,'SETUP');
    // Prepare indices only after the referenced tables have been created.
    for(const tables of [true,false]){
      const group=schema.filter(sql=>sql.startsWith('CREATE TABLE')===tables);
      await db.batch(group.map(sql=>stmt(db,sql)));
    }
  }
  await initialize(ctx);
}
const entrances=['/','/order','/order/','/admin','/admin/','/admin/devices/','/privacy','/privacy/','/shaurmania/'];
async function respond(request,bindings,execution){
  const url=new URL(request.url);
  check(url.origin===origin&&(!bindings.MODE||bindings.MODE==='staging'),403,'FORBIDDEN');
  const path=url.pathname;
  check(!/[%\\]/.test(path)&&!path.includes('//'),404,'NOT_FOUND');
  const get=request.method==='GET';
  if(!get && request.method!=='HEAD'){
    check(request.method==='POST',405,'METHOD');
    check(request.headers.get('Origin')===origin,403,'FORBIDDEN');
    check(!['cross-site','same-site'].includes(request.headers.get('Sec-Fetch-Site')),403,'FORBIDDEN');
  }
  const db=bindings.DB;
  check(db&&bindings.MEDIA,503,'SETUP');
  const d=await device(request);
  const env={DB:db,MEDIA:bindings.MEDIA,APP_ORIGIN:origin,MODE:'staging',CONTACT_DAYS:'7',
    OWNER_EMAIL:bindings.OWNER_EMAIL||'owner@shaurmania.invalid',
    // Independent 256-bit device keys. No shared password, token list, or secret in source control.
    SESSION_SECRET:bindings.SESSION_SECRET||d.token,LIMIT:throttle(db,d),ASSETS:{fetch:req=>assets(req,env)}};
  const ctx={request,env,db,hooks:{},now:Date.now};
  const entry=get&&entrances.includes(path);
  if(entry)await bootstrap(ctx);
  const who=await identify(db,d,env.OWNER_EMAIL);
  if(!who){
    if(entry)return promptDevice(d,url);
    return json({error:'SESSION'},401);
  }
  if(/^\/(api\/)?admin(\/|$)/i.test(path))check(who.email,403,'FORBIDDEN');
  if(path==='/admin/devices/')return devices(ctx,d,who);
  if(path==='/admin/assets/'){
    check(who.role==='owner'&&get,403,'FORBIDDEN');
    const names=Object.keys(files);
    const state=await Promise.all(names.map(async name=>[name,Boolean(await env.MEDIA.get(cacheKey(files[name]),'stream').then(s=>{if(s)s.cancel().catch(()=>{});return s}))]));
    const missing=state.filter(x=>!x[1]).map(x=>x[0]);
    const q='<nav><a href="/admin/">Адмінпанель</a></nav><h1>Файли сайту</h1><p>Cloudflare KV · '+(names.length-missing.length)+' / '+names.length+'</p>';
    return html(q+(missing.length?'<form method="post" action="/admin/import/"><button name="file" value="batch">Підготувати наступні файли</button></form>':'')+missing.map(name=>'<form method="post" action="/admin/import/"><button name="file" value="'+name+'">'+name+'</button></form>').join(''));
  }
  if(path==='/admin/import/'){
    check(who.role==='owner'&&request.method==='POST',403,'FORBIDDEN');
    const input=await request.formData();
    const p=input.get('file');
    if(p==='batch'){
      let n=0;
      for(const name of Object.keys(files)){
        const present=await env.MEDIA.get(cacheKey(files[name]),'stream');
        if(present){present.cancel().catch(()=>{});continue}
        await resolveAsset(env,name);
        if(++n===3)break;
      }
      return redirect('/admin/assets/');
    }
    check(typeof p==='string'&&Object.hasOwn(files,p),400);
    await resolveAsset(env,p);
    return redirect('/admin/assets/');
  }
  return handle(request,env,execution,{pairedPrincipal:who.email||'guest@shaurmania.invalid'});
}
export default {
  async fetch(request,env,execution){
    let result;
    try{result=await respond(request,env,execution)}
    catch(e){result=e instanceof Failure?json({error:e.message},e.status):json({error:'UNAVAILABLE'},503)}
    const wrapped=new Response(result.body,result);
    wrapped.headers.set('X-Robots-Tag','noindex, nofollow, noarchive');
    wrapped.headers.set('X-Frame-Options','DENY');
    // HTML forms need a same-origin Origin header. Never send referrers off-site.
    wrapped.headers.set('Referrer-Policy','same-origin');
    return wrapped;
  },
  async scheduled(_event,bindings){
    if(!bindings.DB||!bindings.MEDIA||bindings.MODE&&bindings.MODE!=='staging')return;
    const db=bindings.DB;
    if(!await first(db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='test_devices'"))return;
    await maintenance({db,env:{MODE:'staging',CONTACT_DAYS:'7'},hooks:{},now:Date.now});
    await db.batch([stmt(db,'DELETE FROM test_devices WHERE expires<=unixepoch()'),
      stmt(db,'DELETE FROM test_throttle WHERE minute<?',Math.floor(Date.now()/60000)-5)]);
  }
};
