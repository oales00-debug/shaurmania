// Disposable, local Workers D1 emulator. No remote bindings or production credentials.
import {getPlatformProxy} from 'wrangler';
import {readFile} from 'node:fs/promises';
import {strict as assert} from 'node:assert';
import {handle} from '../worker.mjs';
import {center} from '../order/data.mjs';
const sandbox = await getPlatformProxy({configPath:'tests/wrangler.json',persist:false});
try {
  const {DB,MEDIA}=sandbox.env;
  const sql=(await readFile('migrations/0001_staging.sql','utf8')).replace(/^--.*$/gm,'');
  for(const statement of sql.split(';').map(x=>x.trim()).filter(Boolean)) await DB.prepare(statement).run();
  const origin='http://localhost',address='Grote Markt 1, 2000 Antwerpen';
  const env={MODE:'staging',DB,MEDIA,APP_ORIGIN:origin,OWNER_EMAIL:'owner@test.local',
    SESSION_SECRET:crypto.randomUUID()+crypto.randomUUID(),LIMIT:{limit:async()=>({success:true})}};
  const hooks={local:true,now:()=>Date.parse('2026-12-19T15:00:00Z'),
    identity:()=>({email:env.OWNER_EMAIL}),onError:console.error,geo:async()=>[{address,point:center}]};
  const get=(path,init)=>handle(new Request(origin+path,init),env,{waitUntil:()=>{}},hooks);
  const menu=await get('/api/menu');
  assert.equal(menu.status,200);
  const cookie=menu.headers.get('set-cookie').split(';')[0];
  const headers={'Idempotency-Key':crypto.randomUUID(),'Content-Type':'application/json',Cookie:cookie,Origin:origin};
  const payload={name:'Test Shop',phone:'+32 000 00 00 00',address,point:center,
    lang:'nl',accepted:true,method:'card',version:1,total:1750,termsVersion:'1',
    items:[{id:'mini',qty:1},{id:'water',qty:2}]};
  const send=data=>get('/api/orders',{method:'POST',headers,body:JSON.stringify(data)});
  const responses=await Promise.all(Array.from({length:20},()=>send(payload)));
  assert.equal(responses.filter(r=>r.status===201).length,1);
  assert.equal(responses.filter(r=>r.status===200).length,19);
  const accepted=(await responses[0].json()).order;
  assert.equal((await send({...payload,method:'qr'})).status,409);
  for(const [table,count] of [['orders',1],['contacts',1],['notifications',1],['order_lines',2],['events',1]]){
    assert.equal((await DB.prepare('SELECT count(*) n FROM '+table).first()).n,count);
  }
  const state=await (await get('/api/admin/state')).json();
  assert.equal(state.orders[0].id,accepted.id);
  assert.equal(state.orders[0].total,1750);
  assert.equal(state.orders[0].test,true);
  const changed=await get('/api/admin/orders/'+accepted.id,{method:'POST',headers,
    body:JSON.stringify({version:accepted.version,action:'status',status:'accepted',eta:'25'})});
  assert.equal(changed.status,200);
  assert.equal((await changed.json()).order.snapshot.confirmation.total,1750);
  console.log('D1 local: migration, duplicate suppression, session and admin visibility passed');
}finally{await sandbox.dispose()}
