import {defaults, initialMenu, isOpen} from '../shared.mjs';
import {stmt,first,rows,event,record,check,clean,normalizeEmail,languages,integer,same,canonical} from './core.mjs';

const settingsWithoutSchedule = ({hours,exceptions,...rest})=>JSON.stringify(rest);
export const changed = ok=>check(ok,409,'CHANGED');

export async function initialize(ctx) {
  const {db,env}=ctx;
  if(await first(db,'SELECT 1 FROM configuration WHERE id=1')) return;
  const owner=normalizeEmail(env.OWNER_EMAIL);
  const at=ctx.now();
  // These constraints also make simultaneous first visits safe.
  await db.batch([
    stmt(db,'INSERT OR IGNORE INTO configuration VALUES(1,1,?)',settingsWithoutSchedule(defaults)),
    stmt(db,'INSERT OR IGNORE INTO schedule VALUES(1,?,?)',JSON.stringify(defaults.hours),JSON.stringify(defaults.exceptions)),
    stmt(db,'INSERT OR IGNORE INTO menu VALUES(1,?)',JSON.stringify(initialMenu)),
    stmt(db,'INSERT OR IGNORE INTO terms_versions VALUES(?,?,?)',defaults.termsVersion,JSON.stringify(defaults.terms),at),
    stmt(db,'INSERT OR IGNORE INTO policy_versions VALUES(1,?,?)',JSON.stringify(defaults.privacy),at),
    stmt(db,"INSERT OR IGNORE INTO staff VALUES(?,'owner')",owner),
    ...(ctx.hooks.local?[stmt(db,"INSERT OR IGNORE INTO staff VALUES('courier@test.local','courier'),('kitchen@test.local','kitchen')")]:[])
  ]);
}

export async function config(ctx) {
  const prod=ctx.env.MODE==='production';
  const row=await first(ctx.db,`SELECT c.version,c.settings,s.hours,s.exceptions,m.document
    ${prod?',sc.enabled,sc.contactDays':''}
    FROM configuration c JOIN schedule s ON s.id=c.id JOIN menu m ON m.id=c.id
    ${prod?'JOIN store_control sc ON sc.id=c.id':''} WHERE c.id=1`);
  const settings={...JSON.parse(row.settings),hours:JSON.parse(row.hours),exceptions:JSON.parse(row.exceptions)};
  const now=ctx.now();
  const salesEnabled=!prod||Boolean(row.enabled&&row.contactDays&&!missingLaunchData(settings).length);
  return {version:row.version,settings,menu:JSON.parse(row.document),open:salesEnabled&&isOpen(settings,now),test:!prod,now,
    ...(prod?{salesEnabled,contactDays:row.contactDays}: {})};
}

export function missingLaunchData(s){
  const b=s.business, filled=x=>typeof x==='string'&&!!x.trim();
  return [
    !['controller','address','kbo','email','phone'].every(k=>filled(b[k]))&&'Реквізити продавця',
    !/^\S+@\S+\.\S+$/.test(b.email.trim())&&'Email',
    !filled(b.favv)&&'FAVV',
    !s.allergensApproved&&'Перевірка алергенів',
    !filled(s.eta)&&'Інтервал доставки',
    languages.some(l=>!filled(s.terms[l]))&&'Умови чотирма мовами',
    (!filled(s.privacy.date)||!filled(s.privacy.version)||languages.some(l=>Object.values(s.privacy[l]).some(v=>!filled(v))))&&'Політика приватності чотирма мовами'
  ].filter(Boolean);
}

export function visible(menu) {
  const categories=menu.categories.filter(c=>c.visible!==false);
  const active=new Set(categories.map(c=>c.id));
  const products=menu.products.filter(p=>p.visible && active.has(p.category));
  return {categories,products};
}

function shape(v, base, optional=[]) {
  check(record(v));
  check(Object.keys(v).every(k=>Object.hasOwn(base,k)||optional.includes(k)));
  check(Object.keys(base).every(k=>Object.hasOwn(v,k)));
}
function text(value,max=800) {
  check(typeof value==='string' && value.length<=max && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value));
}
function validateHours(h) {
  check(h===null || (Array.isArray(h)&&h.length===2&&h.every(s=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s))&&h[0]<h[1]));
}
function validateSettings(s) {
  shape(s,defaults);
  check(integer(s.min,1,1e6)&&integer(s.fee,0,1e6)&&integer(s.free,s.min,1e6));
  check(typeof s.closed==='boolean' && typeof s.allergensApproved==='boolean' && integer(s.pauseUntil,0,8640000000000000));
  clean(s.eta,80);
  clean(s.termsVersion,80,1);
  check(Array.isArray(s.hours)&&s.hours.length===7);
  s.hours.forEach(validateHours);
  check(record(s.exceptions)&&Object.keys(s.exceptions).length<=366);
  for(const [date,h] of Object.entries(s.exceptions)) {
    check(/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().slice(0,10)===date);
    validateHours(h);
  }
  shape(s.business,defaults.business);
  Object.values(s.business).forEach(v=>text(v,450));
  shape(s.privacy,defaults.privacy);
  text(s.privacy.date,50); text(s.privacy.version,50);
  shape(s.terms,defaults.terms);
  for(const lang of languages) {
    shape(s.privacy[lang],defaults.privacy[lang]);
    Object.values(s.privacy[lang]).forEach(v=>text(v,4000));
    text(s.terms[lang],12000);
  }
}

function validateMenu(menu,known) {
  shape(menu,initialMenu,['_previous']);
  const categories=new Set(), products=new Set();
  function unique(set,id) {
    check(typeof id==='string' && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id)&&!set.has(id)&&!Object.hasOwn(Object.prototype,id));
    set.add(id);
  }
  check(Array.isArray(menu.categories)&&menu.categories.length&&menu.categories.length<=50);
  for(const c of menu.categories) {
    shape(c,{id:1,names:1,photo:1},['visible']);
    unique(categories,c.id);
    check(c.visible===undefined || typeof c.visible==='boolean');
    check(!c.photo ? c.photo==='' : known.has(c.photo));
    shape(c.names,initialMenu.categories[0].names);
    for(const l of languages) clean(c.names[l],100,1);
  }
  check(Array.isArray(menu.products)&&menu.products.length&&menu.products.length<=200);
  for(const p of menu.products) {
    shape(p,initialMenu.products[0]);
    unique(products,p.id);
    check(categories.has(p.category)&&integer(p.price,1,1e6)&&typeof p.visible==='boolean'&&typeof p.available==='boolean');
    for(const field of ['photo','detail','banner'])check(p[field]===''||known.has(p[field]));
    shape(p.text,initialMenu.products[0].text);
    for(const l of languages) {
      const t=p.text[l];
      shape(t,initialMenu.products[0].text[l]);
      clean(t.name,160,1);
      text(t.description,1500);text(t.allergens,800);text(t.portion,120);
    }
  }
}

function kitchenChanges(current,s,menu) {
  const allowed=structuredClone(current.settings);
  for(const k of ['closed','pauseUntil','eta']) allowed[k]=s[k];
  check(same(allowed,s),403,'FORBIDDEN');
  const expected=structuredClone(current.menu);
  for(const [i,p] of expected.products.entries()) p.available=menu.products[i]?.available;
  check(same(expected,menu),403,'FORBIDDEN');
}
async function staffStatements(ctx,list) {
  check(Array.isArray(list)&&list.length>0&&list.length<=50);
  const users=new Map();
  for(const u of list) {
    const email=normalizeEmail(u.email);
    check(!users.has(email)&&['owner','kitchen','courier'].includes(u.role));
    users.set(email,u.role);
  }
  check(users.get(normalizeEmail(ctx.env.OWNER_EMAIL))==='owner',403,'FORBIDDEN');
  const assigned=await rows(ctx.db,"SELECT DISTINCT courier FROM orders WHERE courier IS NOT NULL AND status IN ('ready','out')");
  for(const {courier} of assigned) check(['owner','courier'].includes(users.get(courier)),409,'CONFLICT');
  // Removing or changing a team member must also end their existing device sessions.
  const revocations=ctx.hooks.pairedPrincipal
    ?(await rows(ctx.db,'SELECT email,role FROM staff')).filter(r=>users.get(r.email)!==r.role)
      .map(r=>stmt(ctx.db,'DELETE FROM test_devices WHERE principal=?',r.email)):[];
  return [...revocations,stmt(ctx.db,'DELETE FROM staff'),...Array.from(users,([email,role])=>stmt(ctx.db,'INSERT INTO staff VALUES(?,?)',email,role))];
}

export async function saveConfig(ctx,data) {
  const {user,db}=ctx;
  check(user.role!=='courier',403,'FORBIDDEN');
  const current=await config(ctx);
  changed(current.version===data.version);
  const settings=data.settings??current.settings, menu=data.menu??current.menu;
  const at=ctx.now(), version=current.version+1;
  validateSettings(settings);
  const known=new Set((await rows(db,'SELECT url FROM media')).map(m=>m.url));
  validateMenu(menu,known);
  // Keep the last published asset while a new KV key is propagating.
  // Derive every mapping from stored values, never from an admin form.
  if(data.menu){
    const previous={};
    for(const group of ['products','categories']){
      const old=new Map(current.menu[group].map(item=>[item.id,item]));
      for(const row of menu[group])for(const field of ['photo','detail','banner']){
        const key=row[field],prior=old.get(row.id)?.[field];
        if(!key||!known.has(key))continue;
        const fallback=prior!==key?prior:current.menu._previous?.[key];
        if(fallback && fallback!==key && known.has(fallback))previous[key]=fallback;
      }
    }
    delete menu._previous;
    if(Object.keys(previous).length)menu._previous=previous;
  }
  if(user.role==='kitchen') {
    check(!data.users,403,'FORBIDDEN');
    kitchenChanges(current,settings,menu);
  }
  const ops=[];
  if(ctx.env.MODE==='production'&&missingLaunchData(settings).length)
    ops.push(stmt(db,'UPDATE store_control SET enabled=0 WHERE id=1 AND enabled=1'));
  if(data.users) ops.push(...await staffStatements(ctx,data.users));
  if(!same(current.settings.terms,settings.terms)&&settings.termsVersion===current.settings.termsVersion)
    settings.termsVersion='v'+version;
  if(settings.termsVersion!==current.settings.termsVersion) {
    check(!await first(db,'SELECT 1 FROM terms_versions WHERE version=?',settings.termsVersion),409,'CONFLICT');
    ops.push(stmt(db,'INSERT INTO terms_versions VALUES(?,?,?)',settings.termsVersion,canonical(settings.terms),at));
  }
  if(!same(current.settings.privacy,settings.privacy)||!same(current.settings.business,settings.business))
    ops.push(stmt(db,'INSERT INTO policy_versions VALUES(?,?,?)',version,canonical({privacy:settings.privacy,business:settings.business}),at));
  const settingsDiff=Object.keys(settings).filter(k=>!same(current.settings[k],settings[k]));
  if(!same(menu,current.menu))settingsDiff.push('menu');
  if(data.users)settingsDiff.push('staff');
  try {
    await db.batch([
      // A stale write must fail the SQL statement, not just affect zero rows.
      stmt(db,'UPDATE configuration SET settings=?,version=CASE WHEN version=? THEN version+1 ELSE 0 END WHERE id=1',
        settingsWithoutSchedule(settings),current.version),
      stmt(db,'UPDATE schedule SET hours=?,exceptions=? WHERE id=1',JSON.stringify(settings.hours),JSON.stringify(settings.exceptions)),
      stmt(db,'UPDATE menu SET document=? WHERE id=1',JSON.stringify(menu)),
      ...ops, event(db,at,user.email,'configure',null,null,settingsDiff.join(', '))
    ]);
  } catch(err) {
    changed((await config(ctx)).version===current.version);
    throw err;
  }
  return {version,termsVersion:settings.termsVersion};
}
