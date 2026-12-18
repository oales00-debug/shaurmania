import test from 'node:test';
import assert from 'node:assert/strict';
import {initialMenu,totals,isOpen,defaults,quote,nextOpen} from './shared.mjs';
import {saleTerms,privacy,consent} from './copy.mjs';
import {range,report,csv} from './admin/reports.mjs';
test('Minimum and shipping thresholds',()=>{
 for(const [a,b] of [[1399,null],[1400,1750],[1999,2349],[2000,2000],[2500,2500]]){
  const q=totals(a);assert.equal(q.eligible?q.total:null,b)
 }
 assert.equal(quote([{id:'mini',qty:1},{id:'water',qty:2}]).total,1750);
 assert.equal(quote([{id:'mini',qty:1},{id:'classic',qty:1}]).total,2000);
 assert.throws(()=>quote([{id:'water',qty:1},{id:'water',qty:1}]));
 assert.throws(()=>quote([{id:'classic',qty:-1}]));
 const menu=structuredClone(initialMenu);menu.categories[0].visible=false;
 assert.throws(()=>quote([{id:'classic',qty:2}],menu));
});
test('Brussels boundary times, time change, pause and holiday',()=>{
 const samples=[['2026-12-14T15:00Z',false],['2026-12-15T12:59Z',false],['2026-12-15T13:00Z',true],['2026-12-19T20:29Z',true],['2026-12-19T20:30Z',false],['2026-12-20T14:59Z',false],['2026-12-20T15:00Z',true],['2026-12-20T19:59Z',true],['2026-12-20T20:00Z',false],['2026-07-14T12:00Z',true]];
 for(const [d,b] of samples)assert.equal(isOpen(defaults,Date.parse(d)),b,d);
 const now=Date.parse('2026-12-15T14:00Z');
 assert.equal(isOpen({...defaults,pauseUntil:now+60000},now),false);
 assert.equal(nextOpen({...defaults,exceptions:{'2026-12-15':null}},now),'2026-12-16 14:00');
});
test('Localized terms, privacy, obligation to pay',()=>{
 assert.equal(consent.length,4);
 for(const l of ['nl','en','fr','uk']){
  assert.match(saleTerms(defaults,l),/14/);assert.match(privacy[l],/\{\{controller\}\}/);
  assert.ok(initialMenu.products.every(p=>p.text[l].name));
 }
});
test('Paid sales less refunds, periods and exports',()=>{
 assert.equal(range('week','2027-01-01').from,'2026-12-28');
 assert.equal(range('month','2028-02-05').to,'2028-02-29');
 const at=Date.parse('2026-12-16T19:00Z');
 const orders=[{name:'Dummy customer',subtotal:1400,delivery:350,payments:[{kind:'payment',amount:1750,at,method:'card'}],lines:[]},{subtotal:2000,delivery:0,payments:[{kind:'payment',amount:2000,at,method:'qr'},{kind:'refund',amount:500,at}],lines:[]},{status:'cancelled',closedAt:at,payments:[]}];
 const result=report(orders,'2026-12-16','2026-12-16');
 assert.equal(result.r.average,1875);assert.equal(result.r.net,3250);assert.equal(result.r.fees,350);assert.equal(result.r.paid,3750);assert.equal(result.r.cancelled,1);
 assert.equal(report(orders,'2026-12-16','2026-12-16',true).r.paid,0);
 assert.doesNotMatch(csv(result,'2026-12-16','2026-12-16'),/Dummy/);
});
