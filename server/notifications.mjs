import {stmt,rows,first} from './core.mjs';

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
    if(hooks.announce)result=await hooks.announce(id,total);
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
  return service?{announce:(id,total)=>service.announce(id,total)}:{};
}
export async function ensureAlerts(db){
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
    const {total}=await first(db,'SELECT total FROM preorders WHERE id=?',id);
    const answer=await hooks.announce('P-'+id,total);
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
