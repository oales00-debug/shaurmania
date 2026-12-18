export class Failure extends Error {
  constructor(status, code) { super(code); this.status = status; }
}
export function check(ok, status = 400, code = 'INPUT') {
  if (!ok) throw new Failure(status, code);
}
export function json(data, status = 200, extra = {}) {
  return Response.json(data, {status, headers: {
    'Cache-Control':'private, no-store', 'Referrer-Policy':'no-referrer',
    'X-Content-Type-Options':'nosniff', ...extra
  }});
}
export const stmt = (db, sql, ...values) => values.length ? db.prepare(sql).bind(...values) : db.prepare(sql);
export const first = (db, sql, ...values) => stmt(db, sql, ...values).first();
export const rows = async (db, sql, ...values) => (await stmt(db, sql, ...values).all()).results;
export function event(db, at, actor, action, orderId=null, status=null, reason='', template=null) {
  return stmt(db, 'INSERT INTO events(at,actor,action,orderId,status,reason,template) VALUES(?,?,?,?,?,?,?)',
    at, actor, action, orderId, status, reason, template);
}

export const record = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
export const integer = (n,low,high) => Number.isSafeInteger(n) && n>=low && n<=high;
export const languages = ['nl','uk','en','fr'];
export function clean(s, max, min=0) {
  check(typeof s === 'string' && s.length<=max && s.trim().length>=min && !/[\x00-\x1f\x7f]/.test(s));
  return s.trim();
}
export async function bytes(req, limit) {
  check(Number(req.headers.get('Content-Length') || 0)<=limit,413);
  check(req.body);
  const chunks = [];
  let size=0;
  for await (const chunk of req.body) {
    size += chunk.length;
    check(size<=limit,413);
    chunks.push(chunk);
  }
  const out = new Uint8Array(size);
  let i=0;
  for (const chunk of chunks) { out.set(chunk, i); i+=chunk.length; }
  return out;
}
export async function body(req, limit=16384) {
  check(req.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()==='application/json',415);
  const data = await bytes(req, limit);
  let parsed;
  try { parsed = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data)); }
  catch { throw new Failure(400,'INPUT'); }
  check(record(parsed));
  return parsed;
}
export function normalizeEmail(email) {
  email = clean(email,254,5).toLowerCase();
  check(/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email));
  return email;
}
// Stable JSON for comparing submissions and configuration regardless of key order.
export const canonical = value => JSON.stringify(value, (_k,v) =>
  record(v) ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
export const same = (left,right) => canonical(left)===canonical(right);

export function orderNotes(data,total,method){
  const comment=clean(data.comment??'',300);
  const tender=data.cashTender??'';
  if(method!=='cash'||tender==='')return comment?{comment}:{};
  check(typeof tender==='string'&&/^\d{1,7}(?:[.,]\d{1,2})?$/.test(tender));
  const cashTender=Math.round(Number(tender.replace(',','.'))*100);
  check(Number.isSafeInteger(cashTender)&&cashTender>=total,422,'CHANGE');
  return {...(comment?{comment}:{}),cashTender};
}
export function encodeNotes(extra,notes={}){
  return notes.comment||notes.cashTender!=null?'\u001e'+JSON.stringify({extra,comment:notes.comment||'',cashTender:notes.cashTender??null}):extra;
}
export function decodeNotes(value){
  if(typeof value==='string'&&value.startsWith('\u001e')){
    try{return JSON.parse(value.slice(1))}catch{}
  }
  return {extra:value||'',comment:'',cashTender:null};
}
