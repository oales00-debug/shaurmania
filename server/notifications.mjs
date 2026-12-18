import {stmt,rows,first,decodeNotes} from './core.mjs';

export const notificationsEnabled=ctx=>Boolean(
  ctx.hooks.announce || ctx.hooks.send || (!ctx.hooks.local && ctx.env.MODE==='staging' && ctx.env.TEST_BOT_TOKEN && ctx.env.TEST_CHAT_ID)
);

// Only a confirmed negative response can be retried automatically.
// A timeout could mean Telegram delivered a message and lost the reply.
export async function notify(ctx,id) {
  const {db,env,hooks}=ctx;
  if(!notificationsEnabled(ctx)) return;
  const now=ctx.now();
  const claimed=await first(db,`UPDATE notifications SET state='sending',attempts=attempts+1,nextAt=?
    WHERE orderId=? AND state='pending' AND nextAt<=? RETURNING attempts`,now+60000,id,now);
  if(!claimed)return;
  const {total}=await first(db,'SELECT total FROM orders WHERE id=?',id);
  const text='SHAURMANIA TEST · №'+id+' · €'+(total/100).toFixed(2)+'\n'+env.APP_ORIGIN+'/admin/#'+id;
  let state='review',delay=60*claimed.attempts;
  try {
    let result;
    if(hooks.announce){
      const o=await first(db,"SELECT o.createdAt AS created,o.delivery,o.method,json_extract(o.snapshot,'$.share') AS share,c.name,c.phone,c.address,c.lat,c.lng,c.extra FROM orders o LEFT JOIN contacts c ON c.orderId=o.id WHERE o.id=?",id);
      const lines=await rows(db,"SELECT qty,price,json_extract(translations,'$.uk.name') AS name FROM order_lines WHERE orderId=? ORDER BY position",id);
      result=await hooks.announce(id,total,telegramTicket(id,total,o,lines,o.share?o:null));
    }
    else if(hooks.send) result=await hooks.send(text);
    else {
      const response=await fetch('https://api.telegram.org/bot'+env.TEST_BOT_TOKEN+'/sendMessage',{
        method:'POST',headers:{'Content-Type':'application/json'},redirect:'manual',
        body:JSON.stringify({chat_id:env.TEST_CHAT_ID,text,link_preview_options:{is_disabled:true}}),
        signal:AbortSignal.timeout(8000)
      });
      if(response.status>=300 && response.status<400)throw Error('REDIRECT');
      result=await response.json();
    }
    if(result?.ok===true) state='sent';
    if(result?.ok===false) {
      state=claimed.attempts<3?'pending':'failed';
      if(Number.isFinite(result.parameters?.retry_after))delay=Math.max(delay,result.parameters.retry_after);
    }
  } catch { state='review'; }
  await stmt(db,`UPDATE notifications SET state=?,nextAt=?
      WHERE orderId=? AND state='sending' AND attempts=?`,state,ctx.now()+1000*delay,id,claimed.attempts).run();
}

export async function maintenance(ctx) {
  const {db,env}=ctx, now=ctx.now();
  await stmt(db,"UPDATE notifications SET state='review' WHERE state='sending' AND nextAt<=?",now).run();
  if(notificationsEnabled(ctx)) {
    const due=await rows(db,"SELECT orderId FROM notifications WHERE state='pending' AND nextAt<=? ORDER BY nextAt LIMIT 8",now);
    await Promise.all(due.map(job=>notify(ctx,job.orderId)));
  }
  // Test-data policy only. Never apply this to an unreviewed live retention policy.
  const days=Number(env.CONTACT_DAYS);
  if(env.MODE==='staging' && Number.isInteger(days)&&days>0 && days<=365) {
    await stmt(db,`DELETE FROM contacts WHERE orderId IN (SELECT id FROM orders
      WHERE test=1 AND COALESCE(closedAt,createdAt)<?)`,now-days*86400000).run();
  }
}

// Keep the bot credentials and fixed recipient in the private service binding.
export function relayHooks(bindings) {
  const service=bindings.ORDER_ALERTS;
  return service?{announce:(id,total,ticket)=>service.announce(id,total,ticket)}:{};
}
export function telegramTicket(id,total,o,lines,c){
  const money=n=>(n/100).toFixed(2).replace(/\.00$/,'').replace('.',',')+' €';
  const date=new Intl.DateTimeFormat('uk-UA',{timeZone:'Europe/Brussels',dateStyle:'short',timeStyle:'short'}).format(o.created);
  const plain=x=>String(x||'').replace(/[\u0000-\u001f\u007f\u2028-\u202e\u2066-\u2069]/g,' ').trim();
  const pre=String(id).startsWith('P-');
  const msg=['SHAURMANIA №'+id+' · '+date];
  if(!pre)msg.push('Нове замовлення');
  if(c?.name)msg.push('',plain(c.name),plain(c.phone));
  msg.push('');
  for(const item of lines)msg.push(plain(item.name)+' × '+item.qty+' — '+money(item.qty*item.price));
  msg.push('','За страви: '+money(total-o.delivery),'Доставка: '+(o.delivery?money(o.delivery):'безкоштовно'),'Разом: '+money(total));
  const method=c?.method||o.method;
  if(method)msg.push((pre?'Обраний спосіб: ':'Оплата: ')+(method==='cash'?'готівка при отриманні':method==='qr'?'QR-код':'картка · термінал'));
  const notes=decodeNotes(c?.extra);
  if(notes.comment)msg.push('Кухня: '+plain(notes.comment));
  if(method==='cash'&&notes.cashTender!=null)msg.push('Готівка: '+money(notes.cashTender)+' · Решта: '+money(notes.cashTender-total));
  if(c?.address){
    msg.push('',plain(c.address));
    if(notes.extra)msg.push('Кур’єру: '+plain(notes.extra));
    if(Number.isFinite(c.lat)&&Number.isFinite(c.lng))msg.push('https://maps.google.com/?q='+c.lat+','+c.lng);
  }
  return msg.join('\n').slice(0,3800);
}
export async function ensureContacts(db){
  try{await first(db,'SELECT pid FROM preorder_details LIMIT 1')}
  catch(e){
    if(!String(e).includes('no such table'))throw e;
    await stmt(db,'CREATE TABLE IF NOT EXISTS preorder_details(pid INTEGER PRIMARY KEY, payload TEXT NOT NULL, expires INTEGER NOT NULL)').run();
  }
}
export async function ensureAlerts(db){
  await ensureContacts(db);
  try{await first(db,'SELECT pid FROM preorder_alerts LIMIT 1')}
  catch(err){
    if(!String(err).includes('no such table'))throw err;
    await stmt(db,"CREATE TABLE IF NOT EXISTS preorder_alerts(pid INTEGER PRIMARY KEY, state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, due INTEGER NOT NULL DEFAULT 0)").run();
  }
}
export async function alertPre(ctx,id){
  const {db,hooks}=ctx;
  if(!hooks.announce)return;
  const job=await first(db,"UPDATE preorder_alerts SET state='sending',attempts=attempts+1,due=? WHERE pid=? AND state='pending' AND due<=? RETURNING attempts",ctx.now()+60000,id,ctx.now());
  if(!job)return;
  let state='review',delay=60*job.attempts;
  try{
    const o=await first(db,'SELECT p.total,p.created,p.delivery,p.lines,d.payload FROM preorders p LEFT JOIN preorder_details d ON d.pid=p.id AND d.expires>? WHERE p.id=?',ctx.now(),id);
    const c=o.payload?JSON.parse(o.payload):null;
    const answer=await hooks.announce('P-'+id,o.total,telegramTicket('P-'+id,o.total,o,JSON.parse(o.lines),c));
    if(answer?.ok===true)state='sent';
    if(answer?.ok===false){
      state=job.attempts>=3?'failed':'pending';
      if(Number.isFinite(answer.parameters?.retry_after))delay=Math.max(delay,answer.parameters.retry_after);
    }
  }catch{}
  await stmt(db,"UPDATE preorder_alerts SET state=?,due=? WHERE pid=? AND state='sending' AND attempts=?",state,ctx.now()+delay*1000,id,job.attempts).run();
}
export async function drainAlerts(ctx){
  if(!ctx.hooks.announce)return;
  await ensureAlerts(ctx.db);
  await stmt(ctx.db,"UPDATE preorder_alerts SET state='review' WHERE state='sending' AND due<=?",ctx.now()).run();
  const jobs=await rows(ctx.db,"SELECT pid FROM preorder_alerts WHERE state='pending' AND due<=? ORDER BY pid LIMIT 8",ctx.now());
  await Promise.all(jobs.map(j=>alertPre(ctx,j.pid)));
}
