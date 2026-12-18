import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {local} from './server/local.mjs';
import {maintenance,notify} from './server/notifications.mjs';
import {center,serves,distance} from './order/data.mjs';
import {isOpen,defaults,totals,quote,initialMenu} from './shared.mjs';
import worker from './worker.mjs';

const origin='http://localhost';
const address='Grote Markt 1, 2000 Antwerpen';
const openTime=Date.parse('2026-12-19T15:00:00Z'); // Saturday, Brussels 16:00
const order={
  name:'Test Customer',phone:'+32 000 00 00 00',address,point:center,extra:'Unit 1',
  lang:'uk',accepted:true,method:'card',version:1,total:1750,termsVersion:'1',
  items:[{id:'mini',qty:1},{id:'water',qty:1},{id:'tea',qty:1}]
};
async function setup(t,overrides={}) {
  let now=openTime, user='owner@test.local', cookie='';
  const errors=[];
  const app=local({now:()=>now,identity:()=>({email:user}),onError:e=>errors.push(e),...overrides});
  t.after(async()=>{await app.settled();app.close();});
  async function request(path,data,{key,headers={},method}={}) {
    const raw=data instanceof Uint8Array;
    const res=await app.fetch(new Request(origin+path,{
      method:method||(data===undefined?'GET':'POST'),
      headers:{Cookie:cookie,Origin:origin,'Content-Type':raw?'image/webp':'application/json',
        ...(key?{'Idempotency-Key':key}:{}),...headers},
      body:raw?data:JSON.stringify(data)
    }));
    if(res.headers.has('Set-Cookie'))cookie=res.headers.get('Set-Cookie').split(';')[0];
    const json=res.headers.get('Content-Type')?.includes('application/json')?await res.json():null;
    return {code:res.status,...json,res};
  }
  async function expect(path,data,opts={},code=200) {
    const result=await request(path,data,opts);
    assert.equal(result.code,code,JSON.stringify({error:result.error,details:errors.map(e=>e.stack)}));
    return result;
  }
  const state=()=>expect('/api/admin/state');
  const menu=await expect('/api/menu');
  const create=(data=order,key=crypto.randomUUID(),code=201)=>expect('/api/orders',data,{key},code);
  const mutate=(o,action,detail={},code=200)=>expect('/api/admin/orders/'+o.id,{version:o.version,action,...detail},{},code);
  const configure=(changes,code=200)=>expect('/api/admin/config',{version:menu.version,...changes},{},code);
  return {...app,errors,request,expect,menu,state,create,mutate,configure,
    setTime:v=>now=v,as:v=>user=v,cookie:()=>cookie};
}

test('Brussels opening boundaries, DST, holidays, closures and pause',()=>{
  for(const [stamp,expected] of [
    ['2026-12-14T15:00Z',false],['2026-12-15T12:59Z',false],['2026-12-15T13:00Z',true],
    ['2026-12-19T20:29Z',true],['2026-12-19T20:30Z',false],['2026-12-20T14:59Z',false],
    ['2026-12-20T15:00Z',true],['2026-12-20T19:59Z',true],['2026-12-20T20:00Z',false],
    ['2026-07-07T11:59Z',false],['2026-07-07T12:00Z',true]
  ])assert.equal(isOpen(defaults,Date.parse(stamp)),expected,stamp);
  const special={...defaults,exceptions:{'2026-12-19':['14:00','16:01']}};
  assert.ok(isOpen(special,openTime));
  assert.ok(!isOpen({...special,closed:true},openTime));
  assert.ok(!isOpen({...special,pauseUntil:openTime+1},openTime));
  assert.ok(isOpen({...special,pauseUntil:openTime},openTime));
  assert.ok(!isOpen({...special,exceptions:{'2026-12-19':null}},openTime));
});

test('Cent thresholds in both directions and menu item availability',()=>{
  for(const [subtotal,expected] of [[300,null],[1399,null],[1400,1750],[1999,2349],[2000,2000],[2500,2500],[1999,2349]]) {
    const bill=totals(subtotal);
    assert.equal(bill.eligible?bill.total:null,expected);
    assert.equal(quote([{id:'water',qty:1}],{
      ...initialMenu,products:[{...initialMenu.products.find(p=>p.id==='water'),price:subtotal}]
    }).total,bill.total);
  }
  const menu=structuredClone(initialMenu);
  menu.products.find(p=>p.id==='mini').available=false;
  assert.throws(()=>quote(order.items,menu));
});

test('Delivery zone and independent address verification',async t=>{
  assert.ok(serves(center));
  assert.ok(serves([51.266,4.3997]));
  assert.ok(!serves([51.267,4.3997]));
  const deurne=[51.23,4.485];
  assert.ok(distance(center,deurne)>5000&&serves(deurne));
  assert.ok(!serves([51.197,4.49]));
  const app=await setup(t);
  const bill=await app.expect('/api/quote',{items:order.items,address,point:center});
  assert.equal(bill.total,1750);
  for(const delta of [{address:'Grote Markt 2, 2000 Antwerpen'},{point:[51.22,4.4]},{point:[51.267,4.3997]}])
    assert.equal((await app.create({...order,...delta},undefined,422)).error,'ADDRESS');
  app.hooks.geo=async()=>{throw Error('offline');};
  assert.equal((await app.create(order,undefined,503)).error,'GEO_UNAVAILABLE');
  assert.equal((await app.state()).orders.length,0);
});

test('20 concurrent checkouts commit once, replay after closure, no PII in Telegram',async t=>{
  const sent=[];
  const app=await setup(t,{send:async text=>{sent.push(text);return {ok:true};}});
  const key=crypto.randomUUID();
  const responses=await Promise.all(Array.from({length:20},()=>app.request('/api/orders',order,{key})));
  assert.equal(responses.filter(r=>r.code===201).length,1,app.errors[0]?.stack);
  assert.equal(responses.filter(r=>r.code===200).length,19);
  assert.equal(new Set(responses.map(r=>r.order.id)).size,1);
  const saved=responses[0].order;
  assert.equal(saved.total,1750);
  assert.equal(saved.snapshot.fee,350);
  assert.equal(saved.paidAt,null);
  assert.equal(saved.status,'new');
  assert.equal(saved.notification,undefined);
  assert.equal(saved.fingerprint,undefined);
  for(const [table,count] of [['orders',1],['contacts',1],['notifications',1],['order_lines',3],['events',1]])
    assert.equal(app.db.prepare('SELECT count(*) n FROM '+table).get().n,count);
  await app.settled();
  assert.equal(sent.length,1);
  assert.ok(sent[0].includes(saved.id)&&sent[0].includes('17.50'));
  for(const v of [order.phone,order.name,address,order.extra,key])assert.ok(!sent[0].includes(v));
  app.setTime(Date.parse('2026-12-19T20:30Z'));
  const replay=await app.create({...order,items:order.items.toReversed()},key,200);
  assert.equal(replay.order.id,saved.id);
  assert.equal((await app.create({...order,method:'qr'},key,409)).error,'CONFLICT');
  assert.equal((await app.create(order,undefined,409)).error,'CLOSED');
  assert.equal((await app.expect('/api/status',undefined,{key})).order.id,saved.id);
  await app.expect('/api/status',undefined,{key,headers:{Cookie:''}},401);
  await app.expect('/api/status',undefined,{key,headers:{Cookie:'sm_test='+'f'.repeat(64)}},404);
  app.setTime(openTime);
  assert.notEqual((await app.create()).order.id,saved.id);
});

test('Owner data requests require verification and contain no internal metadata',async t=>{
  const app=await setup(t);
  const o=(await app.create()).order;
  await app.mutate(o,'export',{},409);
  app.as('kitchen@test.local');
  await app.mutate(o,'export',{identityChecked:true},403);
  app.as('owner@test.local');
  const {customer}=await app.mutate(o,'export',{identityChecked:true});
  assert.equal(customer.address,address);
  for(const name of ['events','courier','prints','notification','sessionHash','keyHash']) assert.ok(!(name in customer));
  assert.equal((await app.state()).orders[0].events.at(-1).action,'export');
});

test('Confirmation retains the accepted basket, language and ETA after service updates',async t=>{
  const app=await setup(t),key=crypto.randomUUID();
  const first=(await app.create(order,key)).order;
  assert.equal(first.snapshot.confirmation,undefined);
  const accepted=(await app.mutate(first,'status',{status:'accepted',eta:'25–35'})).order;
  const doc=accepted.snapshot.confirmation;
  assert.equal(doc.lang,'uk');assert.equal(doc.total,1750);assert.equal(doc.lines.length,3);
  assert.equal(doc.terms,first.terms);assert.equal(doc.eta,'25–35');
  assert.ok(!JSON.stringify(doc).includes(order.phone));
  await app.mutate(accepted,'status',{status:'preparing',eta:'15'});
  const latest=(await app.expect('/api/status',undefined,{key})).order;
  assert.deepEqual(latest.snapshot.confirmation,doc);
  assert.equal(latest.eta,'15');
});

test('Never commit partial records or notify when the database rolls back',async t=>{
  let sent=0;
  const app=await setup(t,{send:async()=>{sent++;return {ok:true};}});
  app.db.exec("CREATE TRIGGER broken BEFORE INSERT ON notifications BEGIN SELECT RAISE(ABORT,'offline'); END");
  assert.equal((await app.create(order,undefined,503)).error,'UNAVAILABLE');
  await app.settled();
  for(const table of ['orders','order_lines','contacts','events','notifications'])
    assert.equal(app.db.prepare('SELECT count(*) n FROM '+table).get().n,0);
  assert.equal(sent,0);
});

test('Server rejects unconfirmed, stale or invalid orders before writing',async t=>{
  const app=await setup(t);
  for(const delta of [{accepted:false},{accepted:'true'},{method:''},{method:'bitcoin'},{phone:'fake'},{name:''},{items:[]},{items:[{id:'mini',qty:0}]}])
    await app.create({...order,...delta},undefined,400);
  for(const delta of [{total:1400},{version:2},{termsVersion:'v2'},{items:[{id:'unknown',qty:1}]}])
    assert.equal((await app.create({...order,...delta},undefined,409)).error,'CHANGED');
  assert.equal((await app.create({...order,items:[{id:'water',qty:1}],total:300},undefined,422)).error,'MINIMUM');
  await app.expect('/api/orders',order,{key:crypto.randomUUID(),headers:{Origin:'https://example.org'}},403);
  await app.expect('/api/orders',order,{key:crypto.randomUUID(),headers:{Cookie:''}},401);
  app.env.LIMIT.limit=async()=>({success:false});
  assert.equal((await app.create(order,undefined,429)).error,'RATE_LIMIT');
  assert.equal((await app.state()).orders.length,0);
});

test('Ambiguous Telegram replies need review, known rejections can retry', async t=>{
  let calls=0;
  const app=await setup(t,{send:async()=>{calls++;throw Error('timeout');}});
  const {order:saved}=await app.create();
  await app.settled();
  let current=(await app.state()).orders[0];
  assert.equal(current.notification,'review');
  const ctx={env:app.env,db:app.env.DB,now:app.hooks.now,hooks:app.hooks};
  await maintenance(ctx);
  assert.equal(calls,1);
  app.hooks.send=async()=>({ok:++calls>=3});
  await app.mutate(current,'retry',{reason:'Checked chat'});
  await app.settled();
  assert.equal((await app.state()).orders[0].notification,'pending');
  app.setTime(openTime+180000);
  await Promise.all([notify(ctx,saved.id),notify(ctx,saved.id)]);
  assert.equal(calls,3);
  assert.equal((await app.state()).orders[0].notification,'sent');
});

test('Kitchen, courier and owner roles, separate print copies, payment race and refund',async t=>{
  const app=await setup(t);
  const key=crypto.randomUUID();
  let o=(await app.create(order,key)).order;
  app.as('other@test.local');
  await app.expect('/api/admin/state',undefined,{},403);
  app.as('courier@test.local');
  assert.equal((await app.state()).orders.length,0);
  await app.mutate(o,'status',{status:'accepted'},403);
  app.as('kitchen@test.local');
  assert.equal((await app.state()).orders[0].address,undefined);
  await app.mutate(o,'status',{status:'ready'},409);
  await app.mutate(o,'status',{status:'rejected'},400);
  const advance=async status=>{o=(await app.mutate(o,'status',{status})).order;};
  await advance('accepted');
  let ticket=await app.mutate(o,'print',{template:'kitchen'});
  assert.equal(ticket.copy,false);
  assert.equal(ticket.order.phone,undefined);
  ticket=await app.mutate(ticket.order,'print',{template:'kitchen'});
  assert.equal(ticket.copy,true);
  o=ticket.order;
  await advance('preparing');
  await advance('ready');
  o=(await app.mutate(o,'assign',{courier:'courier@test.local'})).order;
  await app.mutate(o,'print',{template:'courier'},403);
  await app.mutate(o,'pay',{method:'card'},403);
  app.as('courier@test.local');
  assert.equal((await app.state()).orders[0].address,address);
  ticket=await app.mutate(o,'print',{template:'courier'});
  assert.equal(ticket.order.phone,order.phone);
  o=ticket.order;
  await advance('out');
  await app.mutate(o,'status',{status:'delivered'},409);
  const race=await Promise.all([1,2].map(()=>app.request('/api/admin/orders/'+o.id,{version:o.version,action:'pay',method:'qr'})));
  assert.deepEqual(race.map(r=>r.code).sort(),[200,409]);
  o=race.find(r=>r.code===200).order;
  assert.equal(o.paidMethod,'qr');
  assert.equal(o.payments.length,1);
  await app.mutate(o,'pay',{method:'card'},409);
  await advance('delivered');
  assert.equal(o.address,undefined);
  assert.equal((await app.state()).orders.length,0);
  app.as('owner@test.local');
  await app.mutate(o,'print',{template:'courier'},403);
  await app.mutate(o,'refund',{amount:500},400);
  o=(await app.mutate(o,'correct',{method:'card',reason:'Confirmed via terminal'})).order;
  assert.equal(o.paidMethod,'card');
  assert.equal(o.payments.length,1);
  app.setTime(openTime+86400000);
  o=(await app.mutate(o,'refund',{amount:500,reason:'Partial return'})).order;
  assert.equal(o.refunded,500);
  assert.equal(o.payments[1].at-openTime,86400000);
  await app.mutate(o,'refund',{amount:1300,reason:'Excess'},409);
  o=(await app.mutate(o,'redact',{reason:'Test request'})).order;
  assert.equal(o.address,undefined);
  const status=await app.expect('/api/status',undefined,{key});
  assert.equal(status.order.name,undefined);
  assert.equal(status.order.total,1750);
});

test('Settings versioning and immutable prices, terms, snapshots, user editing',async t=>{
  const app=await setup(t);
  const first=(await app.create()).order;
  const {menu,settings}=app.menu;
  const original=first.terms;
  settings.fee=425;
  settings.terms.uk='Тест зміненої версії';
  menu.products.find(p=>p.id==='water').price=425;
  app.as('kitchen@test.local');
  await app.configure({menu},403);
  await app.configure({settings},403);
  app.as('owner@test.local');
  const changed=await app.configure({settings,menu});
  assert.equal(changed.version,2);
  assert.notEqual(changed.termsVersion,'1');
  await app.configure({settings},409);
  assert.equal((await app.create(order,undefined,409)).error,'CHANGED');
  const next=(await app.create({...order,total:1950,version:2,termsVersion:changed.termsVersion})).order;
  assert.equal(next.subtotal,1525);
  assert.equal(next.delivery,425);
  assert.ok(next.terms.includes(settings.terms.uk));
  const previous=(await app.state()).orders.find(o=>o.id===first.id);
  assert.equal(previous.terms,original);
  assert.equal(previous.snapshot.fee,350);
  assert.equal(previous.total,1750);
  await app.configure({version:2,users:[{email:'owner@test.local',role:'kitchen'}]},403);
  await app.configure({version:2,users:[{email:'owner@test.local',role:'owner'},{email:'second@test.local',role:'courier'}]});
  app.as('second@test.local');
  assert.equal((await app.state()).orders.length,0);
  await app.configure({version:3,settings},403);
});

test('Reject stale quote when administrator changes tariffs during checkout',async t=>{
  const app=await setup(t);
  app.hooks.geo=async()=>{
    await app.configure({settings:{...app.menu.settings,fee:375}});
    return [{address,point:center}];
  };
  await app.create(order,undefined,409);
  assert.equal((await app.state()).orders.length,0);
});

test('Only re-encoded WebP is published, rollback keeps old versions available',async t=>{
  const app=await setup(t);
  const img=Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA','base64');
  app.as('kitchen@test.local');
  await app.expect('/api/admin/photo',img,{},403);
  app.as('owner@test.local');
  await app.expect('/api/admin/photo',Buffer.from('<svg></svg>'),{},400);
  const malformed=Buffer.from(img);
  malformed.write('EXIF',12);
  await app.expect('/api/admin/photo',malformed,{},400);
  const {url}=await app.expect('/api/admin/photo',img,{},201);
  const result=await app.expect(url);
  assert.deepEqual(Buffer.from(await result.res.arrayBuffer()),img);
  assert.equal(result.res.headers.get('Content-Type'),'image/webp');
  const {menu}=app.menu;
  menu.products[0].photo=url;
  await app.configure({menu});
  menu.products[0].photo='';
  await app.configure({menu,version:2});
  assert.equal((await app.state()).photos[0],url);
});

test('Delayed KV propagation uses prior published file without caching the fallback',async t=>{
  const app=await setup(t);
  const img=Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA','base64');
  const {menu}=app.menu;
  const old=await app.expect('/api/admin/photo',img,{},201);
  menu.products[0].photo=old.url;
  await app.configure({menu});
  const next=await app.expect('/api/admin/photo',img,{},201);
  menu.products[0].photo=next.url;
  await app.configure({menu,version:2});
  const get=app.env.MEDIA.get;
  app.env.MEDIA.get=async url=>url===next.url?null:get(url);
  const fallback=await app.expect(next.url);
  assert.ok(fallback.res.headers.get('Cache-Control').includes('no-store'));
  assert.deepEqual(Buffer.from(await fallback.res.arrayBuffer()),img);
  app.env.MEDIA.get=get;
  assert.ok((await app.expect(next.url)).res.headers.get('Cache-Control').includes('immutable'));
});

test('Production entrypoint fails closed on unknown origin, invalid Access assertion or missing role',async t=>{
  const app=await setup(t);
  const trusted='https://staging.example.org',issuer='https://example.cloudflareaccess.com';
  const env={...app.env,APP_ORIGIN:trusted,ACCESS_ISSUER:issuer,ACCESS_AUD:'test-audience'};
  const signKey=await webcrypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,
    publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const jwk=await webcrypto.subtle.exportKey('jwk',signKey.publicKey);
  const b64=obj=>Buffer.from(JSON.stringify(obj)).toString('base64url');
  async function token(overrides={}) {
    const claims={email:'owner@test.local',iss:issuer,aud:['test-audience'],exp:Math.floor(Date.now()/1000)+3600,...overrides};
    const payload=b64({alg:'RS256',kid:'one'})+'.'+b64(claims);
    const signature=await webcrypto.subtle.sign('RSASSA-PKCS1-v1_5',signKey.privateKey,Buffer.from(payload));
    return payload+'.'+Buffer.from(signature).toString('base64url');
  }
  t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url,issuer+'/cdn-cgi/access/certs');
    return Response.json({keys:[{...jwk,kid:'one'}]});
  });
  const call=(jwt='',host=trusted,path='/api/admin/state')=>worker.fetch(new Request(host+path,{
    headers:{'Cf-Access-Jwt-Assertion':jwt}
  }),env,{});
  assert.equal((await call()).status,403);
  assert.equal((await call('',trusted,'/api/menu')).status,200);
  env.REQUIRE_ACCESS='true';
  assert.equal((await call('',trusted,'/api/menu')).status,403);
  assert.equal((await call(await token(),trusted,'/api/menu')).status,200);
  env.REQUIRE_ACCESS='false';
  assert.equal((await call('',trusted,'/admin/')).status,403);
  assert.equal((await call(await token(),'https://preview.example.org')).status,403);
  for(const claims of [{email:'other@test.local'},{aud:'wrong'},{iss:'wrong'},{exp:1}]) {
    assert.equal((await call(await token(claims))).status,403);
  }
  assert.equal((await call(await token()+'x')).status,403);
  const accepted=await call(await token());
  assert.equal(accepted.status,200);
  assert.ok(accepted.headers.get('Cache-Control').includes('no-store'));
  const cookie=(await call('',trusted,'/api/menu')).headers.get('set-cookie');
  assert.ok(cookie.includes('Secure')&&cookie.includes('HttpOnly')&&cookie.includes('SameSite=Strict'));
});
