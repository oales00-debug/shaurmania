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
 name:'Fixture',phone:'00000000',extra:'Unit 12',comment:'No onion',cashTender:'50',point:[51.2211,4.3997],address:'Grote Markt 1, 2000 Antwerpen'};
 const mock=t.mock.method(globalThis,'fetch',async url=>{
   assert.ok(String(url).startsWith('https://geo.api.vlaanderen.be/'));
   return Response.json({LocationResult:[{Housenumber:'1',Thoroughfarename:'Grote Markt',FormattedAddress:order.address,Location:{Lat_WGS84:order.point[0],Lon_WGS84:order.point[1]}}]});
 });
 const result=await Promise.all(Array.from({length:20},()=>call('/api/orders',user,order,headers)));
 assert.equal(result.filter(x=>x.status===201).length,1);assert.equal(result.filter(x=>x.status===200).length,19);
 assert.equal(db.prepare('select count(*) n from orders where test=0').get().n,1);
 const details=(await result.find(x=>x.status===201).json()).order;assert.equal(details.extra,'Unit 12');assert.equal(details.comment,'No onion');assert.equal(details.cashTender,5000);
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
 env.ORDER_ALERTS={async announce(id,total,ticket){assert.match(ticket,/готівка при отриманні/);assert.match(ticket,/Кухня: No onion/);assert.match(ticket,/Кур’єру: Unit 12/);assert.match(ticket,/Решта: 30,50 €/);assert.match(ticket,/maps.google.com/);assert.match(ticket,/2 — 16 €/);sent.push([id,total]);return {ok:true}}};
 const menu=await (await call('/api/menu')).json();
 assert.equal(menu.preorders,true);
 t.mock.method(globalThis,'fetch',async()=>Response.json({LocationResult:[{Housenumber:'1',Thoroughfarename:'Grote Markt',FormattedAddress:'Grote Markt 1, 2000 Antwerpen',Location:{Lat_WGS84:51.2211,Lon_WGS84:4.3997}}]}));
 const headers={'Idempotency-Key':crypto.randomUUID()},payload={name:'Fixture',phone:'00000000',address:'Grote Markt 1, 2000 Antwerpen',point:[51.2211,4.3997],demo:true,method:'cash',extra:'Unit 12',comment:'No onion',cashTender:'50',version:menu.version,items:[{id:'mini',qty:2}],total:1950,confirmed:true};
 const invalid=await call('/api/preorders','',{...payload,cashTender:'10'},{'Idempotency-Key':crypto.randomUUID()});assert.equal(invalid.status,422);
 const queue=[];
 const send=()=>site.fetch(new Request(origin+'/api/preorders',{method:'POST',headers:{...headers,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(payload)}),env,{waitUntil:p=>queue.push(p)});
 for(const r of await Promise.all([send(),send()]))assert.equal(r.status,200,await r.text());
 await Promise.all(queue);
 assert.deepEqual(sent,[['P-1',1950]]);
 const unified=await (await call('/api/admin/state',cookie)).json();assert.equal(unified.orders.length,1);assert.equal(unified.orders[0].name,'Fixture');assert.equal(unified.orders[0].lines[0].id,'mini');assert.equal(unified.orders[0].notification,'sent');assert.equal(unified.orders[0].method,'cash');assert.equal(unified.orders[0].extra,'Unit 12');assert.equal(unified.orders[0].comment,'No onion');assert.equal(unified.orders[0].cashTender,5000);assert.equal(unified.orders[0].payments.length,0);
 const list=async()=> (await (await call('/api/admin/preorders',cookie)).json()).list;
 assert.equal((await list())[0].contact.method,'cash');
 assert.equal((await list())[0].alert,'sent');
 const resend=()=>call('/api/admin/preorders',cookie,{notifyId:1,previous:'missing'});
 await resend();assert.equal(sent.length,1);
 db.exec('DELETE FROM preorder_alerts');
 assert.equal((await resend()).status,200);assert.equal(sent.length,2);
 assert.equal((await list())[0].alert,'sent');
});

import {report,csv} from './admin/reports.mjs';
test('Legacy intake: import once, preserve ids, paginate, dispatch, account for confirmed money only',async t=>{
 const {call,db,owner}=setup(t),cookie=await owner();
 await call('/api/menu');
 const add=db.prepare('INSERT INTO preorders(token,created,lines,total,delivery) VALUES(?,?,?,?,?)');
 const when=Date.now()-10000;
 for(let i=0;i<53;i++)add.run('history'+i,when,JSON.stringify([{name:'Класична',qty:2,price:1200}]),2400,0);
 const state=async(cursor='')=>{
   const res=await call('/api/admin/state'+(cursor?'?before='+cursor:''),cookie);
   assert.equal(res.status,200);return res.json()
 };
 const all=async()=>{const a=await state();return [...a.orders,...(await state(a.nextCursor)).orders]};
 const rows=await all();
 assert.equal(new Set(rows.map(o=>o.id)).size,53);
 assert.equal(rows[0].createdAt,when);
 assert.equal(rows[0].method,'unknown');
 assert.equal(rows[0].phone,undefined);
 assert.equal(db.prepare("SELECT count(*) n FROM preorder_alerts").get().n,0);
 const change=async(id,version,input,status=200)=>{
   const res=await call('/api/admin/orders/'+id,cookie,{...input,version});
   const result=await res.json();assert.equal(res.status,status,JSON.stringify(result));return result.order
 };
 await change('P-1',1,{action:'pay',method:'cash'},409);
 await change('P-1',1,{action:'status',status:'cancelled',reason:'duplicate'});
 await change('P-1',1,{action:'status',status:'accepted'},409);
 let v=1;
 const step=async input=>change('P-2',v++,input);
 for(const status of ['accepted','preparing','ready'])await step({action:'status',status});
 await step({action:'assign',courier:'owner@shaurmania.invalid'});
 await step({action:'status',status:'out'});
 await step({action:'pay',method:'cash'});
 await change('P-2',v,{action:'pay',method:'cash'},409);
 await step({action:'status',status:'delivered'});
 await step({action:'refund',amount:400,reason:'partial refund'});
 const result=report(await all(),'2020-01-01','2099-12-31');
 const {created,delivered,count,cancelled,paid,net,cash,ordered}=result.r;
 assert.deepEqual([created,delivered,count,cancelled,paid,net,cash,ordered],[53,1,1,1,2400,2000,2400,53*2400]);
 assert.match(csv(result,'a','b'),/Чистий виторг/);
 assert.equal(db.prepare("SELECT count(*) n FROM events WHERE action='received'").get().n,53);
 assert.equal((await (await call('/api/menu')).json()).salesEnabled,false);
});

import {orderNotes,decodeNotes,encodeNotes} from './server/core.mjs';
test('Optional notes and cash tender preserve legacy contacts and reject invalid cash amounts',()=>{
 assert.deepEqual(orderNotes({},2750,'cash'),{});
 assert.deepEqual(orderNotes({comment:'No onion',cashTender:'50'},2750,'card'),{comment:'No onion'});
 assert.deepEqual(orderNotes({cashTender:'27,50'},2750,'cash'),{cashTender:2750});
 for(const cashTender of ['27.49','-50','NaN','50.001','1e2'])assert.throws(()=>orderNotes({cashTender},2750,'cash'));
 assert.deepEqual(decodeNotes('Unit 12'),{extra:'Unit 12',comment:'',cashTender:null});
 assert.deepEqual(decodeNotes(encodeNotes('Unit 12',{comment:'No onion',cashTender:5000})),{extra:'Unit 12',comment:'No onion',cashTender:5000});
});
