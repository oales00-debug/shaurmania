import {api,esc as h,money as eur,$,image,notice} from '../common.mjs';
import {localTime,langs,locales} from '../shared.mjs';
import {fields,amount,range,report,csv} from './reports.mjs';
import {geocode} from '../order/addresses.mjs';
const methods={card:'Термінал',qr:'QR',cash:'Готівка'};
const statuses={new:'Нове',accepted:'Прийнято',preparing:'Готується',ready:'Готово',out:'У кур’єра',delivered:'Доставлено',cancelled:'Скасовано',rejected:'Відхилено'};
const next={new:'accepted',accepted:'preparing',preparing:'ready',ready:'out',out:'delivered'};
const pages={orders:'Замовлення',pre:'Замовлення',kitchen:'Кухня',courier:'Доставка',menu:'Меню й фото',stats:'Статистика',settings:'Налаштування'};
const toast={INPUT:'Перевірте дані.',CHANGED:'Інший користувач уже змінив запис. Оновіть сторінку.',FORBIDDEN:'Недостатньо прав.',CONFLICT:'Запис уже змінено. Оновіть сторінку.',SESSION:'Увійдіть знову.',RATE_LIMIT:'Повторіть за хвилину.',UNAVAILABLE:'Сервіс недоступний.'};
const main=$('content'),modal=$('modal');
let db,user,owner,page='orders',working=false,sound,period='day',date='',until='',filters={search:'',day:'',status:'',payment:''};
const btn=(a,t,cl='',attrs='')=>'<button type="button" class="'+cl+'" data-act="'+a+'" '+attrs+'>'+h(t)+'</button>';
const field=(key,label,value='',type='text',extra='')=>'<label>'+h(label)+'<input type="'+type+'" name="'+key+'" value="'+h(value)+'" '+extra+'></label>';
const area=(key,label,value='')=>'<label>'+h(label)+'<textarea name="'+key+'">'+h(value)+'</textarea></label>';
const check=(key,label,v)=>'<label><input type="checkbox" name="'+key+'" '+(v?'checked':'')+'> '+h(label)+'</label>';
const select=(key,label,options,selected='')=>'<label>'+h(label)+'<select name="'+key+'">'+Object.entries(options).map(([v,t])=>'<option value="'+h(v)+'" '+(v===selected?'selected':'')+'>'+h(t)+'</option>').join('')+'</select></label>';
const rows=(pairs)=>pairs.map(([k,v])=>'<div class="row"><span>'+h(k)+'</span><b>'+h(v)+'</b></div>').join('');
const pay=m=>methods[m]||'—';
function note(s='',ok=false){$('notice').className=ok?'ok':'';$('notice').textContent=s}
function showError(e){const str=toast[e.message]||e.message||'Помилка';if(modal.open)$('error').textContent=str;else note(str)}
async function guard(fn){
 if(working)return;
 working=true;
 try{await fn()}catch(e){showError(e)}finally{working=false}
}
function chime(){
 if(!sound)return;
 const tone=sound.createOscillator(),gain=sound.createGain();
 gain.gain.value=.08;tone.connect(gain);gain.connect(sound.destination);
 tone.frequency.value=740;tone.start();tone.stop(sound.currentTime+.35);
}
$('sound').onclick=async()=>{
 if(sound){await sound.close();sound=null}else{sound=new AudioContext();await sound.resume();chime()}
 $('sound').textContent=sound?'Звук увімкнено':'Звук вимкнено';
};
$('dismiss').onclick=()=>modal.close();
function edit(title,html,save,label='Зберегти'){
 $('heading').textContent=title;$('error').textContent='';
 $('form').innerHTML='<form>'+html+'<div class="dialog-actions"><button class="hot">'+h(label)+'</button></div></form>';
 const f=$('form').firstChild;
 f.onsubmit=e=>{e.preventDefault();guard(async()=>{
  await save(Object.fromEntries(new FormData(f)),f);
  modal.close();await refresh();note('Збережено',true)
 })};
 modal.showModal();modal.scrollTop=0;return f;
}
async function refresh(){
 const data=await api('admin/state');
 if(db&&data.orders.some(o=>o.status==='new'&&!db.orders.some(old=>old.id===o.id)))chime();
 db=data;user=data.user;owner=user.role==='owner';
 if(!date)date=until=localTime(db.now).slice(0,10);
 const allowed=owner?Object.keys(pages).filter(k=>k!=='pre'||!db.test):user.role==='kitchen'?['orders','kitchen','menu']:['courier'];
 const title=p=>p==='orders'&&allowed.includes('pre')?'Продажі':pages[p];
 if(!db.test&&owner&&db.preorders&&!document.querySelector('#nav button')&&page==='orders')page='pre';
 if(!allowed.includes(page))page=allowed[0];
 $('who').textContent=!db.test&&user.email==='owner@shaurmania.invalid'?'Власник':user.email+' · '+user.role;
 if(db.devices && !$('devices')){
  const a=document.createElement('a');a.id='devices';a.href='/admin/devices/';a.textContent=owner?'Доступ':'Пристрій';
  a.className='quiet';a.style.cssText='display:inline-block;color:inherit;padding:8px;font-weight:700';
  $('who').after(a);
 }
 $('banner').textContent=db.preorders?'Замовлення':(db.test?'ТЕСТ · Без реальних продажів · ':db.salesEnabled?'Продажі ввімкнено · ':'Приймання замовлень вимкнено · ')+(db.open?'Відчинено':'Зачинено')+' · '+localTime(db.now)+' · Нових: '+db.orders.filter(o=>o.status==='new').length;
 $('nav').innerHTML=allowed.map(p=>btn('page',title(p),page===p?'on':'','data-page="'+p+'"')).join('');
 $('page').textContent=title(page);note();
 if(page==='stats'){while(db.nextCursor){
  const batch=await api('admin/state?before='+encodeURIComponent(db.nextCursor));
  if(batch.nextCursor===db.nextCursor)throw Error('Не вдалося отримати історію');
  db.orders.push(...batch.orders);db.nextCursor=batch.nextCursor;
 }}
 if(page==='pre'){
   const res=await api('admin/preorders');
   db.pre=res.list;db.more=res.more;
 }
 draw();
}
function draw(){
 if(page==='pre'){
   main.innerHTML='<div class="box">Ці записи не враховуються у виторгу. '+(!db.contactDays?btn('pre-toggle',db.preorders?'Зупинити приймання замовлень':'Відкрити приймання замовлень','quiet'):'')+'</div>'+
    (db.pre.length?db.pre.map(o=>'<article class="box"><h3>P-'+o.id+' · '+localTime(o.created)+'</h3>'+preLines(o)+(o.contact?'<p>'+[o.contact.name,o.contact.phone,o.contact.address,o.contact.extra,pay(o.contact.method)].filter(Boolean).map(h).join('<br>')+'</p><a target="_blank" rel="noopener noreferrer" href="https://maps.google.com/?q='+encodeURIComponent(o.contact.lat+','+o.contact.lng)+'">Google Maps ↗</a>':'')+preAlert(o)+btn('pre-print','Друк','hot','data-num="'+o.id+'"')+'</article>').join(''):'<p>Замовлень ще немає.</p>')+
    (db.more?btn('pre-more','Показати ще'):'');
   return;
 }
 if(page==='stats')return stats();
 if(page==='menu')return menuPage();
 if(page==='settings')return settingsPage();
 const opts={'':'Усі статуси',...statuses};
 main.innerHTML=(page==='kitchen'?'<div class="box actions">'+btn('pause','Пауза 15 хв','quiet','data-min="15"')+btn('pause','30 хв','quiet','data-min="30"')+btn('pause','60 хв','quiet','data-min="60"')+btn('stop','Зачинити','warn')+btn('resume','За графіком','hot')+btn('eta','Час доставки · '+(db.settings.eta||'—'))+'</div>':'')+
 '<form class="grid filters">'+field('search','Номер замовлення',filters.search,'search')+field('day','Дата',filters.day,'date')+select('status','Стан',opts,filters.status)+select('payment','Розрахунок',{'':'Усі',yes:'Оплачено',no:'Очікує оплати'},filters.payment)+'</form><div class="grid" id="list"></div>'+(db.nextCursor?btn('more','Показати старіші'):'');
 const f=main.querySelector('form');f.onsubmit=e=>e.preventDefault();
 f.oninput=()=>{filters=Object.fromEntries(new FormData(f));drawList()};
 drawList()
}
function drawList(){
 if(db.preorders&&owner&&page==='orders'&&!$('jump-pre')){
   const jump=document.createElement('button');jump.id='jump-pre';jump.className='hot';jump.textContent='Переглянути замовлення';jump.onclick=()=>guard(async()=>{page='pre';await refresh()});main.prepend(jump)
 }
 const match=db.orders.filter(o=>(page!=='kitchen'||['new','accepted','preparing','ready'].includes(o.status))&&(page!=='courier'||['ready','out'].includes(o.status))&&o.id.toLowerCase().includes(filters.search.toLowerCase())&&(!filters.day||localTime(o.createdAt).startsWith(filters.day))&&(!filters.status||filters.status===o.status)&&(!filters.payment||!!o.paidAt===(filters.payment==='yes')));
 $('list').innerHTML=match.map(card).join('')||'<p class="muted">Замовлень за цим фільтром немає.</p>'
}
function card(o){
 const active=!!next[o.status],driver=owner||user.role==='courier',cook=owner||user.role==='kitchen';
 const assigned=!!o.courier&&['ready','out'].includes(o.status);
 const a=[];
 if(active&&((cook&&['new','accepted','preparing'].includes(o.status))||(driver&&assigned&&(o.status==='ready'||o.paidAt))))a.push(btn('next',statuses[next[o.status]],'hot'));
 if(cook&&(o.status==='ready'||owner&&o.status==='out'))a.push(btn('assign',o.courier?'Змінити кур’єра':'Призначити'));
 if(driver&&assigned&&!o.paidAt)a.push(btn('pay','Отримати '+eur(o.total),'hot'));
 if(cook)a.push(btn('kitchen',(o.prints?.kitchen?'Копія':'Друк')+' · кухня','quiet'));
 if(driver&&assigned)a.push(btn('courier',(o.prints?.courier?'Копія':'Друк')+' · кур’єр','quiet'));
 if(cook&&active&&!o.paidAt)a.push(btn('cancel',o.status==='new'?'Відхилити':'Скасувати','warn'));
 if(owner&&o.paidAt)a.push(btn('correct','Змінити метод','quiet'),btn('refund','Внести повернення','warn'));
 if(owner&&['failed','review'].includes(o.notification))a.push(btn('retry','Повторити Telegram','warn'));
 if(owner&&o.phone&&!active)a.push(btn('redact','Знеособити','warn'));
 if(owner&&o.phone&&active)a.push(btn('contact','Уточнити контакт','quiet'));
 if(owner&&o.phone)a.push(btn('export','Копія даних клієнта','quiet'));
 const contact=o.phone?'<p>'+h(o.name)+' · <a href="tel:'+h(o.phone)+'">'+h(o.phone)+'</a><br>'+h(o.address)+'<br>'+h(o.extra)+'</p><a target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(o.point.join(','))+'">Маршрут ↗</a>':'';
 return '<article class="'+o.status+'" data-id="'+h(o.id)+'"><div class="between"><b>№ '+h(o.id)+'</b><span class="tag">'+h(statuses[o.status])+'</span></div><small>'+localTime(o.createdAt)+(active?' · '+Math.max(0,Math.floor((db.now-o.createdAt)/60000))+' хв':'')+'</small>'+
 rows(o.lines.map(x=>[x.qty+' × '+x.text.uk.name,eur(x.qty*x.price)]))+rows([['Доставка',eur(o.delivery)],['Разом',eur(o.total)]])+
 '<p>'+(o.paidAt?'Оплачено · ':'Очікує · ')+pay(o.paidMethod||o.method)+(o.refunded?' · Повернено '+eur(o.refunded):'')+'</p>'+
 contact+'<p class="muted">'+h(o.courier||'')+' · Telegram '+h(o.notification||'—')+'</p><div class="actions">'+a.join('')+'</div><details><summary>Історія</summary>'+rows((o.events||[]).map(e=>[localTime(e.at),[e.actor,e.action,e.status,e.reason].filter(Boolean).join(' · ')]))+'</details></article>'
}
function preAlert(o){
 const labels={missing:'не надсилалось',pending:'у черзі',sending:'надсилається',sent:'надіслано',failed:'відхилено',review:'перевірте чат'};
 return '<p>Telegram · '+h(labels[o.alert]||'—')+'</p>'+(['missing','failed','review'].includes(o.alert)?btn('pre-send',o.alert==='missing'?'Надіслати в Telegram':'Повторити Telegram','quiet','data-num="'+o.id+'"'):'');
}
function preLines(o){
 return o.lines.map(x=>'<p>'+x.qty+' × '+h(x.name)+' · '+eur(x.qty*x.price)+'</p>').join('')+'<p>Доставка · '+eur(o.delivery)+'</p><p>Разом · '+eur(o.total)+'</p>'
}
function printTicket(o,template,copy){
 const delivery=template==='courier';
 const lines=o.lines.slice().sort((x,y)=>Number(x.category==='drinks')-Number(y.category==='drinks'));
 $('ticket').innerHTML='<b>SHAURMANIA · '+(o.test?'TEST · ':'')+(delivery?'КУР’ЄР':'КУХНЯ')+(copy?' · КОПІЯ':'')+'</b><h2>№ '+h(o.id)+'</h2><p>'+localTime(o.createdAt)+' · '+h(o.eta||'—')+' хв</p>'+
 lines.map((p,i)=>(p.category==='drinks'&&lines[i-1]?.category!=='drinks'?'<b>НАПОЇ</b>':'')+'<p>'+p.qty+' × '+h(p.text.uk.name)+(delivery?' · '+eur(p.price*p.qty):'')+'</p>').join('')+
 (delivery?'<p>'+[o.name,o.phone,o.address,o.extra].map(h).join('\n')+'</p><p>Товари '+eur(o.subtotal)+' · доставка '+eur(o.delivery)+'</p><p>'+pay(o.paidMethod||o.method)+' · '+(o.paidAt?'Оплачено':'Очікує оплати')+'</p><strong>До отримання '+eur(o.paidAt?0:o.total)+'</strong>':'');
 window.addEventListener('afterprint',()=>$('ticket').replaceChildren(),{once:true});
 return document.fonts.ready.then(()=>window.print())
}
const config=changes=>api('admin/config',{version:db.version,...changes});
async function orderAction(a,o){
 const post=body=>api('admin/orders/'+encodeURIComponent(o.id),{version:o.version,...body});
 const reason=field('reason','Причина','','text','required maxlength="160"');
 const method=select('method','Фактично отримано через',methods,o.paidMethod||o.method);
 const title='№ '+o.id;
 if(a==='export')return edit(title,'<p>Передайте файл лише перевіреному заявнику захищеним каналом. Після передачі видаліть локальну копію.</p>'+check('verified','Особу заявника перевірено',false).replace('type="checkbox"','type="checkbox" required'),async v=>{
  const result=await post({action:'export',identityChecked:!!v.verified});
  const link=document.createElement('a');
  link.download='SHAURMANIA-'+o.id+'.json';
  link.href=URL.createObjectURL(new Blob([JSON.stringify(result.customer,null,2)],{type:'application/json'}));
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000)
 },'Завантажити копію');
 if(a==='kitchen'||a==='courier'){
   const res=await post({action:'print',template:a});
   await printTicket(res.order,a,res.copy);return refresh()
 }
 if(a==='next'){
   if(o.status==='new')return edit(title,field('eta','Інтервал доставки (хв)',db.settings.eta,'text','required'),v=>post({action:'status',status:'accepted',eta:v.eta}),'Прийняти');
   await post({action:'status',status:next[o.status]});return refresh()
 }
 if(a==='assign')return edit(title,select('courier','Кур’єр',Object.fromEntries(db.users.filter(u=>['courier','owner'].includes(u.role)).map(u=>[u.email,u.email])),o.courier),v=>post({action:a,...v}));
 if(a==='contact')return edit(title,field('name','Ім’я',o.name)+field('phone','Телефон',o.phone)+field('address','Повна адреса з номером будинку',o.address)+field('extra','Інструкції',o.extra)+reason,async v=>{
  let point=o.point;
  if(v.address!==o.address){
    const result=await geocode('Location',{q:v.address},new AbortController().signal);
    const valid=result.LocationResult.filter(x=>x.Housenumber&&x.Thoroughfarename);
    if(valid.length!==1)throw Error('Уточніть вулицю, номер будинку, індекс і місто');
    const found=valid[0];
    point=[found.Location.Lat_WGS84,found.Location.Lon_WGS84];
    v.address=found.FormattedAddress;
  }
  await post({action:a,...v,point});
 });
 if(a==='pay')return edit(title,method+check('paid','Отримання '+eur(o.total)+' підтверджено продавцем',false).replace('type="checkbox"','type="checkbox" required'),v=>post({action:a,method:v.method}),'Підтвердити оплату');
 const labels={cancel:'Відхилити / скасувати',redact:'Прибрати контактні дані',correct:'Виправити метод',refund:'Зафіксувати вже виконане повернення',retry:'Повторити після перевірки чату'};
 if(labels[a])edit(title,(a==='correct'?method:a==='refund'?field('amount','Сума фактичного повернення (€)','','number','required min=".01" step=".01" max="'+(o.total-o.refunded)/100+'"'):'')+reason,v=>post(a==='cancel'?{action:'status',status:o.status==='new'?'rejected':'cancelled',reason:v.reason}:{action:a,...v,...(a==='refund'?{amount:Math.round(Number(v.amount)*100)}:{})}),labels[a]);
}
function menuPage(){
 let html=owner?'<div class="actions">'+btn('category','Додати категорію')+btn('product','Додати товар','hot')+'</div>':'';
 for(const c of db.menu.categories){
  const key='data-cat="'+h(c.id)+'"';
  html+='<div class="box"><div class="between"><h2>'+h(c.names.uk)+(c.visible===false?' · приховано':'')+'</h2>'+(owner?'<div class="actions">'+btn('category','Редагувати','quiet',key)+btn('up','↑','quiet',key)+btn('down','↓','quiet',key)+'</div>':'')+'</div>';
  for(const p of db.menu.products.filter(p=>p.category===c.id)){
   const attr='data-product="'+h(p.id)+'"';
   html+='<div class="row"><b>'+h(p.text.uk.name)+(p.visible?'':' · приховано')+' · '+eur(p.price)+'</b><div class="actions">'+btn('available',p.available?'В наявності':'Немає',p.available?'hot':'quiet',attr)+(owner?btn('product','Змінити','quiet',attr)+btn('up','↑','quiet',attr)+btn('down','↓','quiet',attr):'')+'</div></div>';
  }
  html+='</div>';
 }
 main.innerHTML=html
}
function uploader(k,title,src){
 return '<fieldset><legend>'+h(title)+'</legend>'+select(k,'Активне фото',Object.fromEntries([['','Початкове'],...db.photos.map((v,i)=>[v,'Фото '+(i+1)+' · '+v.slice(-13)])]),src)+
 '<img class="thumb" alt="" '+(image(src)?'src="'+image(src)+'"':'hidden')+'><input type="file" accept="image/png,image/jpeg,image/webp" data-upload="'+k+'"><div class="crop" hidden><label>Масштаб<input type="range" min="1" max="4" step=".05" value="1"></label><label>По горизонталі<input type="range" min="0" max="100" value="50"></label><label>По вертикалі<input type="range" min="0" max="100" value="50"></label><canvas></canvas><small>Мобільний вигляд</small><br><canvas width="170" height="130"></canvas><p>'+btn('upload','Застосувати кадр','hot')+'</p></div></fieldset>'
}
function bindUploads(f){
 f.querySelectorAll('[data-upload]').forEach(input=>{
   const box=input.closest('fieldset'),sel=box.querySelector('select'),thumb=box.querySelector('img'),crop=box.querySelector('.crop');
   sel.onchange=()=>{thumb.hidden=!sel.value;if(sel.value)thumb.src=sel.value;crop.hidden=true};
   input.onchange=()=>guard(async()=>{
    const file=input.files[0];if(!file)return;
    if(file.size>12582912||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Виберіть JPEG, PNG або WebP до 12 МБ. Для HEIC експортуйте фото в JPEG.');
    const bitmap=await createImageBitmap(file);
    if(bitmap.width*bitmap.height>50000000){bitmap.close();throw Error('Фото надто велике. Зменште його до 50 Мп.')}
    const [canvas,small]=crop.querySelectorAll('canvas'),[zoom,x,y]=crop.querySelectorAll('input');
    const banner=input.dataset.upload==='banner';
    canvas.width=banner?1350:960;canvas.height=banner?900:960;
    crop.hidden=false;
    const paint=()=>{
      const scale=Math.max(canvas.width/bitmap.width,canvas.height/bitmap.height)*Number(zoom.value);
      const w=bitmap.width*scale,d=bitmap.height*scale;
      canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
      small.getContext('2d').clearRect(0,0,small.width,small.height);
      canvas.getContext('2d').drawImage(bitmap,(canvas.width-w)*x.value/100,(canvas.height-d)*y.value/100,w,d);
      const a=Math.max(small.width/canvas.width,small.height/canvas.height);
      small.getContext('2d').drawImage(canvas,(small.width-canvas.width*a)/2,(small.height-canvas.height*a)/2,canvas.width*a,canvas.height*a)
    };
    zoom.oninput=x.oninput=y.oninput=paint;paint();
    crop.querySelector('button').onclick=()=>guard(async()=>{
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.84));
      if(!blob||blob.type!=='image/webp'||blob.size>1048576)throw Error('Зменште фото або змініть браузер для WebP.');
      const res=await fetch('/api/admin/photo',{method:'POST',headers:{'Content-Type':'image/webp'},body:blob});
      const result=await res.json();if(!res.ok||!image(result.url))throw Error('Фото не збережено');
      sel.add(new Option('Нове фото',result.url));sel.value=result.url;
      sel.onchange();bitmap.close();$('error').textContent='Кадр готовий. Збережіть зміни для публікації.'
    });
   })
 })
}
async function menuAction(a,el){
 const menu=structuredClone(db.menu),cat=el.dataset.cat,id=el.dataset.product;
 const groups=menu.categories,items=menu.products;
 const p=items.find(v=>v.id===id),c=groups.find(v=>v.id===cat);
 if(a==='available'){p.available=!p.available;await config({menu});return refresh()}
 if(a==='up'||a==='down'){
   const list=c?groups:items,subset=c?groups:items.filter(v=>v.category===p.category);
   const item=c||p,other=subset[subset.indexOf(item)+(a==='up'?-1:1)];
   if(other){const i=list.indexOf(item),j=list.indexOf(other);[list[i],list[j]]=[other,item];await config({menu});await refresh()}return
 }
 const uid=()=> 'p'+crypto.randomUUID().replaceAll('-','').slice(0,12);
 const visible=check('visible','Показувати на сайті',(c||p)?.visible!==false);
 if(a==='category'){
   const f=edit('Категорія',visible+langs.map(l=>field(l,l.toUpperCase(),c?.names[l],'text','required')).join('')+uploader('photo','Фото категорії',c?.photo),v=>{
    const row={id:cat||uid(),visible:!!v.visible,names:locales(l=>v[l]),photo:v.photo};
    if(c)Object.assign(c,row);else groups.push(row);return config({menu})
   });bindUploads(f);return
 }
 const html=select('category','Категорія',Object.fromEntries(groups.map(v=>[v.id,v.names.uk])),p?.category)+field('price','Ціна з податками (€)',p?p.price/100:'','number','required min=".01" step=".01"')+visible+check('available','В наявності',p?.available!==false)+
 langs.map(l=>'<details '+(l==='uk'?'open':'')+'><summary>'+l.toUpperCase()+'</summary>'+field('name'+l,'Назва',p?.text[l].name,'text','required')+field('portion'+l,'Порція',p?.text[l].portion)+area('desc'+l,'Опис та склад',p?.text[l].description)+area('all'+l,'Алергени',p?.text[l].allergens)+'</details>').join('')+
 uploader('photo','Картка',p?.photo)+uploader('detail','Детальне фото',p?.detail)+uploader('banner','Головне фото',p?.banner);
 const f=edit('Товар',html,v=>{
   const row={id:id||uid(),category:v.category,price:Math.round(Number(v.price)*100),visible:!!v.visible,available:!!v.available,photo:v.photo,banner:v.banner,detail:v.detail,
      text:locales(l=>({name:v['name'+l],portion:v['portion'+l],description:v['desc'+l],allergens:v['all'+l]}))};
   if(p)Object.assign(p,row);else items.push(row);
   return config({menu,settings:{...db.settings,allergensApproved:false}})
 });bindUploads(f);
 f.addEventListener('invalid',e=>{const group=e.target.closest('details');if(group)group.open=true},true);
}
function settingsPage(){
 const s=db.settings;
 const business={controller:'Продавець',kbo:'KBO',address:'Адреса',email:'Email',phone:'Телефон',vat:'BTW',favv:'FAVV'};
 const fieldsPrivacy={retention:'Строки зберігання',storage:'Сховище браузера',providers:'Одержувачі',transfers:'Передачі за межі ЄЕЗ'};
 const days=['Неділя','Понеділок','Вівторок','Середа','Четвер','П’ятниця','Субота'];
 main.innerHTML='<form class="card" id="prefs"><h2>Правила продажу</h2><div class="grid">'+
 ['Мінімум €','Безкоштовно від €','Тариф €'].map((label,i)=>{const k=['min','free','fee'][i];return field(k,label,s[k]/100,'number','min="0" required step=".01"')}).join('')+
 field('eta','Оцінка часу, хв',s.eta)+'</div><p id="quote"></p><h2>Графік · Брюссель</h2>'+
 [1,2,3,4,5,6,0].map(i=>'<div class="actions">'+check('open'+i,days[i],!!s.hours[i])+field('from'+i,'Від',s.hours[i]?.[0]||'14:00','time')+field('to'+i,'До',s.hours[i]?.[1]||'21:30','time')+'</div>').join('')+
 area('exceptions','Винятки. Один рядок на дату у форматі 2026-12-25 16:00 20:00 або лише дата для вихідного',Object.entries(s.exceptions).map(([k,v])=>[k,...(v||[])].join(' ')).join('\n'))+
 '<details><summary>Продавець і дозвіл</summary>'+Object.entries(business).map(([k,v])=>field(k,v,s.business[k])).join('')+check('allergens','Алергени перевірено власником',s.allergensApproved)+'</details><details><summary>Умови й політика приватності</summary>'+
 field('termsVersion','Редакція умов',s.termsVersion)+field('version','Редакція GDPR',s.privacy.version)+field('date','Дата',s.privacy.date,'date')+
 langs.map(l=>'<fieldset><legend>'+l.toUpperCase()+'</legend>'+area('terms'+l,'Умови',s.terms[l])+Object.entries(fieldsPrivacy).map(([k,label])=>area(k+l,label,s.privacy[l][k])).join('')+'</fieldset>').join('')+'</details>'+
 '<details><summary>Ролі та облікові записи команди</summary>'+area('users','Email та роль owner, kitchen або courier в кожному рядку',db.users.map(u=>u.email+' '+u.role).join('\n'))+'</details>'+
 '<button class="hot">Зберегти налаштування</button></form><div class="box"><h2>Перед запуском</h2><p>'+h([!s.allergensApproved&&'Алергени',!s.business.favv&&'FAVV',Object.entries(s.business).some(([k,v])=>!v&&k!=='vat')&&'Реквізити',langs.some(l=>!s.terms[l])&&'Умови',(!s.privacy.date||!s.privacy.version||langs.some(l=>Object.values(s.privacy[l]).some(v=>!v)))&&'GDPR',!s.eta&&'Інтервал доставки'].filter(Boolean).join(' · ')||'Перевірте дані, фото, друк та оплати вручну.')+'</p><a href="/privacy/?lang=uk" target="_blank" rel="noopener">Переглянути політику ↗</a></div><details><summary>Журнал змін</summary>'+rows(db.audit.map(v=>[localTime(v.at),[v.actor,v.action,v.orderId,v.reason].filter(Boolean).join(' · ')]))+'</details>';
 const f=$('prefs');
 if(!db.test&&owner){
   const box=document.createElement('section');
   box.className='card';
   const active=db.salesEnabled;
   box.innerHTML='<h2>'+(active?'Приймання замовлень увімкнено':'Продажі з доставкою вимкнено')+'</h2>'+
    '<p>'+(active?'Замовлення надходять за графіком кухні. Вимкнення не скасує вже прийняті замовлення.':
    'Меню й кошик доступні всім. Кухня не отримує нових замовлень. Зміна графіка не вмикає продажі.')+'</p>'+
    (db.missing.length?'<p><b>Потрібно заповнити</b></p><ul>'+db.missing.map(x=>'<li>'+h(x)+'</li>').join('')+'</ul>':'')+
    '<button type="button" class="hot" '+(!active&&db.missing.length?'disabled':'')+'>'+(active?'Зупинити приймання':'Перейти до запуску')+'</button>';
   f.before(box);
   box.querySelector('button').onclick=()=>{
     const title=active?'Зупинити нові замовлення?':'Увімкнути реальні замовлення?';
     const content=active?'<p>Меню залишиться на сайті. Підтвердьте зупинку оформлення нових замовлень.</p>':
       '<p>Покупці зможуть оформлювати справжні замовлення з оплатою при отриманні за графіком кухні.</p>'+
       field('days','Зберігати контакти після закриття замовлення (днів згідно з політикою)',db.contactDays||'','number','min="1" max="3650" required')+
       check('verified','Підтверджую дані продавця, дозвіл, умови, строки зберігання, алергени та готовність кухні й кур’єра.',false)+
       field('confirm','Для запуску введіть START','','text','autocomplete="off" required pattern="START"');
     const v=db.version;
     const confirmForm=edit(title,content,input=>api('admin/sales',{enabled:!active,version:v,days:Number(input.days),confirm:input.confirm,verified:!!input.verified}),active?'Зупинити приймання':'Увімкнути реальні замовлення');
     if(!active)confirmForm.elements.verified.required=true;
   }
 }
 const preview=document.createElement('details');
 preview.innerHTML='<summary>Попередній перегляд GDPR до збереження</summary>'+select('previewLang','Мова',{nl:'Nederlands',uk:'Українська',en:'English',fr:'Français'},'uk')+'<article></article>';
 f.querySelector('button.hot').before(preview);
 function showDraft(){
  const values=Object.fromEntries(new FormData(f)),l=values.previewLang;
  const info={business:{},privacy:{date:values.date,version:values.version,[l]:{}}};
  for(const k of Object.keys(business))info.business[k]=values[k];
  for(const k of Object.keys(fieldsPrivacy))info.privacy[l][k]=values[k+l];
  preview.querySelector('article').innerHTML=notice(info,l,db)
 }
 preview.ontoggle=showDraft;
 f.addEventListener('input',()=>{if(preview.open)showDraft()});
 f.oninput=()=>{const v=new FormData(f);$('quote').textContent='Попередній перегляд · від '+v.get('min')+' € доставка '+v.get('fee')+' €, від '+v.get('free')+' € безкоштовно.'};f.oninput();
 f.onsubmit=e=>{e.preventDefault();guard(async()=>{
  const v=Object.fromEntries(new FormData(f)),settings=structuredClone(s);
  for(const k of ['min','free','fee'])settings[k]=Math.round(100*Number(v[k]));
  if(settings.min>settings.free)throw Error('Перевірте межу безкоштовної доставки');
  settings.hours=days.map((_,i)=>v['open'+i]?[v['from'+i],v['to'+i]]:null);
  settings.exceptions=Object.fromEntries(v.exceptions.trim().split('\n').filter(Boolean).map(line=>{const [key,...times]=line.trim().split(/\s+/);return [key,times.length?times:null]}));
  settings.eta=v.eta;settings.allergensApproved=!!v.allergens;
  for(const k of Object.keys(business))settings.business[k]=v[k];
  settings.termsVersion=v.termsVersion;settings.privacy.version=v.version;settings.privacy.date=v.date;
  for(const l of langs){settings.terms[l]=v['terms'+l];for(const k of Object.keys(fieldsPrivacy))settings.privacy[l][k]=v[k+l]}
  const users=v.users.trim().split('\n').filter(Boolean).map(line=>{const [email,role]=line.trim().split(/\s+/);return {email,role}});
  await config({settings,users});await refresh();note('Збережено',true);
 })}
}
function stats(){
 const {from,to,prevFrom,prevTo}=range(period,date,until);
 const result=report(db.orders,from,to,db.test),{r,series,top}=result,prior=report(db.orders,prevFrom,prevTo,db.test).r;
 const max=Math.max(1,...series.map(b=>Math.abs(b.net)));
 const printable=(k,v)=>amount(k,v)+(typeof amount(k,v)==='number'?'':' €');
 main.innerHTML='<form class="actions" id="period">'+select('period','Період',{day:'День',week:'Тиждень',month:'Місяць',year:'Рік',custom:'Власний'},period)+field('date','Дата',date,'date','required')+(period==='custom'?field('until','До включно',until,'date','required'):'')+btn('csv','CSV','hot')+'</form><p>'+(db.test?'Лише тести · ':'')+from+' — '+to+'</p>'+
 '<div class="tiles">'+['paid','refunds','net','average'].map(k=>'<div class="stat">'+fields[k]+'<b>'+eur(r[k])+'</b><small>Δ '+eur(r[k]-prior[k])+'</small></div>').join('')+'</div><p class="muted">Δ порівняно з '+prevFrom+' — '+prevTo+'</p>'+
 '<section class="box"><h2>Надходження після повернень</h2><div class="bars">'+(series.map(b=>'<div>'+eur(b.net)+'<i style="height:'+Math.max(2,Math.round(100*Math.abs(b.net)/max))+'px;'+(b.net<0?'background:#cc5221':'')+'"></i>'+b.date+'</div>').join('')||'Немає записів за цей період')+'</div></section>'+
 '<div class="grid"><div class="box scroll"><table><thead><tr><th>Показник</th><th>Період</th><th>Попередній</th></tr></thead><tbody>'+Object.entries(fields).map(([k,v])=>'<tr><td>'+v+'</td><td>'+printable(k,r[k])+'</td><td>'+printable(k,prior[k])+'</td></tr>').join('')+'</tbody></table></div><div class="box"><h2>Продані позиції</h2>'+rows(top.map(x=>[x.name,x.qty]))+'</div></div>';
 const f=$('period');f.onsubmit=e=>e.preventDefault();
 f.onchange=()=>{const v=Object.fromEntries(new FormData(f));period=v.period;date=v.date||date;until=v.until||date;stats()};
 f.querySelector('[data-act=csv]').onclick=()=>{
  const link=document.createElement('a');link.download='shaurmania-'+from+'-'+to+'.csv';link.href=URL.createObjectURL(new Blob([csv(result,from,to)],{type:'text/csv;charset=utf-8'}));link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
 };
}
$('sync').onclick=()=>guard(refresh);
$('nav').onclick=e=>{const el=e.target.closest('button');if(el)guard(async()=>{page=el.dataset.page;filters={search:'',day:'',status:'',payment:''};await refresh()})};
main.onclick=e=>{
 const b=e.target.closest('[data-act]');if(!b)return;
 const a=b.dataset.act;
 guard(async()=>{
  if(a==='pre-toggle'){await api('admin/preorders',{active:!db.preorders});return refresh()}
  if(a==='pre-more'){
   const res=await api('admin/preorders?before='+db.pre.at(-1).id);db.pre.push(...res.list);db.more=res.more;return draw()
  }
  if(a==='pre-send'){
   const o=db.pre.find(x=>x.id===Number(b.dataset.num));
   if(o.alert==='review'&&!confirm('Telegram міг уже прийняти повідомлення. Перевірили чат і хочете повторити?'))return;
   await api('admin/preorders',{notifyId:o.id,previous:o.alert});return refresh()
  }
  if(a==='pre-print'){
   const o=db.pre.find(x=>x.id===Number(b.dataset.num));
   $('ticket').innerHTML='<b>SHAURMANIA</b><h2>P-'+o.id+'</h2><p>'+localTime(o.created)+'</p>'+(o.contact?.method?'<p>'+pay(o.contact.method)+'</p>':'')+preLines(o);
   window.addEventListener('afterprint',()=>$('ticket').replaceChildren(),{once:true});
   await document.fonts.ready;return window.print()
  }
  if(a==='csv')return;
  if(a==='more'){
   const result=await api('admin/state?before='+encodeURIComponent(db.nextCursor));
   db.orders.push(...result.orders);db.nextCursor=result.nextCursor;return draw()
  }
  if(page==='menu')return menuAction(a,b);
  if(a==='eta')return edit('Час доставки',field('eta','Орієнтовний інтервал у хвилинах',db.settings.eta),v=>config({settings:{...db.settings,eta:v.eta}}));
  if(['pause','resume','stop'].includes(a)){
    await config({settings:{...db.settings,closed:a==='stop',pauseUntil:a==='pause'?db.now+Number(b.dataset.min)*60000:0}});return refresh()
  }
  const id=b.closest('[data-id]')?.dataset.id;
  if(id)return orderAction(a,db.orders.find(o=>o.id===id))
 })
};
if(/^#[A-F0-9]{12}$/.test(location.hash))filters.search=location.hash.slice(1);
if(location.hash==='#pre')page='pre';
await guard(refresh);
setInterval(()=>{
 if(db&&!document.hidden&&!modal.open&&!main.querySelector('form:focus-within')&&['orders','kitchen','courier','pre'].includes(page)&&db.orders.length<=50)guard(refresh)
},20000);
