import {check,clean,integer,languages,record,stmt,rows,first,json,canonical,event,Failure,orderNotes,encodeNotes,decodeNotes} from './core.mjs';
import {session,checkoutAccess,hash,limit} from './access.mjs';
import {config,changed,visible} from './config.mjs';
import {serves,distance,center} from '../order/data.mjs';
import {quote,isOpen} from '../shared.mjs';
import {consent,saleTerms} from '../copy.mjs';
import {alertPre,ensureAlerts,notify,notificationsEnabled} from './notifications.mjs';

export function orderView(row,{customer=false,user}={}) {
  const {
    keyHash, sessionHash, fingerprint, configVersion, name, phone, address,
    lat,lng,extra, lines,payments, events,notification,courier, snapshot,...fields
  }=row;
  const money=JSON.parse(payments);
  const payment=money.find(p=>p.kind==='payment');
  const order={...fields,test:Boolean(row.test),lines:JSON.parse(lines),snapshot:JSON.parse(snapshot),
    payments:money,paidAt:payment?.at??null,paidMethod:payment?.method??null,
    refunded:money.reduce((sum,p)=>sum+(p.kind==='refund'?p.amount:0),0)};
  const active=['ready','out'].includes(row.status);
  if(name && (customer||user?.role==='owner'||(user?.role==='courier'&&user.email===courier&&active))) {
    Object.assign(order,{name,phone,address,point:[lat,lng],...decodeNotes(extra)});
  }
  if(user?.role==='kitchen')order.comment=decodeNotes(extra).comment;
  if(!customer) {
    order.courier=courier;
    order.notification=notification;
    const history=JSON.parse(events);
    order.events=user.role==='owner'?history:[];
    order.prints=Object.fromEntries(['kitchen','courier'].map(t=>[t,history.filter(e=>e.template===t).length]));
  }
  return order;
}

// Each nested select uses the orderId index. No cross-product of lines and payments.
const orderSelect=`SELECT o.*, c.name,c.phone,c.address,c.lat,c.lng,c.extra, n.state AS notification,
  (SELECT json_group_array(json_object(
    'id',productId,'qty',qty,'price',price,'category',category,'text',json(translations)
  )) FROM order_lines WHERE orderId=o.id) AS lines,
  (SELECT json_group_array(json_object(
    'kind',kind,'amount',amount,'method',method,'at',at
  )) FROM payments WHERE orderId=o.id) AS payments,
  (SELECT json_group_array(json_object(
    'at',at,'actor',actor,'action',action,'status',status,'reason',reason,'template',template
  )) FROM events WHERE orderId=o.id) AS events
 FROM orders o LEFT JOIN contacts c ON c.orderId=o.id
 JOIN notifications n ON n.orderId=o.id`;

export async function orderById(ctx,id) {
  const order=await first(ctx.db,orderSelect+' WHERE o.id=?',id);
  check(order,404,'NOT_FOUND');
  await hydrate(ctx,[order]);
  return order;
}
export async function listPage(ctx,before) {
  const where=[],args=[];
  if(ctx.user.role==='courier') {
    where.push("o.courier=? AND o.status IN ('ready','out')");
    args.push(ctx.user.email);
  }
  if(before) {
    check(/^\d{1,15}_(?:[A-F0-9]{12}|P-\d{1,15})$/.test(before));
    const [ts,id]=before.split('_');
    where.push('(o.createdAt,o.id)<(?,?)');
    args.push(Number(ts),id);
  }
  const filters=where.length?' WHERE '+where.join(' AND '):'';
  const page=await rows(ctx.db,orderSelect+filters+' ORDER BY o.createdAt DESC,o.id DESC LIMIT 51',...args);
  await hydrate(ctx,page.slice(0,50));
  const last=page[49];
  return {orders:page.slice(0,50).map(o=>orderView(o,ctx)),
    nextCursor:page.length>50 ? last.createdAt+'_'+last.id : null};
}

function normalizeItems(items) {
  check(Array.isArray(items)&&items.length>=1&&items.length<=60);
  const seen=new Set();
  return items.map(item=>{
    check(record(item) && typeof item.id==='string' && /^[a-zA-Z0-9_-]{1,64}$/.test(item.id)
      && !seen.has(item.id)&&integer(item.qty,1,99));
    seen.add(item.id);
    return {id:item.id,qty:item.qty};
  }).sort((a,b)=>a.id<b.id?-1:1);
}
export function normalizeContact(data) {
  const name=clean(data.name,70,2), phone=clean(data.phone,24,7), extra=clean(data.extra??'',180);
  check(/^\+?[\d ().-]+$/.test(phone) && /^\d{7,15}$/.test(phone.replace(/\D/g,'')));
  const address=clean(data.address,200,4),point=data.point;
  check(Array.isArray(point)&&point.length===2&&point.every(Number.isFinite),422,'ADDRESS');
  return {name,phone,extra,address,point};
}

export async function checkAddress(ctx,{address,point}) {
  check(Array.isArray(point)&&point.length===2&&point.every(Number.isFinite)
    &&point[0]>51&&point[0]<52&&point[1]>4&&point[1]<5&&serves(point),422,'ADDRESS');
  address=clean(address,200,4);
  // The explicitly labelled fixture must work even when the external geocoder
  // is unavailable. Actual addresses still have to match the geocoder.
  if(ctx.env.MODE==='staging' && !ctx.hooks.geo && address==='Grote Markt 1, 2000 Antwerpen'
    && point[0]===center[0] && point[1]===center[1])return {address,point:[...center]};
  let matches;
  try {
    if(ctx.hooks.geo) matches=await ctx.hooks.geo(address);
    else {
      const url='https://geo.api.vlaanderen.be/geolocation/v4/Location?'+new URLSearchParams({q:address});
      const result=await fetch(url,{signal:AbortSignal.timeout(6000),redirect:'manual'});
      if(!result.ok) throw Error();
      const {LocationResult}=await result.json();
      matches=LocationResult.filter(r=>r.Housenumber&&r.Thoroughfarename).map(r=>({
        address:r.FormattedAddress,point:[r.Location.Lat_WGS84,r.Location.Lon_WGS84]
      }));
    }
    if(!Array.isArray(matches)) throw Error();
  } catch { throw new Failure(503,'GEO_UNAVAILABLE'); }
  const norm=s=>s.trim().replace(/\s+/gu,' ').toLowerCase().normalize();
  const match=matches.find(r=>typeof r.address==='string'&&norm(r.address)===norm(address)&&
    Array.isArray(r.point)&&r.point.length===2&&r.point.every(Number.isFinite)
    &&serves(r.point)&&distance(point,r.point)<15);
  check(match,422,'ADDRESS');
  return match;
}

function orderInput(data) {
  check(languages.includes(data.lang) && ['card','qr','cash'].includes(data.method) && data.accepted===true
    && integer(data.total,1,Number.MAX_SAFE_INTEGER) && integer(data.version,1,Number.MAX_SAFE_INTEGER));
  return {...normalizeContact(data),...orderNotes(data,data.total,data.method),items:normalizeItems(data.items),lang:data.lang,method:data.method,
    version:data.version,total:data.total,termsVersion:clean(data.termsVersion,80,1),accepted:true};
}

function price(items,state) {
  const menu=visible(state.menu);
  try {
    const bill=quote(items,menu,state.settings);
    for(const line of bill.lines)line.category=menu.products.find(p=>p.id===line.id).category;
    return bill;
  } catch { throw new Failure(409,'CHANGED'); }
}

export async function shopMenu(ctx) {
  const state=await config(ctx);
  const headers=state.salesEnabled===false?{}:session(ctx,true).headers;
  const menu=visible(state.menu);
  if(state.salesEnabled===false){
    // Unpublished business details and unreviewed food information stay in the admin.
    const s=state.settings;
    if(!state.contactDays)state.settings={min:s.min,free:s.free,fee:s.fee,hours:s.hours,exceptions:s.exceptions,closed:true,
      pauseUntil:0,eta:'',allergensApproved:false,termsVersion:'',terms:{},business:{},privacy:{}};
    for(const p of menu.products)for(const t of Object.values(p.text))t.allergens='';
  }
  return json({...state,preorders:!!ctx.hooks.preorders,menu,devices:state.test&&Boolean(ctx.hooks.pairedPrincipal),telegram:notificationsEnabled(ctx)},200,headers);
}
export async function shopQuote(ctx,data) {
  if(ctx.env.MODE==='production')check((await config(ctx)).salesEnabled,409,'CLOSED');
  session(ctx);
  await limit(ctx,'quote');
  const state=await config(ctx),bill=price(normalizeItems(data.items),state);
  if(data.address!==undefined||data.point!==undefined) await checkAddress(ctx,data);
  return json({...bill,version:state.version,open:state.open});
}

async function replay(ctx,access,fingerprint) {
  const row=await first(ctx.db,orderSelect+' WHERE o.keyHash=?',access.keyHash);
  if(!row)return null;
  check(access.sessionHash===row.sessionHash,404,'NOT_FOUND');
  if(fingerprint)check(row.fingerprint===fingerprint,409,'CONFLICT');
  return json({order:orderView(row,{customer:true})});
}
export async function status(ctx) {
  await limit(ctx,'status');
  const response=await replay(ctx,await checkoutAccess(ctx));
  check(response,404,'NOT_FOUND');
  return response;
}
// Upgrade legacy SQLite schemas atomically, retaining every existing payment choice.
async function enableCash(db){
  const ready=async()=> (await first(db,"SELECT sql FROM sqlite_master WHERE type='table' AND name='orders'")).sql.includes("'unknown'");
  if(await ready())return;
  try{
    await db.batch([
      stmt(db,"ALTER TABLE orders ADD COLUMN paymentChoice TEXT CHECK(paymentChoice IN ('card','qr','cash','unknown') AND paymentChoice IS NOT NULL) DEFAULT 'card'"),
      stmt(db,"UPDATE orders SET paymentChoice=method"),
      stmt(db,"ALTER TABLE orders DROP COLUMN method"),
      stmt(db,"ALTER TABLE orders RENAME COLUMN paymentChoice TO method")
    ]);
  }catch(e){if(!await ready())throw e}
}
export async function createOrder(ctx,data) {
  const input=orderInput(data),access=await checkoutAccess(ctx);
  const fingerprint=await hash(ctx,'order',canonical(input));
  const duplicate=await replay(ctx,access,fingerprint);
  if(duplicate) return duplicate;
  await limit(ctx,'order');
  const {db}=ctx;
  const state=await config(ctx), s=state.settings;
  check(state.open,409,'CLOSED');
  changed(input.version===state.version && input.termsVersion===s.termsVersion);
  const bill=price(input.items,state);
  check(bill.eligible,422,'MINIMUM');
  changed(input.total===bill.total);
  const match=await checkAddress(ctx,input);
  if(input.method==='cash')await enableCash(db);
  const at=ctx.now();
  check(isOpen(s,at),409,'CLOSED');
  const id=crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase();
  const {subtotal,delivery,total,lines}=bill;
  const {min,free,fee,business,eta}=s;
  const snapshot={min,free,fee,business,eta,share:data.share===true,agreement:consent[languages.indexOf(input.lang)][0]};
  try {
    // UNIQUE(keyHash) and NOT NULL(configVersion) are checked in the same commit
    // as all child records. No work is dispatched before this batch succeeds.
    await db.batch([
      stmt(db,`INSERT INTO orders(id,keyHash,sessionHash,fingerprint,configVersion,createdAt,updatedAt,lang,
        status,method,subtotal,delivery,total,termsVersion,terms,snapshot,agreedAt,eta,test)
        VALUES(?,?,?,?,(SELECT version FROM configuration WHERE id=1 AND version=?),?,?,?,
          'new',?,?,?,?,?,?,?,?,?,?)`,
        id,access.keyHash,access.sessionHash,fingerprint,state.version,at,at,input.lang,
        input.method,subtotal,delivery,total,s.termsVersion,saleTerms(s,input.lang),JSON.stringify(snapshot),at,eta,state.test?1:0),
      stmt(db,'INSERT INTO contacts VALUES(?,?,?,?,?,?,?)',id,input.name,input.phone,match.address,...match.point,encodeNotes(input.extra,input)),
      stmt(db,`INSERT INTO order_lines SELECT ?,key,json_extract(value,'$.id'),json_extract(value,'$.qty'),
        json_extract(value,'$.price'),json_extract(value,'$.category'),json_extract(value,'$.text') FROM json_each(?)`,
        id,JSON.stringify(lines)),
      event(db,at,'customer','create',id,'new'),
      stmt(db,'INSERT INTO notifications(orderId,state,nextAt) VALUES(?,?,?)',id,notificationsEnabled(ctx)?'pending':'disabled',at)
    ]);
  } catch (error) {
    const race=await replay(ctx,access,fingerprint);
    if(race)return race;
    changed((await config(ctx)).version===state.version);
    throw error;
  }
  if(notificationsEnabled(ctx)) ctx.defer(notify(ctx,id));
  const row=await orderById(ctx,id);
  return json({order:orderView(row,{customer:true})},201);
}

// P-n remains the immutable intake number and Telegram outbox reference.
// Only orders owns status, assignments and money. Never infer payment or consent.
function intakeWrites(db,token,lang='uk',version=0){
  const one=token?' AND p.token=?':'';
  const args=token?[token]:[];
  const batch=crypto.randomUUID();
  return [
    stmt(db,`INSERT INTO orders(id,keyHash,sessionHash,fingerprint,configVersion,createdAt,updatedAt,lang,status,method,
      subtotal,delivery,total,termsVersion,terms,snapshot,agreedAt,eta,test)
      SELECT 'P-'||p.id,'intake:'||p.token,'','',?,p.created,p.created,?,'new',
        coalesce(json_extract(d.payload,'$.method'),'unknown'),p.total-p.delivery,p.delivery,p.total,
        'intake-v1','',json_object('intake',p.id,'batch',?),0,'',0
      FROM preorders p LEFT JOIN preorder_details d ON d.pid=p.id
      WHERE NOT EXISTS(SELECT 1 FROM orders WHERE id='P-'||p.id)${one}`,version,lang,batch,...args),
    stmt(db,`INSERT INTO order_lines(orderId,position,productId,qty,price,category,translations)
      SELECT o.id,j.key,coalesce(json_extract(j.value,'$.id'),'legacy-'||j.key||'-'||json_extract(j.value,'$.name')),
        json_extract(j.value,'$.qty'),json_extract(j.value,'$.price'),coalesce(json_extract(j.value,'$.category'),''),
        json_object('uk',json_object('name',json_extract(j.value,'$.name')))
      FROM preorders p JOIN orders o ON o.id='P-'||p.id JOIN json_each(p.lines) j
      WHERE json_extract(o.snapshot,'$.batch')=?${one}`,batch,...args),
    stmt(db,`INSERT INTO notifications(orderId,state,nextAt)
      SELECT o.id,'disabled',0 FROM preorders p JOIN orders o ON o.id='P-'||p.id
      WHERE json_extract(o.snapshot,'$.batch')=?${one}`,batch,...args),
    stmt(db,`INSERT INTO events(orderId,action,status,actor,at)
      SELECT o.id,'received','new','SHAURMANIA',o.createdAt FROM preorders p JOIN orders o ON o.id='P-'||p.id
      WHERE json_extract(o.snapshot,'$.batch')=?${one}`,batch,...args)
  ];
}
async function prepareIntake(db){
  await ensureAlerts(db);
  await enableCash(db);
  await stmt(db,"INSERT OR IGNORE INTO terms_versions VALUES('intake-v1','{}',0)").run();
}
export async function syncIntake(db){
  await ensureAlerts(db);
  if(await first(db,"SELECT 1 FROM preorders p WHERE NOT EXISTS(SELECT 1 FROM orders WHERE id='P-'||p.id) LIMIT 1")){
    await prepareIntake(db);
    await db.batch(intakeWrites(db,null));
  }
}
// Contacts stay in their original expiring store, including after migration.
async function hydrate(ctx,page){
  const pending=page.filter(r=>r.id.startsWith('P-'));
  if(!pending.length)return;
  const ids=pending.map(r=>Number(r.id.slice(2)));
  const list=await rows(ctx.db,`SELECT p.id,d.payload,a.state FROM preorders p
    LEFT JOIN preorder_details d ON d.pid=p.id AND d.expires>?
    LEFT JOIN preorder_alerts a ON a.pid=p.id WHERE p.id IN (SELECT value FROM json_each(?))`,ctx.now(),JSON.stringify(ids));
  for(const item of list){
    const row=pending.find(r=>r.id==='P-'+item.id);
    row.notification=item.state||'missing';
    if(item.payload){
      const {name,phone,address,lat,lng,extra}=JSON.parse(item.payload);
      Object.assign(row,{name,phone,address,lat,lng,extra});
    }
  }
}
export async function preorder(ctx,data){
  check(ctx.hooks.preorders,409,'CLOSED');
  await limit(ctx,'preorder');
  const token=ctx.request.headers.get('Idempotency-Key')||'';
  check(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(token));
  const state=await config(ctx);
  changed(data.version===state.version);
  const bill=price(normalizeItems(data.items),state);
  check(bill.eligible&&data.confirmed===true&&bill.total===data.total);
  check((data.demo===true||(data.share===true&&data.accepted===true))&&['card','qr','cash'].includes(data.method));
  const c=normalizeContact(data);
  const matched=await checkAddress(ctx,c);
  const payload=JSON.stringify({name:c.name,phone:c.phone,extra:encodeNotes(c.extra,orderNotes(data,bill.total,data.method)),method:data.method,address:matched.address,lat:matched.point[0],lng:matched.point[1]});
  const key=await hash(ctx,'preorder',token);
  const old=await first(ctx.db,'SELECT lines FROM preorders WHERE token=?',key);
  const legacy=old&&!JSON.parse(old.lines)[0]?.id;
  const lines=JSON.stringify(bill.lines.map(p=>({name:p.text.uk.name,qty:p.qty,price:p.price,...(legacy?{}:{id:p.id,category:p.category})})));
  await prepareIntake(ctx.db);
  await ctx.db.batch([stmt(ctx.db,`INSERT OR IGNORE INTO preorders(token,created,lines,total,delivery)
      SELECT ?,?,?,?,? FROM store_control sc JOIN configuration c ON sc.id=c.id JOIN preorder_control pc ON pc.id=c.id
      WHERE sc.id=1 AND sc.enabled=0 AND sc.contactDays IS NULL AND pc.active=1 AND c.version=?`,
      key,ctx.now(),lines,bill.total,bill.delivery,state.version),
      stmt(ctx.db,'INSERT OR IGNORE INTO preorder_details(pid,payload,expires) SELECT id,?,created+86400000 FROM preorders WHERE token=? AND lines=? AND total=? AND created>?',payload,key,lines,bill.total,ctx.now()-86400000),
      stmt(ctx.db,'INSERT OR IGNORE INTO preorder_alerts(pid) SELECT id FROM preorders WHERE token=? AND lines=? AND total=?',key,lines,bill.total),...intakeWrites(ctx.db,key,languages.includes(data.lang)?data.lang:'uk',state.version)]);
  const row=await first(ctx.db,'SELECT id,total,lines FROM preorders WHERE token=?',key);
  changed(row&&row.lines===lines&&row.total===bill.total);
  if(ctx.hooks.announce)ctx.defer(alertPre(ctx,row.id));
  return json({id:row.id,total:row.total});
}
