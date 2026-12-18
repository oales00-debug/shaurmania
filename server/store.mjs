import {relayHooks,ensureAlerts,alertPre,drainAlerts,maintenance} from './notifications.mjs';
// Public store. No staging identity, database or message destinations are inherited.
import {handle} from '../worker.mjs';
import {assets} from './dashboard.mjs';
import {initialize,config,missingLaunchData,changed} from './config.mjs';
import {body,event,stmt,first,rows,check,json,Failure,integer,decodeNotes} from './core.mjs';
import {device,promptTeam,redirect,devices,identify,throttle} from './devices.mjs';
import {schema} from '../deploy/resources.mjs';
import {preorder,syncIntake} from './orders.mjs';
import {hash} from './access.mjs';

const origin='https://shaurmania.oales00-debug.workers.dev';
const gate='SELECT sessionKey,enabled,contactDays FROM store_control WHERE id=1';
async function start(ctx){
  const db=ctx.db;
  const prior=await first(db,"SELECT count(*) n FROM sqlite_master WHERE type='table' AND name NOT GLOB '_cf_*' AND name NOT GLOB 'sqlite_*'");
  if(prior.n)check(await first(db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='store_control'"),503,'WRONG_DB');
  for(const tables of [true,false]){
    const group=schema.filter(q=>q.startsWith('CREATE TABLE')===tables);
    await db.batch(group.map(q=>stmt(db,q)));
  }
  await initialize(ctx);
  // A random server key is created once in private D1. Do not return this row to clients.
  await stmt(db,'INSERT OR IGNORE INTO store_control(id,sessionKey) VALUES(1,lower(hex(randomblob(32))))').run();
  return first(db,gate);
}
async function control(ctx){
  try{
    const record=await first(ctx.db,gate);
    if(record)return record;
  }catch(e){
    if(!String(e).includes('no such table'))throw e;
  }
  return start(ctx);
}
async function sales(ctx,who){
  check(who.role==='owner',403,'FORBIDDEN');
  const data=await body(ctx.request,1024);
  const state=await config(ctx),enable=data.enabled;
  changed(data.version===state.version);
  check(typeof enable==='boolean');
  if(enable){
    check(data.confirm==='START'&&data.verified===true&&integer(data.days,1,3650));
    check(!missingLaunchData(state.settings).length,409,'INCOMPLETE');
  }
  const days=enable?data.days:state.contactDays;
  await ctx.db.batch([
    stmt(ctx.db,'UPDATE configuration SET version=CASE WHEN version=? THEN version+1 ELSE 0 END WHERE id=1',state.version),
    stmt(ctx.db,'UPDATE store_control SET enabled=?,contactDays=? WHERE id=1',enable?1:0,days),
    event(ctx.db,ctx.now(),who.email,enable?'sales_on':'sales_off',null,null,enable?'days='+days:'')
  ]);
  return json({salesEnabled:enable});
}
async function route(request,bindings,exec){
  const u=new URL(request.url),p=u.pathname,read=request.method==='GET'||request.method==='HEAD';
  check(u.origin===origin&&(!bindings.MODE||bindings.MODE==='production'),403,'FORBIDDEN');
  check(!/[%\\]/.test(p)&&!p.includes('//'),404,'NOT_FOUND');
  if(!read){
    check(request.method==='POST',405,'METHOD');
    check(request.headers.get('Origin')===origin&&!['cross-site','same-site'].includes(request.headers.get('Sec-Fetch-Site')),403,'FORBIDDEN');
  }
  if(read&&['/','/index.html','/order','/order/index.html','/shaurmania','/shaurmania/','/shaurmania/order','/shaurmania/order/','/shaurmania/order/index.html'].includes(p)){
    const l=u.searchParams.get('lang');
    return redirect('/order/'+(['nl','uk','en','fr'].includes(l)?'?lang='+l:''));
  }
  if(read&&p==='/admin')return redirect('/admin/');
  const admin=/^\/(api\/)?admin(\/|$)/i.test(p);
  const db=bindings.DB,env={DB:db,MEDIA:bindings.MEDIA,APP_ORIGIN:origin,MODE:'production',OWNER_EMAIL:'owner@shaurmania.invalid'};
  check(db&&env.MEDIA,503,'SETUP');
  env.ASSETS={fetch:req=>assets(req,env)};
  const hooks={storefront:true,...relayHooks(bindings)};
  const ctx={env,request,db,hooks,now:Date.now,defer:task=>exec.waitUntil(task)};
  if(!admin&&read&&!p.startsWith('/api/')){
    if(p.startsWith('/media/'))return handle(request,env,exec,hooks);
    return assets(request,env);
  }
  const flags=await control(ctx);
  if(p==='/api/menu'||p==='/api/preorders'||p.startsWith('/api/admin/')){
    try{await first(db,'SELECT active FROM preorder_control WHERE id=1')}
    catch(e){
      if(!String(e).includes('no such table'))throw e;
      await db.batch([
        stmt(db,'CREATE TABLE IF NOT EXISTS preorders (id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT UNIQUE NOT NULL, created INTEGER NOT NULL, lines TEXT NOT NULL, total INTEGER NOT NULL, delivery INTEGER NOT NULL)'),
        stmt(db,'CREATE TABLE IF NOT EXISTS preorder_control (id INTEGER PRIMARY KEY CHECK(id=1),active INTEGER NOT NULL)')]);
        await db.batch([stmt(db,'INSERT OR IGNORE INTO preorder_control VALUES(1,1)')
      ]);
    }
    hooks.preorders=!flags.enabled&&!flags.contactDays&&Boolean((await first(db,'SELECT active FROM preorder_control WHERE id=1'))?.active);
  }
  env.SESSION_SECRET=flags.sessionKey;
  if(admin){
    const d=await device(request),who=await identify(db,d,env.OWNER_EMAIL);
    if(!who?.email){
      if(read&&['/admin/','/admin/index.html','/admin/devices/'].includes(p))return promptTeam(d);
      return json({error:'SESSION'},401);
    }
    hooks.pairedPrincipal=who.email;
    if(p==='/api/admin/state'&&read&&!u.searchParams.get('before'))await syncIntake(db);
    if(p==='/api/admin/preorders'){
      check(who.role==='owner',403,'FORBIDDEN');
      if(!read){
        const {active,notifyId,previous}=await body(request,1024);
        if(notifyId!==undefined){
          check(hooks.announce&&integer(notifyId,1,Number.MAX_SAFE_INTEGER));
          await ensureAlerts(db);
          check(await first(db,'SELECT id FROM preorders WHERE id=?',notifyId),404,'NOT_FOUND');
          if(previous==='missing')await stmt(db,'INSERT OR IGNORE INTO preorder_alerts(pid) VALUES(?)',notifyId).run();
          else if(['review','failed'].includes(previous))await stmt(db,"UPDATE preorder_alerts SET state='pending',due=0 WHERE pid=? AND state=?",notifyId,previous).run();
          await alertPre(ctx,notifyId);
          return json(await first(db,'SELECT state FROM preorder_alerts WHERE pid=?',notifyId));
        }
        check(typeof active==='boolean'&&!flags.enabled&&!flags.contactDays);
        await stmt(db,'UPDATE preorder_control SET active=? WHERE id=1',Number(active)).run();
        return json({active});
      }
      const before=Number(u.searchParams.get('before')||Number.MAX_SAFE_INTEGER);
      check(Number.isSafeInteger(before)&&before>0);
      await ensureAlerts(db);
      const list=await rows(db,"SELECT id,created,lines,total,delivery,coalesce(a.state,'missing') AS alert,d.payload FROM preorders p LEFT JOIN preorder_alerts a ON a.pid=p.id LEFT JOIN preorder_details d ON d.pid=p.id AND d.expires>? WHERE id<? ORDER BY id DESC LIMIT 51",ctx.now(),before);
      return json({list:list.slice(0,50).map(({payload,...r})=>({...r,contact:payload?{...JSON.parse(payload),...decodeNotes(JSON.parse(payload).extra)}:null,lines:JSON.parse(r.lines)})),more:list.length>50});
    }
    if(p==='/admin/devices/')return devices(ctx,d,who);
    if(p==='/api/admin/sales'&&!read)return sales(ctx,who);
  }
  if(!flags.enabled&&!read&&(p==='/api/orders'||p==='/api/quote'))return json({error:'CLOSED'},409);
  env.LIMIT={async limit({key}){
    const id=await hash(ctx,'request-rate',key);
    return throttle(db,{id}).limit({key});
  }};
  if(p==='/api/preorders'&&request.method==='POST')return preorder(ctx,await body(request));
  return handle(request,env,exec,hooks);
}
export default {
  async fetch(request,bindings,exec){
    let res;
    try{res=await route(request,bindings,exec)}
    catch(e){res=e instanceof Failure?json({error:e.message},e.status):json({error:'UNAVAILABLE'},503)}
    const out=new Response(res.body,res),h=out.headers;
    h.set('Referrer-Policy','same-origin');
    h.set('X-Frame-Options','DENY');
    h.set('X-Content-Type-Options','nosniff');
    h.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    if(!h.has('Content-Security-Policy'))h.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; connect-src 'self' https://geo.api.vlaanderen.be; img-src 'self' data: blob: https://tile.openstreetmap.org; style-src 'self' 'unsafe-inline'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'");
    if(/^\/(api|admin)(\/|$)/i.test(new URL(request.url).pathname)){
      h.set('Cache-Control','private, no-store');
      h.set('X-Robots-Tag','noindex, nofollow, noarchive');
    }
    return out;
  },
  async scheduled(_evt,bindings){
    if(!bindings.DB||!bindings.MEDIA||bindings.MODE&&bindings.MODE!=='production')return;
    const db=bindings.DB;
    const ready=await first(db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='store_control'");
    if(!ready)return;
    const now=Date.now();
    const ctx={db,now:Date.now,env:{MODE:'production',APP_ORIGIN:origin},hooks:relayHooks(bindings)};
    if(await first(db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='preorder_details'"))await stmt(db,'DELETE FROM preorder_details WHERE expires<=?',now).run();
    if(ctx.hooks.announce){await drainAlerts(ctx);await maintenance(ctx)}
    await db.batch([stmt(db,'DELETE FROM test_devices WHERE expires<=unixepoch()'),
      stmt(db,'DELETE FROM test_throttle WHERE minute<?',Math.floor(now/60000)-5),
      stmt(db,`DELETE FROM contacts WHERE orderId IN (SELECT o.id FROM orders o JOIN store_control sc ON sc.id=1
        WHERE o.test=0 AND sc.contactDays IS NOT NULL AND o.closedAt IS NOT NULL AND o.closedAt < ? - sc.contactDays*86400000)`,now)]);
  }
};
