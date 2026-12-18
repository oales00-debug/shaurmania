import {check,first,rows,stmt,event,bytes,normalizeEmail} from './core.mjs';

const cookieName='__Host-shaur-device';
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const readable=id=>id.match(/.{4}/g).join(' ');
const cookie=(value,ttl)=>cookieName+'='+value+'; Path=/; Max-Age='+ttl+'; HttpOnly; Secure; SameSite=Lax';
const encoder=new TextEncoder();
const hex=u=>Array.from(u,b=>b.toString(16).padStart(2,'0')).join('');
export async function device(request) {
  const match=(request.headers.get('Cookie')||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(cookieName+'='));
  const current=match.length===1 && match[0].slice(cookieName.length+1);
  const known=/^[0-9a-f]{64}$/.test(current);
  const token=known?current:hex(crypto.getRandomValues(new Uint8Array(32)));
  const digest=await crypto.subtle.digest('SHA-256',encoder.encode('shaurmania/test-device/v1/'+token));
  return {token,id:hex(new Uint8Array(digest)).slice(0,24).toUpperCase(),known};
}
export function html(content,lang='uk',extra={},status=200,team=false){
  return new Response(`<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>SHAURMANIA · ${team?'Команда':'Test'}</title><style>
  *{box-sizing:border-box}body{margin:0;background:#f8f3e8;color:#232720;font:16px/1.53 system-ui,sans-serif;min-height:100svh;display:grid;place-items:center}
  main{width:min(94vw,600px);padding:clamp(20px,5vw,36px);background:#fffdf6;border:1px solid #dfdac9;border-radius:22px;box-shadow:0 12px 45px #3127000c;margin:18px auto}
  header{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-weight:950;letter-spacing:-.03em;font-size:21px}
  header i{font:800 .77rem system-ui;letter-spacing:.1em;background:#f9ba46;padding:4px 11px;border-radius:99px;color:#312100}
  h1{font-size:clamp(24px,5vw,32px);line-height:1.13;letter-spacing:-.036em;margin:28px 0 12px}h2{font-size:19px;margin:22px 0 4px}
  p{margin:10px 0;color:#465044}a{color:#1b513a;font-weight:700;text-decoration-thickness:1px;text-underline-offset:3px}nav{display:flex;gap:14px;flex-wrap:wrap;margin-top:18px;font-size:14px}nav [aria-current]{color:#a0390f}
  code{font:700 clamp(15px,3.8vw,22px)/1.6 ui-monospace,monospace;letter-spacing:.015em;display:block;background:#f6eedb;padding:12px;border-radius:12px;text-align:center;user-select:all;white-space:normal;margin:18px 0}
  footer,small{font-size:13px;color:#596452}footer{margin-top:22px}form{margin:12px 0}
  input,select,button,.action{font:inherit;border:1px solid #ddd7c9;border-radius:10px;padding:12px 15px;display:block;width:100%;margin:7px 0 14px}
  button,.action{text-align:center;background:#174d36;color:white;border:0;text-decoration:none;font-weight:700;cursor:pointer}
  section{margin:16px 0;border-top:1px solid #dfdac9;padding-top:12px;overflow-wrap:anywhere}section button{width:auto;padding:7px 12px;font-size:14px;color:#902f0a;background:#ffe9dd}
  </style></head><body><main><header>SHAURMANIA <i>${team?'ADMIN':'TEST'}</i></header>${content}</main></body></html>`,{status,headers:{
    'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
    'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",...extra}});
}
const messages={
  nl:['Besloten test','Laat de eigenaar deze apparaatcode goedkeuren in het beheerpaneel.','Toegang controleren','Alleen testbestellingen. Er wordt niets betaald of geleverd. Een noodzakelijke cookie herkent deze browser maximaal 30 dagen.'],
  uk:['Закрите тестування','Передай власнику цей код пристрою для підтвердження в адмінпанелі.','Перевірити доступ','Лише тестові замовлення. Оплати та доставки немає. Необхідний файл cookie розпізнає цей браузер до 30 днів.'],
  en:['Private test','Ask the owner to approve this device code in the admin panel.','Check access','Test orders only. No charges or deliveries. An essential cookie identifies this browser for up to 30 days.'],
  fr:['Test privé','Demandez au propriétaire de valider ce code dans le panneau d’administration.','Vérifier l’accès','Commandes de test uniquement. Aucun paiement ni livraison. Un cookie nécessaire reconnaît ce navigateur pendant 30 jours au maximum.']
};
export function promptTeam(d){
  return html(`<nav><a href="/order/?lang=uk">Меню для покупців ↗</a></nav>
    <h1>Вхід для команди</h1><p>Підтвердьте цей браузер у розділі «Доступ» на пристрої власника. Звірте всі 24 символи.</p>
    <code>${readable(d.id)}</code><a class="action" href="/admin/">Перевірити доступ</a>
    <footer>Код прив’язаний до цього браузера. Доступ діє до 30 днів. Для збереження входу потрібні файли cookie.</footer>`,
    'uk',d.known?{}:{'Set-Cookie':cookie(d.token,2592000)},401,true);
}
export function promptDevice(d,url){
  const asked=url.searchParams.get('lang');
  const lang=Object.hasOwn(messages,asked)?asked:url.pathname.startsWith('/admin')?'uk':'nl';
  const [title,how,go,warning]=messages[lang];
  const links=Object.keys(messages).map(key=>'<a href="?lang='+key+'"'+(key===lang?' aria-current="true"':'')+'>'+key.toUpperCase()+'</a>').join('');
  return html(`<nav>${links}</nav><h1>${title}</h1><p>${how}</p><code>${readable(d.id)}</code><a class="action" href="${url.pathname}${Object.hasOwn(messages,asked)?'?lang='+lang:''}">${go}</a><footer>${warning}</footer>`,lang,
    d.known?{}:{'Set-Cookie':cookie(d.token,2592000)},401);
}
export function redirect(path,extra={}){
  return new Response(null,{status:303,headers:{'Cache-Control':'no-store',Location:path,...extra}});
}
export async function identify(db,d,owner){
  if(!d.known)return null;
  const row=await first(db,'SELECT principal FROM test_devices WHERE id=? AND expires>unixepoch()',d.id);
  if(!row)return null;
  if(row.principal==='guest')return {email:'',role:'guest'};
  const email=row.principal==='owner'?normalizeEmail(owner):row.principal;
  return first(db,'SELECT email,role FROM staff WHERE email=?',email);
}
export function throttle(db,d){
  return {async limit({key}){
    const bucket=d.id+':'+key.split(':')[0],minute=Math.floor(Date.now()/60000);
    const v=await first(db,`INSERT INTO test_throttle (id,minute,requests) VALUES(?,?,1)
      ON CONFLICT(id) DO UPDATE SET requests=CASE WHEN minute=excluded.minute THEN requests+1 ELSE 1 END,
      minute=excluded.minute RETURNING requests`,bucket,minute);
    return {success:v.requests<=30};
  }};
}
export async function devices(ctx,d,who){
  const {request,db}=ctx,team=ctx.env.MODE==='production';
  const owner=who.role==='owner', route='/admin/devices/';
  if(request.method==='POST'){
    check(request.headers.get('content-type')?.split(';')[0]==='application/x-www-form-urlencoded',415);
    const data=new URLSearchParams(new TextDecoder().decode(await bytes(request,2048)));
    const action=data.get('action');
    if(action==='signout'){
      await stmt(db,'DELETE FROM test_devices WHERE id=?',d.id).run();
      return redirect('/',{'Set-Cookie':cookie('',0)});
    }
    check(owner,403,'FORBIDDEN');
    const id=(data.get('id')||'').toUpperCase().replace(/[\s-]/g,'');
    if(!/^[A-F0-9]{24}$/.test(id)||id===d.id)return redirect(route+'?state=bad');
    if(action==='revoke'){
      await db.batch([stmt(db,'DELETE FROM test_devices WHERE id=?',id),event(db,Date.now(),who.email,'revoke_device',null,null,id)]);
    }else{
      check(action==='allow' && data.get('confirm')==='yes',400);
      const email=data.get('principal');
      check(!team||email!=='guest',403,'FORBIDDEN');
      const principal=email==='guest'?'guest':normalizeEmail(email);
      const staff=principal!=='guest' && await first(db,'SELECT role FROM staff WHERE email=?',principal);
      check(principal==='guest'||staff,403,'FORBIDDEN');
      const ttl=staff?2592000:604800;
      if(await first(db,'SELECT 1 FROM test_devices WHERE id=? AND expires>unixepoch()',id))return redirect(route+'?state=exists');
      await db.batch([stmt(db,`INSERT INTO test_devices(id,principal,expires) VALUES(?,?,unixepoch()+?)
        ON CONFLICT(id) DO UPDATE SET principal=excluded.principal,created=unixepoch(),expires=excluded.expires
        WHERE expires<=unixepoch()`,id,principal,ttl),event(db,Date.now(),who.email,'allow_device',null,null,id+' '+principal)]);
    }
    return redirect(route+'?state=ok');
  }
  check(request.method==='GET',405);
  const state=new URL(request.url).searchParams.get('state');
  let s='<nav><a href="/">Сайт</a>'+(who.email?'<a href="/admin/">Адмінпанель</a>':'')+'</nav><h1>'+(team?'Доступ до адмінпанелі':'Доступ до тестування')+'</h1>';
  if(owner){
    const people=await rows(db,'SELECT email,role FROM staff ORDER BY email');
    const list=await rows(db,'SELECT * FROM test_devices WHERE expires>unixepoch() ORDER BY created DESC');
    s+=team?'<p>На іншому пристрої відкрийте <a href="/admin/">адмінпанель</a>. Введіть код лише з відомого вам браузера та виберіть роль. Меню для покупців відкривається без коду.</p>':'<p>На іншому пристрої відкрий сайт. Звір 24 символи на екрані та введи їх тут. Підтверджуй лише знайомі пристрої.</p>';
    if(state==='ok')s+='<p role="status">Зміни збережено. На підключеному пристрої онови сторінку.</p>';
    if(state==='bad'||state==='exists')s+='<p role="alert">Перевір код. Для зміни ролі спочатку відклич чинний доступ.</p>';
    s+=`<form method="post" action="${route}"><input type="hidden" name="action" value="allow"><label>Код іншого пристрою<input name="id" autocomplete="off" maxlength="36" required></label>
    <label>Права доступу<select name="principal" required>${team?'<option value="" selected disabled>Виберіть працівника</option>':'<option value="guest">Лише сайт · 7 днів</option>'}${people.map(p=>'<option value="'+escape(p.email)+'">'+escape(p.email)+' · '+({owner:'Власник',courier:'Кур’єр',kitchen:'Кухня'}[p.role])+' · 30 днів</option>').join('')}</select></label>
    <label><input style="display:inline;width:auto" required type="checkbox" name="confirm" value="yes"> Я звірив код і права доступу</label>
    <button>Дозволити доступ</button></form><h2>Підключені пристрої</h2>`;
    for(const x of list){
      const same=x.id===d.id;
      s+=`<section><b>${same?'Цей пристрій · ':''}${escape(x.principal==='owner'?who.email:x.principal==='guest'?'Лише сайт':x.principal)}</b><br><small>${readable(x.id)} · до ${new Date(x.expires*1000).toLocaleDateString('uk-UA',{timeZone:'Europe/Brussels'})}</small>
      ${same?'':'<form method="post" action="'+route+'"><input type="hidden" name="id" value="'+x.id+'"><button name="action" value="revoke">Відкликати доступ</button></form>'}</section>`;
    }
  }else s+='<code>'+readable(d.id)+'</code>';
  s+='<section><p>Після виходу потрібно повторно підтвердити пристрій.</p><form method="post" action="'+route+'"><button name="action" value="signout">Вийти на цьому пристрої</button></form></section>';
  return html(s,'uk',{},200,team);
}
