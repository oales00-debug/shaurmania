import {center,boundary,serves,distance,products as oldIds} from './data.mjs';
import {menu as copy} from './menu.mjs';
import {labels,icon} from './ui.mjs';
import {addressSearch,geocode,suggestion} from './addresses.mjs';
import {quote,totals,isOpen,localTime,initialMenu} from '../shared.mjs';
import {tgNotice,api,bootstrap,lang as l,changeLanguage,tr,$,esc,privacyLink,legalText,details,termsText,accept,placeOrder,stateLabels,opening,unavailable,allergensPending,image,money as price} from '../common.mjs';

const data=await bootstrap(),{settings:s,menu,version}=data,t=labels(l),m=copy[l];
const groups=menu.categories.filter(c=>c.visible!==false);
const entries=groups.flatMap(g=>menu.products.filter(p=>p.visible&&p.category===g.id));
const products=entries.map(p=>p.id),prices=entries.map(p=>p.price);
const titles=entries.map(p=>esc(p.text[l].name));
const categories=entries.map(p=>groups.findIndex(g=>g.id===p.category)+1);
const msg={
 delivery:tr('Bezorging|Доставка|Delivery|Livraison'),total:tr('Te betalen|До сплати|Total due|Total à payer'),
 below:tr('Nog nodig voor het minimum|До мінімуму бракує|Add to reach minimum|Manque pour le minimum'),
 left:tr('Nog voor gratis bezorging|До безкоштовної доставки|More for free delivery|Reste pour la livraison gratuite'),
 free:tr('Gratis bezorging|Доставка безкоштовна|Free delivery|Livraison gratuite'),
 sold:tr('Uitverkocht|Немає в наявності|Sold out|Épuisé'),
 card:tr('Kaart via terminal|Картка через термінал|Card terminal|Carte sur terminal'),
 cash:tr('Contant bij levering|Готівка при отриманні|Cash on delivery|Espèces à la livraison'),
 qr:tr('Overschrijving via QR|Переказ за QR-кодом|QR bank transfer|Virement par QR code'),
 comment:tr('Opmerking bij bestelling (optioneel)|Коментар до замовлення (необов’язково)|Order note (optional)|Commentaire de commande (facultatif)'),
 commentHint:tr('Bijv. zonder ui, niet pikant|Наприклад, без цибулі, не гостра|E.g. no onion, not spicy|Ex. sans oignon, non épicé'),
 tender:tr('Wisselgeld voor welk bedrag? (optioneel)|З якої суми потрібна решта? (необов’язково)|Change for what amount? (optional)|Monnaie sur quel montant ? (facultatif)'),
 change:tr('Wisselgeld|Решта|Change|Monnaie'),
 method:tr('Betalen bij levering|Оплата при отриманні|Pay on delivery|Paiement à la livraison'),
 eta:tr('Verwachte bezorgtijd|Очікуваний час доставки|Estimated delivery time|Délai estimé'),
 changed:tr('Je mandje of de voorwaarden zijn gewijzigd. Controleer ze opnieuw.|Кошик або умови змінено. Перевірте ще раз.|Basket or terms changed. Please review.|Panier ou conditions modifiés. Vérifiez à nouveau.'),
 retry:tr('Status controleren|Перевірити статус|Check status|Vérifier le statut'),
 network:tr('Geen bevestiging. Controleer de status voor je opnieuw probeert.|Немає підтвердження. Перевірте статус перед повтором.|No confirmation. Check status before trying again.|Sans confirmation. Vérifiez le statut avant de réessayer.'),
 limit:tr('Wacht een minuut en probeer opnieuw.|Зачекайте хвилину й повторіть.|Wait a minute and retry.|Réessayez dans une minute.'),
 invalid:tr('Controleer je gegevens.|Перевірте правильність даних.|Check your details.|Vérifiez vos données.'),
 download:tr('Bewaar een kopie|Завантажити копію|Save a copy|Enregistrer une copie'),
 paid:tr('Betaald|Оплачено|Paid|Payé')
};
const dialog=$('modal'),body=$('body');
let category=0,selected=null,map,active,contacts={},pending=false,timer;
const read=(st,k)=>{try{return JSON.parse(st.getItem(k))}catch{return null}};
const saved=read(localStorage,'shaurmania.cart')||{};
const qty=entries.map(p=>{
 const n=Array.isArray(saved)?saved[oldIds.indexOf(p.id)]:saved[p.id];
 return p.available&&Number.isInteger(n)&&n>=0&&n<=99?n:0
});
let cartChanged=Object.keys(saved).some(k=>saved[k]>0&&!qty[products.indexOf(Array.isArray(saved)?oldIds[k]:k)]);
const oldPrices=read(localStorage,'sm.prices')||{};
const differences=entries.flatMap((p,i)=>qty[i]&&Number.isInteger(oldPrices[p.id])&&oldPrices[p.id]!==p.price?
 [titles[i]+' · '+price(oldPrices[p.id])+' → '+price(p.price)]:[]);
cartChanged ||= differences.length>0;
selected=read(sessionStorage,'sm.location');
if(!selected||!Array.isArray(selected.point)||!serves(selected.point)||typeof selected.address!=='string')selected=null;
document.title='SHAURMANIA · '+t.first+' '+t.second+' · '+t.city;
$('language').value=l;$('locale').textContent=l==='uk'?'UA':l.toUpperCase();
$('language').onchange=e=>changeLanguage(e.target.value);
document.querySelectorAll('[data-t]').forEach(el=>el.textContent=t[el.dataset.t]);
document.querySelectorAll('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon));
$('place').textContent=selected?.address.split(',')[0]||t.city;
const footerLink=document.querySelector('footer a');
if(data.test)footerLink.href='/?lang='+l;
else{
 document.querySelector('.brand').href='/order/?lang='+l;
 footerLink.href='#categories';
 footerLink.textContent=tr('Naar het menu ↑|До меню ↑|Back to menu ↑|Retour au menu ↑');
}
$('categories').innerHTML=[null,...groups].map((g,i)=>'<button class="pill" data-cat="'+i+'">'+(image(g?.photo)?'<img alt="" src="'+image(g.photo)+'">':icon(i>4?0:i))+esc(g?g.names[l]:t.all)+'</button>').join('');
$('categories').onclick=e=>{const b=e.target.closest('button');if(b){category=+b.dataset.cat;render()}};
for(const [i,id] of ['classic','double'].entries()){
 const p=entries.find(x=>x.id===id),img=document.querySelectorAll('.art img')[i];
 if(!p)img.hidden=true;
 else if(image(p.banner)){img.dataset.fallback=img.src;img.src=p.banner}
}
function photo(i,big=false){
 const p=entries[i],src=(big&&image(p.detail))||image(p.photo);
 const standard=oldIds.includes(p.id)&&!['water','tea','cola'].includes(p.id);
 const alt=standard?'assets/'+p.id+'.webp':'assets/wrap.svg';
 return '<div class="photo '+(src?'override':standard||oldIds.includes(p.id)?p.id:'')+'">'+
 (!src&&!standard&&p.category==='drinks'?'<div class="cup">SHAUR<br>MANIA</div>':'<img alt="" data-fallback="'+alt+'" src="'+(src||alt)+'">')+'</div>';
}
function stepper(i){
 if(!entries[i].available)return '<small>'+msg.sold+'</small>';
 const btn=(k,label)=>'<button data-'+k+'="'+i+'" aria-label="'+label+' '+titles[i]+'"'+(k==='plus'&&qty[i]>=99?' disabled':'')+'>'+icon(k)+'</button>';
 return '<div class="step">'+(qty[i]?btn('minus',t.remove)+'<b>'+qty[i]+'</b>':'')+btn('plus',t.add)+'</div>';
}
function render(){
 $('count').textContent=qty.reduce((a,b)=>a+b,0);
 [...$('categories').children].forEach((el,i)=>el.setAttribute('aria-pressed',category===i));
 $('products').innerHTML=entries.map((p,i)=>category&&categories[i]!==category?'':'<article><button data-show="'+i+'">'+photo(i)+'<h3>'+titles[i]+'</h3><p>'+esc([p.text[l].portion,p.text[l].description].filter(Boolean).join(' · '))+'</p></button><div class="bottom"><strong>'+price(prices[i])+'</strong>'+stepper(i)+'</div></article>').join('');
}
function cleanup(){clearTimeout(timer);active?.abort();map?.remove();map=null}
function show(title,html){
 cleanup();$('title').textContent=title;body.innerHTML=html;if(!dialog.open)dialog.showModal();dialog.scrollTop=0;
}
function close(){if(!pending)dialog.close()}
$('close').onclick=close;
dialog.oncancel=e=>{if(pending)e.preventDefault()};
dialog.onclose=cleanup;
const items=()=>qty.flatMap((n,i)=>n?[{id:products[i],qty:n}]:[]);
const bill=()=>items().length?quote(items(),menu,s):totals(0,s);
const canOrder=()=>data.preorders?bill().eligible:data.salesEnabled!==false&&!data.offline&&bill().eligible&&isOpen(s,Date.now()+data.offset);
function change(i,n){
 if(!entries[i].available)return;
 if(data.preorders&&read(localStorage,"sm.preorder.v2")?.id)localStorage.removeItem("sm.preorder.v2");
 qty[i]=Math.max(0,Math.min(qty[i]+n,99));
 localStorage.setItem('shaurmania.cart',JSON.stringify(Object.fromEntries(items().map(x=>[x.id,x.qty]))));
 localStorage.setItem('sm.prices',JSON.stringify(Object.fromEntries(items().map(x=>[x.id,entries.find(p=>p.id===x.id).price]))));render();
}
function costs(){
 const b=bill(),line=(label,value)=>'<div class="sum">'+label+'<strong>'+value+'</strong></div>';
 return line(t.total,price(b.subtotal))+(b.eligible?line(msg.delivery,b.delivery?price(b.delivery):msg.free)+line(msg.total,price(b.total)):'')+
 '<p class="muted" role="status">'+(!b.eligible?msg.below+' '+price(s.min-b.subtotal):b.delivery?msg.left+' '+price(s.free-b.subtotal):'')+'</p>'+
 (!canOrder()&&data.salesEnabled!==false&&b.eligible?'<p>'+esc(opening(data))+'</p>':'');
}
const summary=edit=>qty.map((n,i)=>n?'<div class="line">'+(edit?photo(i):'')+'<b>'+(edit?'':n+' × ')+titles[i]+'</b>'+(edit?stepper(i):'')+'<strong>'+price(prices[i]*n)+'</strong></div>':'').join('')+costs();
async function previewOrder(order){
 const total=order.total,lines=order.items,key='sm.preorder.v2',signature=JSON.stringify([version,lines,total]);
 const submit=$('buy');
 pending=true;submit.disabled=true;
   try{
    await locked(async()=>{
      let saved=read(localStorage,key);
      if(saved?.signature!==signature){
        saved={signature,token:crypto.randomUUID()};
        localStorage.setItem(key,JSON.stringify(saved));
      }
      const result=await api('preorders',{...order,confirmed:true},{'Idempotency-Key':saved.token});
      localStorage.removeItem('shaurmania.cart');localStorage.removeItem('sm.prices');qty.fill(0);contacts={};selected=null;sessionStorage.removeItem('sm.location');$('place').textContent=t.city;render();
      localStorage.setItem(key,JSON.stringify({...saved,id:result.id}));
      show(tr('Bestelling|Замовлення|Order|Commande')+' · P-'+result.id,'<p>'+esc(tr('Bedankt!|Дякуємо!|Thank you!|Merci !'))+' · '+price(total)+'</p><button class="action" id="pre-done">'+esc(tr('Naar het menu|До меню|Back to menu|Retour au menu'))+'</button>');
      $('pre-done').onclick=()=>close();
    });
   }catch(e){
     if(e.status===409){location.reload();return}
     $('errors').textContent=e.status===429?msg.limit:e.status===422?msg.invalid:t.error;submit.disabled=false;
   }finally{pending=false}
}
function cart(added=false){
 const drinks=added?entries.map((p,i)=>p.category==='drinks'&&p.available?'<div class="drink-option">'+photo(i)+'<div><b>'+titles[i]+'</b><span>'+price(p.price)+'</span></div>'+stepper(i)+'</div>':'').join(''):'';
 const warn=cartChanged?'<p class="no">'+[msg.changed,...differences].join('<br>')+'</p>':'';
 show(added?t.added:t.cart,warn+(items().length?summary(true)+'<button class="action" id="next" '+(canOrder()?'':'disabled')+'>'+(data.preorders?t.next+icon("arrow"):data.salesEnabled===false?esc(opening(data)):t.next+icon('arrow'))+'</button>':'<p>'+t.empty+'</p>')+'<button class="back" id="continue">'+t.keepShopping+'</button>'+(drinks?'<section class="drink-options"><h3>'+t.addDrink+'</h3>'+drinks+'</section>':''));
 if($('next'))$('next').onclick=async()=>{
   if(data.preorders)return delivery(true);
   const next=$('next');next.disabled=true;
   try{
    const fresh=await api('quote',{items:items()});
    if(!next.isConnected)return;
    if(fresh.version!==version||fresh.total!==bill().total||!fresh.open){
      show(msg.changed,'<button id="refresh" class="action">'+t.cart+'</button>');
      $('refresh').onclick=()=>{location.hash='cart';location.reload()};return;
    }
    delivery(true);
   }catch(e){
    if(!next.isConnected)return;
    if(e.status===409||e.status===401){location.hash='cart';location.reload();return}
    next.disabled=false;next.textContent=e.status===429?msg.limit:t.error;
   }
 };
 $('continue').onclick=close;
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||pending)return;
 const {show:idx,plus,minus}=b.dataset;
 if(idx!=null){
   const i=+idx,p=entries[i],txt=p.text[l];
   show(txt.name,photo(i,true)+'<p>'+esc([txt.portion,txt.description].filter(Boolean).join(' · '))+'</p>'+(data.salesEnabled===false?'<p class="muted">'+esc(allergensPending)+'</p>':txt.allergens?'<p class="muted">'+esc(m.allergens+': '+txt.allergens)+'<br>'+esc(m.note)+'</p>':'')+'<button class="action" id="add">'+(p.available?t.add+' · '+price(p.price):msg.sold)+'</button>');
   $('add').disabled=!p.available||qty[i]>=99;
   $('add').onclick=()=>{change(i,1);cart(p.category==='wraps')};
 }
 if(plus!=null||minus!=null){
   const i=+(plus??minus),pos=dialog.scrollTop,added=!dialog.open&&plus!=null;
   change(i,plus!=null?1:-1);
   if(added||dialog.open){cart(added&&entries[i].category==='wraps'||!!b.closest('.drink-option'));dialog.scrollTop=pos}
 }
});
$('cart').onclick=()=>cart();
$('zone').onclick=$('city').onclick=()=>delivery(false);
function delivery(checkout){
 show(checkout?t.address:t.zone,`
  <p>${t.range}</p>${privacyLink}
  <form id="lookup">
   <input id="query" type="search" role="combobox" aria-label="${t.address}"
    aria-autocomplete="list" aria-controls="options" aria-expanded="false" aria-describedby="address-note"
    placeholder="Grote Markt 1" maxlength="140" autocomplete="off" spellcheck="false" required>
   <button class="dark pill">${t.search}</button>
   <div id="options" role="listbox" aria-label="${t.address}" hidden></div>
  </form>
  <div id="address-note" role="status"></div>
  <div id="map"></div><p role="status" id="status"></p>
  <button class="action" id="use" disabled>${checkout?t.next:t.use}</button>
  ${checkout?'<button class="back" id="back">'+t.back+'</button>':''}`);
 const status=$('status'),query=$('query'),use=$('use');
 let candidate=null,marker;
 active=new AbortController();
 const signal=active.signal;
 let request=0;
 const search=addressSearch({form:$('lookup'),input:query,list:$('options'),note:$('address-note'),
  signal,t,reset,lookup,choose});
 if(window.L){map=L.map('map',{zoomSnap:0.25}).fitBounds([[51.173,4.323],[51.269,4.508]]);
 L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://osm.org/copyright">OpenStreetMap</a> · © <a href="https://www.arcgis.com/home/item.html?id=8a36fae23d574f9ba0c26ba16747da0e">Stad Antwerpen</a>'}).addTo(map);
 const style={interactive:false,color:'#078041',fillOpacity:0.13,weight:2};
 L.circle(center,{...style,radius:5000}).addTo(map);
 L.polygon(boundary,style).addTo(map)}else $('map').hidden=true;
 function report(msg,ok){status.textContent=msg;status.className=ok==null?'':ok?'yes':'no'}
 function reset(){
  request++;use.disabled=true;candidate=null;search.dismiss();
  marker?.remove();report(t.hint);
 }
 function mark(point){
  marker?.remove();
  if(!map)return;
  marker=L.circleMarker(point,{radius:9,color:'white',fillColor:serves(point)?'#008540':'#ea402d',fillOpacity:1,interactive:false}).addTo(map);
 }
 function choose(item){
  reset();query.value=item.address;query.blur();mark(item.point);
  map?.setView(item.point,16,{animate:false});
  const ok=serves(item.point);
  report((ok?t.yes:t.no)+' · '+item.address,ok);
  if(ok){candidate=item;use.disabled=false}
 }
 if(data.test){
   const test=document.createElement('button');test.className='back';test.textContent='TEST · Grote Markt 1, 2000 Antwerpen';
   test.onclick=()=>choose({address:'Grote Markt 1, 2000 Antwerpen',point:[51.2211,4.3997]});
   $('lookup').before(test);
 }
 if(selected)choose(selected);else reset();
 async function lookup(point){
  reset();const token=request;
  if(point){
   query.value='';mark(point);
   if(!serves(point)){report(t.no,false);return}
   report(t.yes+' …',true);
  }else report('…');
  try{
   const q=search.text();
   if(!point&&!q){report(t.missing,false);return}
   const data=await geocode('Location',point?{latlon:point.join(',')}:{q},signal);
   if(signal.aborted||token!==request)return;
   const results=data.LocationResult.filter(r=>r.Housenumber&&r.Thoroughfarename).map(r=>({address:r.FormattedAddress,point:[r.Location.Lat_WGS84,r.Location.Lon_WGS84]})).filter(r=>!point||distance(r.point,point)<90);
   if(!results.length){report((point?t.yes+'. ':'')+t.missing);return}
   if(results.length===1||point){choose(results[0]);return}
   report(t.hint);
   search.present(results.slice(0,6).map(item=>({...suggestion(item.address),...item})));
   query.focus();
  }catch{if(!signal.aborted&&token===request)report(t.error,false)}
 }
 map?.on('click',({latlng})=>lookup([latlng.lat,latlng.lng]));
 use.onclick=()=>{
  if(!candidate)return;
  selected={address:candidate.address,point:candidate.point};sessionStorage.setItem('sm.location',JSON.stringify(selected));
  $('place').textContent=selected.address.split(',')[0];
  if(checkout)review();else close();
 };
 if(checkout)$('back').onclick=cart;
}
const idkey='sm.checkout.v1';
function current(){
 const c=read(localStorage,idkey);
 if(!c||Date.now()-c.created>86400000)return null;
 return c;
}
function persist(c){localStorage.setItem(idkey,JSON.stringify(c))}
function locked(fn){return navigator.locks?navigator.locks.request(idkey,fn):fn()}
let reviewKey;
function review(){
 const b=bill();
 if(!canOrder())return cart();
 const select='<label>'+msg.method+'<select name="method" required><option value="">—</option><option value="card">'+msg.card+'</option><option value="qr">'+msg.qr+'</option><option value="cash">'+msg.cash+'</option></select></label>';
 const eta=data.preorders?'':s.eta?msg.eta+' · '+esc(s.eta)+' min':tr('De keuken bevestigt de bezorgtijd|Час доставки підтвердить кухня|Delivery time to be confirmed by the kitchen|Délai confirmé par la cuisine');
 show(t.check,summary(false)+'<div class="line"><b>'+esc(selected.address)+'</b><button id="edit">'+t.edit+'</button></div>'+(eta?'<p>'+eta+'</p>':'')+
 (data.test?'<p class="business-note">'+legalText[3]+'</p>':'')+privacyLink+
 '<form id="details"><label>'+t.name+'<input autocomplete="name" name="name" required minlength="2" maxlength="70"></label><label>'+t.phone+'<input type="tel" autocomplete="tel" name="phone" required maxlength="24" placeholder="+32 …"></label><label>'+t.extra+'<input name="extra" maxlength="180"></label><label>'+msg.comment+'<input name="comment" maxlength="300" placeholder="'+esc(msg.commentHint)+'"></label>'+select+'<label id="cash-change" hidden>'+msg.tender+'<input type="number" inputmode="decimal" name="cashTender" min="'+(b.total/100)+'" max="9999999.99" step="0.01" placeholder="50" disabled><small id="change-amount"></small></label>'+
 (data.preorders?'':'<p class="muted">'+esc(legalText[11])+'</p>'+details(legalText[10]+' · '+s.termsVersion,esc(termsText(s))))+
 (!data.preorders&&data.telegram&&!data.test?'<label class="agree"><input type="checkbox" name="share" required><span>'+esc(tgNotice)+'</span></label>':'')+
 (data.preorders?'':'<label class="agree"><input name="accepted" type="checkbox" required><span>'+esc(accept)+'</span></label>')+'<p class="no" role="alert" id="errors"></p><button disabled class="action" id="buy">'+esc(data.preorders?tr('Bestellen|Замовити|Place order|Commander'):placeOrder)+' · '+price(b.total)+'</button></form>');
 const f=$('details'),c=f.elements;
 for(const [k,v] of Object.entries(contacts))if(c.namedItem(k))c.namedItem(k).value=v;
 const updateCash=()=>{
   const cash=c.method.value==='cash';$('cash-change').hidden=!cash;c.cashTender.disabled=!cash;
   if(!cash)c.cashTender.value='';
   const n=Math.round(Number(c.cashTender.value)*100);
   $('change-amount').textContent=cash&&c.cashTender.value&&n>=b.total?msg.change+' · '+price(n-b.total):'';
 };
 updateCash();
 $('edit').onclick=()=>delivery(true);
 f.oninput=e=>{
  if(c.accepted&&e.target!==c.accepted&&e.target!==c.share)c.accepted.checked=false;
  updateCash();
  contacts=Object.fromEntries(new FormData(f));delete contacts.accepted;delete contacts.share;
  $('buy').disabled=!c.method.value||(c.accepted&&!c.accepted.checked)||(c.share&&!c.share.checked);
 };
 if(data.preorders)$('buy').disabled=!c.method.value;
 f.onsubmit=async e=>{
  e.preventDefault();
  if(pending||(c.accepted&&!c.accepted.checked)||!c.method.value)return;
  if(!canOrder())return cart();
  if(!/^[+0-9 ().-]+$/.test(c.phone.value)||!/^\d{7,15}$/.test(c.phone.value.replace(/\D/g,''))||c.namedItem('name').value.trim().length<2){$('errors').textContent=msg.invalid;return}
  const order={...Object.fromEntries(new FormData(f)),share:c.share?.checked===true,items:items(),lang:l,method:c.method.value,accepted:true,address:selected.address,point:selected.point,termsVersion:s.termsVersion,total:b.total,version};
  if(data.preorders){delete order.accepted;delete order.share;return previewOrder({...order,demo:true})}
  pending=true;$('buy').disabled=true;
  try{
   await locked(async()=>{
    let key=current();
    if(key?.sent)return statusPage(key.key);
    if(!key){key={key:crypto.randomUUID(),created:Date.now()};persist(key)}
    if(key.pending&&!reviewKey)return statusPage(key.key);
    reviewKey=key.key;key.pending=true;persist(key);
    show(t.order,'<p>…</p>');
    try{
      const {order:result}=await api('orders',order,{'Idempotency-Key':key.key});
      success(key,result);
    }catch(err){
      if(!err.status||err.status>=500||err.message==='CONFLICT')return statusPage(key.key);
      key.pending=false;persist(key);
      if(err.message==='CHANGED'||err.message==='CLOSED'||err.message==='SESSION'){
        show(msg.changed,'<button id="again" class="action">'+t.back+'</button>');
        $('again').onclick=()=>location.reload();return;
      }
      review();
      if($('errors'))$('errors').textContent=({RATE_LIMIT:msg.limit,ADDRESS:t.missing,GEO_UNAVAILABLE:t.error,MINIMUM:msg.changed,INPUT:msg.invalid})[err.message]||unavailable;
    }
   });
  }finally{pending=false}
 };
}
function success(key,order){
 if(!key.sent){
   key.sent=true;key.pending=false;persist(key);
   qty.fill(0);localStorage.removeItem('shaurmania.cart');localStorage.removeItem('sm.prices');sessionStorage.removeItem('sm.location');
   selected=null;contacts={};$('place').textContent=t.city;render();
 }
 last.hidden=false;
 receipt(key.key,order);
}
function documentText(c){
 const t=labels(c.lang),i=['nl','uk','en','fr'].indexOf(c.lang);
 const fmt=n=>new Intl.NumberFormat(c.lang+'-BE',{style:'currency',currency:'EUR'}).format(n/100);
 const word=s=>s.split('|')[i];
 return [data.test?'TEST · SHAURMANIA':'SHAURMANIA',c.id,word('Aanvaard|Прийнято|Accepted|Acceptée')+' · '+localTime(c.acceptedAt),
   c.eta?c.eta+' min':'',...c.lines.map(p=>p.qty+' × '+p.name+' · '+fmt(p.price*p.qty)),
   t.total+' '+fmt(c.subtotal),word('Bezorging|Доставка|Delivery|Livraison')+' '+fmt(c.delivery),
   word('Te betalen|До сплати|Total due|Total à payer')+' '+fmt(c.total),
   c.method==='cash'?word('Contant bij levering|Готівка при отриманні|Cash on delivery|Espèces à la livraison'):c.method==='qr'?'QR':word('Kaart via terminal|Картка через термінал|Card terminal|Carte sur terminal'),
   ...Object.values(c.business||{}),c.agreement,localTime(c.agreedAt),c.termsVersion,c.terms].filter(Boolean).join('\n');
}
function receipt(k,o){
 const text=[o.test?'TEST · SHAURMANIA':'SHAURMANIA',o.id,localTime(o.createdAt),stateLabels[o.status],
  o.eta?msg.eta+' · '+o.eta+' min':'',...o.lines.map(p=>p.qty+' × '+p.text[l].name+' · '+price(p.price*p.qty)),
  t.total+' '+price(o.subtotal),msg.delivery+' '+price(o.delivery),msg.total+' '+price(o.total),
  o.paidAt?msg.paid:msg[o.method],o.address,o.extra,o.comment,o.cashTender!=null?msg.change+' '+price(o.cashTender-o.total):'',o.snapshot?.business?.controller,o.snapshot?.business?.address,o.snapshot?.business?.email,
  o.snapshot?.agreement,o.termsVersion,o.terms].filter(Boolean).join('\n');
 show(t.order+' № '+o.id,'<h3 id="progress">'+esc(stateLabels[o.status])+'</h3><button class="action" id="download">'+msg.download+'</button><button class="back" id="again">'+t.new+'</button><pre id="receipt"></pre>');
 $('receipt').textContent=text;
 $('download').onclick=()=>{
   const content=o.snapshot?.confirmation?documentText(o.snapshot.confirmation):text;
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}));
   a.download='SHAURMANIA-'+o.id+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
 };
 $('again').onclick=()=>{localStorage.removeItem(idkey);reviewKey=null;last.hidden=true;close();history.replaceState(null,'',location.pathname+location.search)};
 if(!['delivered','rejected','cancelled'].includes(o.status)){
   const watch=async()=>{
    if(!dialog.open||!$('receipt')||current()?.key!==k)return;
    if(!document.hidden){
     try{
      const {order}=await api('status',undefined,{'Idempotency-Key':k});
      if(!dialog.open||!$('receipt')||current()?.key!==k)return;
      if(order.version!==o.version)return receipt(k,order);
      $('progress').textContent=stateLabels[order.status];
     }catch{$('progress')&&($('progress').textContent=msg.network)}
    }
    timer=setTimeout(watch,20000)
   };
   timer=setTimeout(watch,20000)
 }
}
async function statusPage(k){
 try{
   const {order}=await api('status',undefined,{'Idempotency-Key':k}),c=current();
   if(c?.key===k)success(c,order);
 }catch(e){
   const missing=e.status===404||e.status===401;
   show(t.order,'<p>'+msg.network+'</p><button class="action" id="verify">'+msg.retry+'</button>'+(missing?'<button class="back" id="back">'+t.cart+'</button>':''));
   $('verify').onclick=()=>statusPage(k);
   if(missing)$('back').onclick=()=>{reviewKey=k;if(current()?.sent)localStorage.removeItem(idkey);cart()};
 }
}
const last=document.createElement('button');last.id='last-order';last.textContent=t.order+' · '+msg.retry;last.hidden=!current()?.sent&&!current()?.pending;
$('service').after(last);last.onclick=()=>current()?statusPage(current().key):last.hidden=true;
render();
if(!last.hidden&&!document.querySelector('.lang-picker[open]'))await statusPage(current().key);
else if(location.hash==='#cart'&&!document.querySelector('.lang-picker[open]')){
 history.replaceState(null,'',location.pathname+location.search);cart()
}
else if(!document.querySelector('.lang-picker[open]')){
 const id=new URL(location.href).searchParams.get('product');
 const ix=products.indexOf(id);
 if(ix>=0)document.querySelector('[data-show="'+ix+'"]')?.click()
}
