import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{valid} from './worker.mjs';
import {serves,center,total,message,distance} from './order/data.mjs';
const sample={name:'Test Test',phone:'+32 000 00 00 00',address:'Grote Markt 1, 2000 Antwerpen',point:center,qty:[0,1,0,0,0,1,0,0,0,1],extra:''};
test('5 km radius and full Deurne district',()=>{
  assert.ok(serves(center));
  assert.ok(serves([51.266,4.3997]));
  assert.ok(!serves([51.267,4.3997]));
  const deurne=[51.23,4.485];
  assert.ok(distance(center,deurne)>5000);
  assert.ok(serves(deurne));
  assert.ok(!serves([51.197,4.49]));
});
test('order validation and server-side food total',()=>{
  assert.ok(valid(sample));
  assert.equal(total(sample.qty),24.5);
  assert.match(message(sample),/Шаурма Подвійна × 1/);
  for(const change of [{point:[51,4]},{name:''},{qty:[]},{qty:sample.qty.map(()=>-1)},{qty:sample.qty.map(()=>0)},{phone:'fake'}])assert.ok(!valid({...sample,...change}));
});
test('worker requires a successful Telegram acknowledgement',async t=>{
  const env={BOT_TOKEN:'mock',CHAT_ID:'123',LIMIT:{limit:async()=>({success:true})}};
  const request=()=>new Request('https://example.org/',{method:'POST',headers:{Origin:'https://oales00-debug.github.io','Content-Type':'application/json','Content-Length':String(JSON.stringify(sample).length)},body:JSON.stringify(sample)});
  let payload;
  t.mock.method(globalThis,'fetch',async(url,params)=>{payload=JSON.parse(params.body);return Response.json({ok:true})});
  const result=await (await worker.fetch(request(),env)).json();
  assert.ok(result.ok);
  assert.ok(payload.text.includes(result.id));
  assert.ok(payload.text.includes('€24.5'));
  globalThis.fetch.mock.mockImplementation(async()=>Response.json({ok:false}));
  assert.equal((await worker.fetch(request(),env)).status,502);
});
test('GitHub Pages can preflight an order, but missing secrets cannot trigger delivery',async t=>{
  const origin='https://oales00-debug.github.io';
  const request=(method,site=origin)=>new Request('https://example.org/',{
    method,headers:{Origin:site,'Content-Type':'application/json'}
  });
  const network=t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected network request')});
  const preflight=await worker.fetch(request('OPTIONS'),{});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
  assert.equal((await worker.fetch(request('POST','https://example.org'),{})).status,403);
  for(const env of [{},{CHAT_ID:'123'},{BOT_TOKEN:'mock'}]){
    assert.equal((await worker.fetch(request('POST'),env)).status,503);
  }
  assert.equal(network.mock.callCount(),0);
});
test('readiness only reports whether both Telegram secrets are present',async()=>{
  for(const [env,configured] of [[{},false],[{CHAT_ID:'123'},false],[{CHAT_ID:'123',BOT_TOKEN:'mock'},true]]){
    const res=await worker.fetch(new Request('https://example.org/ready'),env);
    assert.deepEqual(await res.json(),{configured});
  }
});
