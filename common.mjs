import {langs,isOpen,nextOpen,localTime,defaults,initialMenu} from './shared.mjs';
import {legal,privacy,testPrivacy,consent,saleTerms} from './copy.mjs';
const url=new URL(location.href);
const key='shaurmania.lang', chosenKey='shaurmania.languageChosen.v2';
let explicit=url.searchParams.get('lang'),saved;
try{saved=sessionStorage.getItem(key)}catch{}
const valid=x=>langs.includes(x);
export const lang=valid(explicit)?explicit:valid(saved)?saved:'nl';
export const tr=s=>s.split('|')[langs.indexOf(lang)];
export const esc=x=>String(x??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
export const money=c=>new Intl.NumberFormat(lang==='uk'?'uk-UA':lang+'-BE',{style:'currency',currency:'EUR',currencyDisplay:'narrowSymbol',minimumFractionDigits:c%100===0?0:2}).format(c/100);
export const image=x=>/^\/media\/[a-zA-Z0-9._-]+$/.test(x||'')?x:'';
export const at=(obj)=>obj?.[lang]??obj?.nl??'';
export const $=id=>document.getElementById(id);
export const [accept,placeOrder]=consent[langs.indexOf(lang)];
export const legalText=legal.map(row=>row[['uk','nl','en','fr'].indexOf(lang)]);
export const privacyLink='<a class="private-link" target="_blank" rel="noopener" href="/privacy/?lang='+lang+'">'+legalText[14]+' ↗</a>';
export const stateLabels=Object.fromEntries(Object.entries({
 new:'Ontvangen, wacht op de keuken|Отримано, очікує підтвердження кухні|Received, awaiting kitchen confirmation|Reçue, en attente de confirmation',
 accepted:'Aanvaard|Прийнято|Accepted|Acceptée',preparing:'In bereiding|Готується|Preparing|En préparation',
 ready:'Klaar|Готово|Ready|Prête',out:'Onderweg|У кур’єра|Out for delivery|En route',
 delivered:'Bezorgd|Доставлено|Delivered|Livrée',rejected:'Geweigerd|Відхилено|Declined|Refusée',cancelled:'Geannuleerd|Скасовано|Cancelled|Annulée'
}).map(([k,v])=>[k,tr(v)]));
export async function api(path,body,headers={}){
 const res=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',cache:'no-store',signal:AbortSignal.timeout(16000),
   headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)});
 const result=await res.json();
 if(!res.ok)throw Object.assign(Error(result.error),{status:res.status});
 return result;
}
export function changeLanguage(l){
 if(!valid(l))return;
 try{sessionStorage.setItem(key,l);sessionStorage.setItem(chosenKey,'1')}catch{}
 const u=new URL(location.href);u.searchParams.set('lang',l);location.replace(u);
}
export function pick(){
 document.documentElement.lang=lang;
 let chosen=false;
 try{chosen=sessionStorage.getItem(chosenKey)==='1'}catch{}
 if(chosen&&(valid(explicit)||valid(saved))){
   try{sessionStorage.setItem(key,lang)}catch{}
   return;
 }
 if(location.pathname.startsWith('/privacy/')||location.hash==='#status')return;
 if(location.pathname.startsWith('/order/')){
  try{
    const order=JSON.parse(localStorage.getItem('sm.checkout.v1'));
    if(order?.pending&&!order.sent&&Date.now()-order.created<86400000)return;
  }catch{}
 }
 const d=document.createElement('dialog');d.className='lang-picker';d.setAttribute('aria-labelledby','language-heading');
 d.innerHTML='<small>SHAURMANIA · ANTWERPEN</small><h2 id="language-heading">Kies je taal</h2>'+[['nl','Nederlands','🇳🇱'],['fr','Français','🇫🇷'],['uk','Українська','🇺🇦'],['en','English','🇬🇧']].map(([code,name,flag])=>'<button data-l="'+code+'" lang="'+code+'"'+(code==='nl'?' autofocus':'')+'>'+name+' <span class="lang-flag" aria-hidden="true">'+flag+'</span></button>').join('')+'<button class="dismiss" aria-label="Sluiten" data-l="nl">×</button>';
 document.body.append(d);
 d.onclick=e=>{const btn=e.target.closest('button');if(btn)changeLanguage(btn.dataset.l)};
 d.oncancel=e=>{e.preventDefault();changeLanguage('nl')};
 d.showModal();
}
export const unavailable=tr('Bestellen tijdelijk niet beschikbaar|Оформлення тимчасово недоступне|Ordering temporarily unavailable|Commande temporairement indisponible');
export const closed=tr('Gesloten|Зачинено|Closed|Fermé');
export const tgNotice=tr('Ik geef toestemming om mijn bestelling, naam, telefoon, adres met kaartlocatie, opmerking en betaalkeuze via Telegram aan SHAURMANIA te sturen.|Дозволяю передати SHAURMANIA через Telegram моє замовлення, ім’я, телефон, адресу з точкою на карті, коментар і спосіб оплати.|I agree to share my order, name, phone, address with map location, note and payment choice with SHAURMANIA via Telegram.|J’autorise la transmission à SHAURMANIA via Telegram de ma commande, de mon nom, téléphone, adresse avec position sur la carte, commentaire et mode de paiement.');
export function opening(data){
 if(data.preorders)return '';
 if(data.offline)return unavailable;
 if(data.salesEnabled===false)return tr('Bestellen gepauzeerd|Замовлення на паузі|Orders paused|Commandes en pause');
 const now=Date.now()+data.offset,s=data.settings;
 if(isOpen(s,now))return tr('Open|Відчинено|Open|Ouvert');
 const next=nextOpen(s,now);
 return closed+(next?' · '+tr('Opent op|Відкриття|Opens|Ouverture')+' '+next:'');
}
export const pricing=s=>tr('Minimum|Мінімум|Minimum|Minimum')+' '+money(s.min)+' · '+tr('Bezorging|Доставка|Delivery|Livraison')+' '+money(s.fee)+' · '+tr('Gratis vanaf|Безкоштовно від|Free from|Gratuite dès')+' '+money(s.free);
export function details(title,body){return '<details><summary>'+esc(title)+'</summary><div>'+body+'</div></details>'}
export const termsText=s=>saleTerms(s,lang);
export const allergensPending=tr('De allergenen worden nog gecontroleerd.|Перевіряємо інформацію про алергени.|We are verifying the allergens.|Nous vérifions les allergènes.');
export function legalBlock(s,test,paused=false,preorders=false){
 const a=legalText,b=s.business,names=a[4].split(';');
 const field=(k,i)=>esc(names[i])+' · '+esc(b[k]||a[5]);
 if(paused)return '<aside class="business"><h2>SHAURMANIA · Antwerpen</h2>'+
   details(a[0],a[1])+details(a[8],esc(allergensPending))+
   details(a[10],esc(pricing(s))+(preorders?'':'<br>'+esc(a[11])))+privacyLink+'</aside>';
 return '<aside class="business"><h2>SHAURMANIA · Antwerpen</h2>'+(test?'<p>'+a[3]+'</p>':'')+
 details(a[0],a[1])+details(a[2],['controller','address','kbo','vat','email','phone'].map(field).join('<br>'))+
 details(a[6],field('favv',6)+'<br><a href="https://favv-afsca.be/" rel="noopener" target="_blank">'+esc(a[7])+' ↗</a>')+
 details(a[8],a[9])+details(a[10],esc(termsText(s)))+details(a[12],a[13])+privacyLink+'</aside>';
}
const orderPrivacy={
 nl:"SHAURMANIA ontvangt via Telegram het bestelnummer, de bestelde producten, het bedrag, uw naam, telefoonnummer, adres, kaartlocatie, bezorginstructies, bestelopmerking, betaalkeuze en eventueel wisselbedrag. Telegram-berichten worden apart bewaard.",
 uk:"SHAURMANIA отримує через Telegram номер, склад і суму замовлення, ім’я, телефон, адресу, точку на карті, інструкції для кур’єра, коментар до замовлення, спосіб оплати та зазначену суму готівки. Повідомлення в Telegram зберігаються окремо.",
 en:"SHAURMANIA receives the order number, items, total, name, phone number, address, map location, delivery instructions, order note, payment method and requested cash tender via Telegram. Telegram messages are stored separately.",
 fr:"SHAURMANIA reçoit via Telegram le numéro, le contenu et le montant de la commande, le nom, le téléphone, l’adresse, la position sur la carte, les instructions de livraison, le commentaire de commande, le mode de paiement et le montant en espèces indiqué. Les messages Telegram sont conservés séparément."
};
export function alertPrivacy(locale,context){
 if(!context.telegram)return testPrivacy[locale].off;
 return context.test&&!context.preorders?testPrivacy[locale].on:orderPrivacy[locale];
}
export function notice(s,locale=lang,context={}){
 const labels=testPrivacy[locale];
 const intro=context.devices&&context.test?[labels.intro,labels.access,labels.test+' '+alertPrivacy(locale,context),labels.draft]:[];
 const dict={...s.business,...s.privacy,...s.privacy[locale],kitchenAlerts:context.devices&&context.test?'':alertPrivacy(locale,context)};
 const draft=privacy[locale].split('\n\n').filter((p,i)=>{
   if(!context.devices||!context.test)return true;
   if(i===0)return dict.date||dict.version;
   if(i===1)return dict.controller||dict.email||dict.phone||dict.address||dict.kbo;
   return !p.includes('{{retention}}')||dict.retention||dict.transfers;
 }).map(p=>p.replace(/\{\{(\w+)\}\}/g,(_,k)=>dict[k]||(['providers','storage','kitchenAlerts','transfers','retention'].includes(k)?'':'—')));
 return [...intro,...draft].map(p=>'<p>'+esc(p).replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/\[([^\]]+)\]\((https:\/\/www\.(?:gegevensbeschermingsautoriteit|dataprotectionauthority|autoriteprotectiondonnees)\.be\/)\)/g,'<a href="$2">$1</a>')+'</p>').join('');
}
export async function bootstrap(){
 pick();
 document.addEventListener('error',e=>{
   const el=e.target;
   if(el.tagName==='IMG'&&el.dataset.fallback){el.src=el.dataset.fallback;delete el.dataset.fallback}
 },true);
 let data;
 for(let i=0;i<2;i++){
   try{
     const remote=await api('menu');
     if(remote.menu&&remote.settings){data=remote;break}
   }catch{ /* Retry only this read, never a checkout. */ }
 }
 if(!data)data={offline:true,menu:initialMenu,settings:defaults,salesEnabled:false,test:false,now:Date.now()};
 data.offset=data.now-Date.now();
 const s=data.settings;
 const target=$('service');
 if(target){
   if(!data.test&&document.querySelector('.banner')){
     document.querySelector('.banner').after(target);
     target.classList.add('store-service');
   }
   const days=Array.from({length:7},(_,i)=>(i+1)%7).map(i=>'<div>'+new Intl.DateTimeFormat(lang,{weekday:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2024,0,7+i)))+' <b>'+(s.hours[i]?.join('–')||closed)+'</b></div>').join('');
   target.innerHTML='<details><summary><b id="open-now"></b><span>'+esc(pricing(s))+'</span></summary>'+days+Object.entries(s.exceptions).map(([k,v])=>'<div>'+esc(k)+' <b>'+esc(v?.join('–')||closed)+'</b></div>').join('')+'</details>';
   if(data.test){
    const label=document.createElement('div');label.className='demo-label';
    label.textContent=legalText[3]+' '+tr('Gebruik fictieve gegevens.|Використовуйте вигадані дані.|Use fictitious data.|Utilisez des données fictives.');
    target.prepend(label)
   }
   if(target.classList.contains('store-service')){
     const prices=target.querySelector('summary span');
     prices.textContent=pricing(s);
     const head=target.querySelector('summary');
     const hours=document.createElement('span');
     hours.className='hours-label';
     hours.textContent=tr('Openingsuren|Графік роботи|Opening hours|Horaires');
     head.append(hours);
   }
   if(data.preorders){target.classList.add('prices-only');$('open-now').hidden=true}
   const refresh=()=>$('open-now').textContent=(data.test?'TEST · ':'')+opening(data);
   refresh();setInterval(refresh,15000)
 }
 document.querySelector('footer')?.insertAdjacentHTML('beforebegin',legalBlock(s,data.test,data.salesEnabled===false,data.preorders));
 return data;
}
