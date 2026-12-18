import {local} from './server/local.mjs';
import site from './deploy/store-worker.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';

const origin='https://shaurmania.oales00-debug.workers.dev';
function setup(t,blank=true){
 const app=local(); t.after(()=>app.close());
 const {db}=app;
 if(blank){
   db.exec('PRAGMA foreign_keys=OFF');
   for(const r of db.prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%'").all())db.exec('DROP TABLE "' + r.name + '"');
   db.exec('PRAGMA foreign_keys=ON');
 }
 const env={DB:app.env.DB,MEDIA:app.env.MEDIA};
 const call=(p,cookie='',data,headers={})=>site.fetch(new Request(origin+p,{method:data?'POST':'GET',
  headers:{'Content-Type':'application/json',Origin:origin,Cookie:cookie,...headers},
  body:data?JSON.stringify(data):undefined}),env,{waitUntil(){throw Error('Unexpected notification')}});
 async function owner(){
   const login=await call('/admin/');
   assert.equal(login.status,401);
   const code=(await login.text()).match(/<code>([A-F0-9 ]+)<\/code>/)[1].replaceAll(' ','');
   db.prepare('INSERT INTO test_devices(id) VALUES(?)').run(code);
   return login.headers.get('Set-Cookie').split(';')[0];
 }
 return {call,env,db,owner};
}
test('Public menu opens without device pairing and never serves the private landing page',async t=>{
 const {call,db,env}=setup(t);
 for(const path of ['/','/shaurmania/order/','/order','/index.html']){
   const res=await call(path+'?lang=uk&token=ignored');
   assert.equal(res.headers.get('location'),'/order/?lang=uk');
 }
 for(const path of ['/order/?lang=uk','/order/shop.mjs','/order/style.css','/privacy/','/common.mjs']){
   const res=await call(path);assert.equal(res.status,200);
   assert.equal(res.headers.get('set-cookie'),null);
 }
 const script=await (await call('/order/shop.mjs')).text();
 assert.doesNotMatch(script,/^(import|export) /m);
 assert.doesNotMatch(script,/server\/store\.mjs|store_control|sessionKey/);
 assert.match(script,/const \[accept,placeOrder\]/);
 const res=await call('/api/menu');
 assert.equal(res.status,200);
 assert.equal(res.headers.get('set-cookie'),null);
 const menu=await res.json();
 assert.equal(menu.salesEnabled,false);assert.equal(menu.test,false);assert.equal(menu.open,false);
 assert.deepEqual(menu.settings.business,{});assert.equal(menu.menu.products.length,10);
 assert.equal(menu.settings.min,1400);assert.equal(menu.settings.fee,350);assert.equal(menu.settings.free,2000);
 assert.equal(menu.menu.products[0].text.uk.name,'Класична');
 for(const path of ['/api/quote','/api/orders'])assert.equal((await call(path,'',{accepted:true,enabled:true,test:false})).status,409);
 assert.equal((await call('/api/admin/state','','',{'Cf-Access-Authenticated-User-Email':'owner@shaurmania.invalid'})).status,401);
 assert.equal((await call('/api/admin/sales','',{enabled:true})).status,401);
 assert.equal((await call('/admin/panel.mjs')).status,401);
 assert.equal((await call('/server/store.mjs')).status,404);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM orders').get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM contacts').get().n,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM test_devices').get().n,0);
 assert.equal((await site.fetch(new Request('https://preview.example.com/order/'),env)).status,403);
});
test('Storefront refuses a staging DB and cannot silently reuse its staff or orders',async t=>{
 const {call}=setup(t,false);assert.equal((await call('/api/menu')).status,503);
});
test('A manager cannot open incomplete sales, reuse stale data, or rely on schedule alone',async t=>{
 const {call,owner,db}=setup(t),cookie=await owner();
 const state=await (await call('/api/admin/state',cookie)).json();
 assert.equal(state.test,false);assert.equal(state.salesEnabled,false);assert.ok(state.missing.includes('FAVV'));
 const go={enabled:true,verified:true,confirm:'START',days:5,version:1};
 assert.equal((await call('/api/admin/sales',cookie,go)).status,409);
 assert.equal((await call('/api/admin/sales',cookie,go,{Origin:'https://other.example.com'})).status,403);
 const draft=state.settings;draft.business.controller='Unpublished';draft.closed=false;
 assert.equal((await call('/api/admin/config',cookie,{version:1,settings:draft})).status,200);
 const menu=await (await call('/api/menu')).json();
 assert.equal(menu.salesEnabled,false);assert.ok(!JSON.stringify(menu).includes('Unpublished'));
 assert.equal(db.prepare('SELECT enabled FROM store_control').get().enabled,0);
});
test('Isolated in-memory launch, concurrent checkout, automatic pause, sales stop and retention',async t=>{
 const {call,owner,db,env}=setup(t),cookie=await owner();
 const {settings:s}=await (await call('/api/admin/state',cookie)).json();
 for(const k in s.business)s.business[k]='Fixture';
 s.business.email='kitchen@example.org';s.privacy.date='2026-12-18';s.privacy.version='1';s.allergensApproved=true;
 for(const l of Object.keys(s.terms)){s.terms[l]='Fixture';for(const k in s.privacy[l])s.privacy[l][k]='Fixture'}
 s.eta='30';
 assert.equal((await call('/api/admin/config',cookie,{version:1,settings:s})).status,200);
 db.prepare('UPDATE schedule SET hours=?').run(JSON.stringify(Array(7).fill(['00:00','24:00'])));
 const post=(v,confirm)=>call('/api/admin/sales',cookie,{version:v,enabled:true,days:5,verified:true,confirm});
 assert.equal((await post(2,'')).status,400);assert.equal((await post(1,'START')).status,409);
 assert.equal((await post(2,'START')).status,200);
 const res=await call('/api/menu'),user=res.headers.get('set-cookie').split(';')[0],menu=await res.json();
 assert.equal(menu.open,true);assert.equal(menu.test,false);
 const headers={'Idempotency-Key':crypto.randomUUID()};
 const order={lang:'uk',method:'cash',accepted:true,version:menu.version,termsVersion:menu.settings.termsVersion,total:1750,items:[{id:'mini',qty:1},{id:'cola',qty:2}],
 name:'Fixture',phone:'00000000',point:[51.2211,4.3997],address:'Grote Markt 1, 2000 Antwerpen'};
 const mock=t.mock.method(globalThis,'fetch',async url=>{
   assert.ok(String(url).startsWith('https://geo.api.vlaanderen.be/'));
   return Response.json({LocationResult:[{Housenumber:'1',Thoroughfarename:'Grote Markt',FormattedAddress:order.address,Location:{Lat_WGS84:order.point[0],Lon_WGS84:order.point[1]}}]});
 });
 const result=await Promise.all(Array.from({length:20},()=>call('/api/orders',user,order,headers)));
 assert.equal(result.filter(x=>x.status===201).length,1);assert.equal(result.filter(x=>x.status===200).length,19);
 assert.equal(db.prepare('select count(*) n from orders where test=0').get().n,1);
 assert.ok(mock.mock.callCount()>0);
 assert.equal((await call('/api/admin/sales',cookie,{enabled:false,version:menu.version})).status,200);
 assert.equal((await call('/api/orders',user,order,headers)).status,409);
 assert.equal((await call('/api/status',user,undefined,headers)).status,200);
 assert.equal((await post(menu.version+1,'START')).status,200);
 db.prepare('UPDATE schedule SET hours=?').run(JSON.stringify(s.hours));
 assert.equal((await call('/api/admin/config',cookie,{settings:s,version:menu.version+2})).status,409);
 s.termsVersion=menu.settings.termsVersion;
 s.allergensApproved=false;assert.equal((await call('/api/admin/config',cookie,{settings:s,version:menu.version+2})).status,200);
 assert.equal((await (await call('/api/menu')).json()).salesEnabled,false);
 await site.scheduled({},env);
 assert.equal(db.prepare('SELECT count(*) n FROM contacts').get().n,1);
 db.exec("UPDATE orders SET closedAt=1,status='delivered'");
 await site.scheduled({},env);assert.equal(db.prepare('SELECT count(*) n FROM contacts').get().n,0);
});
test('Preorder dispatches one private alert only after persistence, including owner recovery',async t=>{
 const {call,env,owner,db}=setup(t),cookie=await owner(),sent=[];
 env.ORDER_ALERTS={async announce(id,total,ticket){assert.match(ticket,/готівка при отриманні/);assert.match(ticket,/maps.google.com/);assert.match(ticket,/2 — 16 €/);sent.push([id,total]);return {ok:true}}};
 const menu=await (await call('/api/menu')).json();
 assert.equal(menu.preorders,true);
 t.mock.method(globalThis,'fetch',async()=>Response.json({LocationResult:[{Housenumber:'1',Thoroughfarename:'Grote Markt',FormattedAddress:'Grote Markt 1, 2000 Antwerpen',Location:{Lat_WGS84:51.2211,Lon_WGS84:4.3997}}]}));
 const headers={'Idempotency-Key':crypto.randomUUID()},payload={name:'Fixture',phone:'00000000',address:'Grote Markt 1, 2000 Antwerpen',point:[51.2211,4.3997],demo:true,method:'cash',version:menu.version,items:[{id:'mini',qty:2}],total:1950,confirmed:true};
 const queue=[];
 const send=()=>site.fetch(new Request(origin+'/api/preorders',{method:'POST',headers:{...headers,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(payload)}),env,{waitUntil:p=>queue.push(p)});
 for(const r of await Promise.all([send(),send()]))assert.equal(r.status,200,await r.text());
 await Promise.all(queue);
 assert.deepEqual(sent,[['P-1',1950]]);
 const list=async()=> (await (await call('/api/admin/preorders',cookie)).json()).list;
 assert.equal((await list())[0].contact.method,'cash');
 assert.equal((await list())[0].alert,'sent');
 const resend=()=>call('/api/admin/preorders',cookie,{notifyId:1,previous:'missing'});
 await resend();assert.equal(sent.length,1);
 db.exec('DELETE FROM preorder_alerts');
 assert.equal((await resend()).status,200);assert.equal(sent.length,2);
 assert.equal((await list())[0].alert,'sent');
});
