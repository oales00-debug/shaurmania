import test from 'node:test';
import assert from 'node:assert/strict';
import {local} from './server/local.mjs';
import site from './deploy/staging-worker.mjs';
const origin='https://shaurmania-staging.oales00-debug.workers.dev';
const init=(t)=>{
 const app=local(); t.after(()=>app.close());
 app.db.exec((requireMigration()));
 const env={DB:app.env.DB,MEDIA:app.env.MEDIA,OWNER_EMAIL:app.env.OWNER_EMAIL};
 const call=(path='/',cookie='',data,source=origin,headers={})=>site.fetch(new Request(origin+path,{
  method:data?'POST':'GET',headers:{Origin:source,Cookie:cookie,...headers},body:data
 }),env,{waitUntil(){}});
 return {...app,env,call};
};
import {readFileSync} from 'node:fs';
const requireMigration=()=>readFileSync(new URL('./migrations/0002_devices.sql',import.meta.url),'utf8');
const claim=async app=>{
 const res=await app.call('/admin/');
 assert.equal(res.status,401);
 const header=res.headers.get('set-cookie');
 assert.match(header,/HttpOnly; Secure; SameSite=Lax/);
 const id=(await res.text()).match(/<code>([0-9A-F ]{29})<\/code>/)[1].replaceAll(' ','');
 const cookie=header.split(';')[0];
 return {id,cookie};
};
test('Private dashboard initializes a blank staging D1, never takes over a populated database',async t=>{
 const app=init(t);
 for(const r of app.db.prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%'").all())app.db.exec('DROP TABLE '+r.name);
 app.db.exec('create table occupied(id text)');
 assert.equal((await app.call()).status,503);
 app.db.exec('drop table occupied');
 await claim(app);
 assert.equal(app.db.prepare('select count(*) n from staff').get().n,1);
 assert.equal(app.db.prepare('select count(*) n from test_devices').get().n,0);
});
test('Only an approved device can see documents or data. No header or public code can grant access',async t=>{
 const app=init(t),a=await claim(app);
 for(const p of ['/','/admin/','/admin/index.html','/api/admin/state','/order/','/api/menu','/admin/devices/','/order/shop.mjs','/media/a.webp']){
  const res=await app.call(p,a.cookie,undefined,origin,{'Cf-Access-Authenticated-User-Email':'owner@test.local'});
  assert.equal(res.status,401,p);
 }
 app.db.prepare('INSERT INTO test_devices(id) VALUES(?)').run(a.id);
 assert.equal((await app.call('/admin/','__Host-shaur-device='+a.id)).status,401);
 for(const p of ['/','/admin/','/api/admin/state','/order/','/privacy/','/api/menu','/admin/devices/','/order/shop.mjs']){
  const res=await app.call(p,a.cookie);assert.equal(res.status,200,p);
  assert.match(res.headers.get('X-Robots-Tag'),/noindex/);
 }
 assert.equal((await app.call('/worker.mjs',a.cookie)).status,404);
 assert.equal((await app.call('/api/admin/state',a.cookie)).headers.get('cache-control'),'private, no-store');
 assert.equal((await site.fetch(new Request('https://other.workers.dev/admin/',{headers:{cookie:a.cookie}}),app.env)).status,403);
 assert.equal((await site.fetch(new Request(origin+'/admin/',{headers:{cookie:a.cookie}}),{...app.env,MODE:'live'})).status,403);
});
test('Owner approval, CSRF, guest limits, expiration and revocation',async t=>{
 const app=init(t),a=await claim(app),b=await claim(app),c=await claim(app);
 app.db.prepare('INSERT INTO test_devices(id) VALUES(?)').run(a.id);
 app.db.prepare("INSERT INTO staff(email,role) VALUES('kitchen@test.local','kitchen')").run();
 const pair=(x,principal='guest')=>new URLSearchParams({action:'allow',id:x.id,principal,confirm:'yes'});
 const path='/admin/devices/';
 assert.equal((await app.call(path,a.cookie,pair(b),'https://other.example')).status,403);
 assert.equal((await app.call(path,a.cookie,pair(b))).status,303);
 assert.equal((await app.call('/',b.cookie)).status,200);
 assert.equal((await app.call('/admin/',b.cookie)).status,403);
 assert.equal((await app.call(path,b.cookie,pair(c,'owner@test.local'))).status,403);
 assert.equal((await app.call('/api/admin/state',b.cookie)).status,403);
 assert.equal((await app.call(path,a.cookie,pair(c,'kitchen@test.local'))).status,303);
 assert.equal((await (await app.call('/api/admin/state',c.cookie)).json()).user.role,'kitchen');
 assert.equal((await app.call(path,c.cookie,pair(b,'owner@test.local'))).status,403);
 assert.equal((await app.call(path,a.cookie,new URLSearchParams({action:'revoke',id:b.id}))).status,303);
 assert.equal((await app.call('/',b.cookie)).status,401);
 app.db.prepare('UPDATE test_devices SET expires=0 WHERE id=?').run(c.id);
 assert.equal((await app.call('/',c.cookie)).status,401);
 await site.scheduled({},app.env);
 assert.equal(app.db.prepare('select count(*) n from test_devices').get().n,1);
 assert.equal((await app.call(path,a.cookie,new URLSearchParams({action:'signout'}))).status,303);
 assert.equal((await app.call('/',a.cookie)).status,401);
});
test('Standalone dashboard uses a real D1 throttle and idempotent test checkout',async t=>{
 const app=init(t),a=await claim(app);
 app.db.prepare('INSERT INTO test_devices(id) VALUES(?)').run(a.id);
 app.db.prepare('update schedule set hours=?').run(JSON.stringify(Array(7).fill(['00:00','24:00'])));
 const menu=await app.call('/api/menu',a.cookie);
 const cookie=a.cookie+'; '+menu.headers.get('set-cookie').split(';')[0];
 const info=await menu.json(),items=[{id:'mini',qty:1},{id:'cola',qty:2}];
 const payload={lang:'nl',method:'card',accepted:true,version:info.version,termsVersion:info.settings.termsVersion,total:1750,items,
 name:'Test Owner',phone:'00000000',point:[51.2211,4.3997],address:'Grote Markt 1, 2000 Antwerpen'};
 const headers={'Content-Type':'application/json','Idempotency-Key':'a'.repeat(43)};
 const order=()=>app.call('/api/orders',cookie,JSON.stringify(payload),origin,headers);
 const one=await order(),two=await order();
 assert.equal(one.status,201);assert.equal(two.status,200);
 assert.equal((await one.json()).order.id,(await two.json()).order.id);
 assert.equal(app.db.prepare('select count(*) n from orders where test=1').get().n,1);
 const quote=()=>app.call('/api/quote',cookie,JSON.stringify({items}),origin,headers);
 for(let i=0;i<30;i++)assert.equal((await quote()).status,200);
 assert.equal((await quote()).status,429);
});
test('Static import rejects redirects, verifies content and keeps form POST origin',async t=>{
 const app=init(t),a=await claim(app);
 app.db.prepare('INSERT INTO test_devices(id) VALUES(?)').run(a.id);
 const form=await app.call('/admin/devices/',a.cookie);
 assert.equal(form.headers.get('Referrer-Policy'),'same-origin');
 let calls=0;
 const mock=t.mock.method(globalThis,'fetch',async(u,opt)=>{
  assert.equal(opt.redirect,'manual');
  assert.match(u,/^https:\/\/raw\.githubusercontent\.com\/oales00-debug\/shaurmania\/[a-f0-9]{40}\/order\/assets\/wrap.svg$/);
  calls++;
  if(calls===1)return Response.redirect('https://example.invalid');
  if(calls===2)return new Response('unverified');
  return new Response(readFileSync(new URL('./order/assets/wrap.svg',import.meta.url)));
 });
 const fetchIcon=()=>app.call('/order/assets/wrap.svg',a.cookie);
 assert.equal((await fetchIcon()).status,502);
 assert.equal((await fetchIcon()).status,502);
 assert.equal((await fetchIcon()).status,200);
 assert.equal((await fetchIcon()).status,200);
 assert.equal(mock.mock.callCount(),3);
});

test('Private test status, checkout cookie and translated privacy notes agree with the deployed profile',async t=>{
 const app=init(t),a=await claim(app);
 app.db.prepare('INSERT INTO test_devices(id) VALUES(?)').run(a.id);
 const res=await app.call('/api/menu',a.cookie);
 assert.match(res.headers.get('set-cookie'),/Max-Age=86400/);
 const menu=await res.json(),admin=await (await app.call('/api/admin/state',a.cookie)).json();
 const {testPrivacy}=await import('./copy.mjs');
 const original=Object.getOwnPropertyDescriptor(globalThis,'location');
 Object.defineProperty(globalThis,'location',{configurable:true,value:new URL(origin+'/privacy/')});
 t.after(()=>{if(original)Object.defineProperty(globalThis,'location',original);else delete globalThis.location});
 const {notice,alertPrivacy}=await import('./common.mjs');
 for(const data of [menu,admin]){
   assert.equal(data.test,true);
   assert.equal(data.devices,true);
   assert.equal(data.telegram,false);
   for(const locale of ['nl','uk','en','fr']){
     const html=notice(data.settings,locale,data),labels=testPrivacy[locale];
     assert.ok(html.includes(labels.off)&&!html.includes(labels.on));
     for(const label of ['7','24','30','Cloudflare D1','OpenStreetMap','Digitaal Vlaanderen'])assert.ok(html.includes(label));
     assert.doesNotMatch(html,/\{\{|@shaurmania\.invalid/);
     const enabled=notice(data.settings,locale,{...data,devices:false,telegram:true});
     assert.ok(enabled.includes(labels.on)&&!enabled.includes(labels.off));
     const live={...data,test:false,devices:false,telegram:true};
     const full=alertPrivacy(locale,{...live,preorders:true});
     for(const term of {uk:['телефон','адресу','спосіб оплати'],en:['phone number','address','payment method'],nl:['telefoonnummer','adres','betaalkeuze'],fr:['téléphone','adresse','mode de paiement']}[locale])assert.ok(full.includes(term));
     assert.ok(notice(data.settings,locale,live).includes(full));
     assert.equal(alertPrivacy(locale,{...live,preorders:true,telegram:false}),labels.off);
     assert.doesNotMatch(full,/checkbox|<input/);
   }
 }
});
