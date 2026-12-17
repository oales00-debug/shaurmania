import {products, prices, total, names, message, center, boundary, serves, distance} from './data.mjs';
import {menu} from './menu.mjs';
import {labels,icon} from './ui.mjs?v=6';
import {addressSearch,geocode,suggestion} from './addresses.mjs';
import {telegram,endpoint} from './settings.mjs?v=4';
const $=id=>document.getElementById(id);
const lang=new URL(location.href).searchParams.get('lang');
const l=Object.hasOwn(menu,lang)?lang:'uk', m=menu[l], t=labels(l), titles=names(m);

// Public business details only. Do not put credentials here.
const business={seller:'',address:'',kbo:'',vat:'',email:'',phone:'',favv:''};
function customerInfo(language){
 const col=['uk','nl','en','fr'].indexOf(language);
 const a=[
 [
  "Про SHAURMANIA",
  "Over SHAURMANIA",
  "About SHAURMANIA",
  "À propos de SHAURMANIA"
 ],
 [
  "Меню шаурми з доставкою в Антверпені. Перевірте адресу на карті й виберіть страви.",
  "Shoarma aan huis in Antwerpen. Controleer je adres op de kaart en kies je gerechten.",
  "Shawarma delivery in Antwerp. Check your address on the map and choose your dishes.",
  "Livraison de chawarma à Anvers. Vérifiez votre adresse sur la carte et choisissez vos plats."
 ],
 [
  "Продавець і контакти",
  "Verkoper en contact",
  "Seller and contact details",
  "Vendeur et coordonnées"
 ],
 [
  "Дані продавця й дозволу FAVV ще не опубліковано.",
  "De gegevens van de verkoper en de FAVV-toelating zijn nog niet gepubliceerd.",
  "Seller details and FAVV authorisation information have not yet been published.",
  "Les coordonnées du vendeur et les informations sur l’autorisation AFSCA ne sont pas encore publiées."
 ],
 [
  "Продавець, відповідальний за обробку даних;Адреса підприємства;Номер KBO;Номер ПДВ (якщо застосовується);Електронна пошта;Телефон;Номер дозволу FAVV",
  "Verkoper en verwerkingsverantwoordelijke;Vestigingsadres;KBO-nummer;Btw-nummer (indien van toepassing);E-mail;Telefoon;FAVV-toelatingsnummer",
  "Seller and data controller;Business address;KBO enterprise number;VAT number (if applicable);Email;Phone;FAVV authorisation number",
  "Vendeur et responsable du traitement;Adresse de l’entreprise;Numéro BCE;Numéro de TVA (si applicable);E-mail;Téléphone;Numéro d’autorisation AFSCA"
 ],
 [
  "Ще не вказано",
  "Nog niet vermeld",
  "Not yet listed",
  "À compléter"
 ],
 [
  "Безпечність харчових продуктів · FAVV",
  "Voedselveiligheid · FAVV",
  "Food safety · FAVV",
  "Sécurité alimentaire · AFSCA"
 ],
 [
  "Бельгійське федеральне агентство з безпеки харчового ланцюга",
  "Federaal Agentschap voor de Veiligheid van de Voedselketen",
  "Belgian Federal Agency for the Safety of the Food Chain",
  "Agence fédérale pour la sécurité de la chaîne alimentaire"
 ],
 [
  "Склад та алергени",
  "Ingrediënten en allergenen",
  "Ingredients and allergens",
  "Ingrédients et allergènes"
 ],
 [
  "Натисніть на страву, щоб переглянути склад і зазначені алергени. Відсутність позначки не гарантує відсутності алергену. Якщо маєте алергію, уточніть склад соусів і ризик перехресного контакту з кухнею до замовлення.",
  "Tik op een gerecht voor de ingrediënten en vermelde allergenen. Een ontbrekende vermelding garandeert niet dat een allergeen afwezig is. Heb je een allergie? Vraag de keuken vóór je bestelt naar de sauzen en het risico op kruiscontact.",
  "Select a dish to see its ingredients and listed allergens. A missing label does not guarantee that an allergen is absent. If you have an allergy, check sauces and possible cross-contact with the kitchen before ordering.",
  "Sélectionnez un plat pour voir les ingrédients et les allergènes indiqués. L’absence de mention ne garantit pas l’absence d’un allergène. En cas d’allergie, vérifiez auprès de la cuisine la composition des sauces et les risques de contact croisé avant de commander."
 ],
 [
  "Замовлення, оплата й доставка",
  "Bestellen, betalen en bezorgen",
  "Ordering, payment and delivery",
  "Commande, paiement et livraison"
 ],
 [
  "Доставка безкоштовна в межах 5 км по прямій від Grote Markt в Антверпені та в Дерне. Перевірте позначку на карті й суму в євро в кошику. Сайт не списує кошти. Надсилання в Telegram ще не означає, що кухня прийняла замовлення. Узгодьте спосіб оплати й час доставки з продавцем.",
  "Gratis levering binnen 5 km in vogelvlucht van de Grote Markt in Antwerpen en in Deurne. Controleer de kaartmarkering en het totaal in euro in je mandje. De site brengt niets in rekening. Verzending via Telegram betekent nog niet dat de keuken je bestelling heeft aanvaard. Spreek de betaalwijze en bezorgtijd af met de verkoper.",
  "Delivery is free within 5 km as the crow flies from Grote Markt in Antwerp and throughout Deurne. Check the map pin and basket total in euros. This site does not collect payment. Sending a Telegram message does not confirm kitchen acceptance. Agree on payment method and delivery time with the seller.",
  "Livraison gratuite dans un rayon de 5 km à vol d’oiseau autour de la Grote Markt à Anvers et dans tout Deurne. Vérifiez le repère sur la carte et le total en euros dans le panier. Le site ne prélève aucun paiement. L’envoi via Telegram ne vaut pas acceptation par la cuisine. Convenez du mode de paiement et de l’heure de livraison avec le vendeur."
 ],
 [
  "Скасування, скарги й повернення коштів",
  "Annuleren, klachten en terugbetaling",
  "Cancellations, complaints and refunds",
  "Annulation, réclamations et remboursements"
 ],
 [
  "Для зміни чи скасування негайно зверніться до продавця з номером замовлення. Для страв, що швидко псуються, 14-денне право на відмову не діє. Якщо страва не відповідає замовленню або не доставлена, опишіть проблему продавцю та попросіть заміну чи повернення коштів. Ваші законні права зберігаються.",
  "Wil je wijzigen of annuleren? Neem meteen contact op met de verkoper en vermeld je bestelnummer. Voor snel bederfelijke gerechten geldt geen herroepingsrecht van 14 dagen. Bij een verkeerde of ontbrekende levering kun je het probleem melden en om vervanging of terugbetaling vragen. Je wettelijke rechten blijven gelden.",
  "To change or cancel, contact the seller immediately with your order number. The 14-day withdrawal right does not apply to rapidly perishable meals. For incorrect or missing deliveries, describe the issue to the seller and request a replacement or refund. Your statutory rights remain intact.",
  "Pour modifier ou annuler, contactez immédiatement le vendeur avec votre numéro de commande. Le droit de rétractation de 14 jours ne s’applique pas aux plats rapidement périssables. En cas d’erreur ou de non-livraison, décrivez le problème au vendeur et demandez un remplacement ou un remboursement. Vos droits légaux restent acquis."
 ],
 [
  "Конфіденційність · GDPR",
  "Privacy · AVG",
  "Privacy · GDPR",
  "Confidentialité · RGPD"
 ],
 [
  "Пошук адреси передає запит до Geopunt (Digitaal Vlaanderen). Для показу карти OpenStreetMap отримує IP-адресу та запити фрагментів карти. Для оформлення та доставки продавцю потрібні ім’я, телефон, адреса, координати та склад замовлення. Підстава — дії на ваш запит до укладення договору та його виконання. Примітка необов’язкова. Не вказуйте медичні чи платіжні дані.",
  "De adreszoekopdracht gaat naar Geopunt (Digitaal Vlaanderen). OpenStreetMap ontvangt je IP-adres en verzoeken om kaarttegels. Voor de bestelling en levering heeft de verkoper je naam, telefoonnummer, adres, coördinaten en bestelling nodig. De grondslag is het nemen van stappen op jouw verzoek vóór de overeenkomst en de uitvoering ervan. Opmerkingen zijn optioneel. Vermeld geen medische of betaalgegevens.",
  "Address searches go to Geopunt (Digitaal Vlaanderen). OpenStreetMap receives your IP address and map tile requests. The seller needs your name, phone, address, coordinates and order details to process and deliver your order. The legal basis is taking steps at your request before a contract and performing it. Notes are optional. Do not include health or payment information.",
  "Les recherches d’adresse sont envoyées à Geopunt (Digitaal Vlaanderen). OpenStreetMap reçoit votre adresse IP et les demandes de tuiles cartographiques. Le vendeur a besoin de votre nom, téléphone, adresse, coordonnées géographiques et commande pour traiter et livrer celle-ci. La base légale est l’exécution de mesures précontractuelles à votre demande et du contrat. Les remarques sont facultatives. Évitez les données médicales ou bancaires."
 ],
 [
  "Кошик зберігається локально у браузері. Замовлення надходить через Cloudflare Workers у Telegram продавця. При ручному надсиланні текст входить у посилання й може залишитися в історії браузера. Повідомлення можуть зберігатися в чаті. Строки зберігання та умови передачі за межі ЄЕЗ ще уточнюються. Щодо доступу, виправлення, видалення, обмеження обробки чи перенесення даних зверніться до продавця. Скарги приймає бельгійський орган захисту даних.",
  "Je winkelmandje wordt lokaal in je browser bewaard. De bestelling gaat via Cloudflare Workers naar Telegram van de verkoper. Bij handmatig verzenden staat de tekst in de link en mogelijk in je browsergeschiedenis. Berichten kunnen in de chat blijven staan. Bewaartermijnen en eventuele doorgiften buiten de EER worden nog nagegaan. Vraag de verkoper om inzage, correctie, verwijdering, beperking of overdracht van gegevens. Je kunt een klacht indienen bij de Belgische Gegevensbeschermingsautoriteit.",
  "Your basket is stored locally in your browser. Orders reach the seller’s Telegram via Cloudflare Workers. Manual sending puts the text in a link that may remain in browser history. Messages may persist in chat. Retention periods and possible transfers outside the EEA are still under review. Contact the seller for access, correction, erasure, restriction or portability. You can complain to the Belgian Data Protection Authority.",
  "Le panier est enregistré localement dans votre navigateur. La commande arrive sur le compte Telegram du vendeur via Cloudflare Workers. En cas d’envoi manuel, le texte figure dans le lien et peut rester dans l’historique du navigateur. Les messages peuvent rester dans la conversation. Les durées de conservation et les éventuels transferts hors EEE restent à préciser. Contactez le vendeur pour l’accès, la rectification, l’effacement, la limitation ou la portabilité. Vous pouvez saisir l’Autorité belge de protection des données."
 ]
].map(row=>row[col]);
 const labels=a[4].split(';');
 const field=i=>'<div style="padding:5px 0"><b>'+labels[i]+'</b> · '+(Object.values(business)[i]||a[5])+'</div>';
 const item=(i,body)=>'<details class="customer-info"><summary>'+a[i]+'</summary><div>'+body+'</div></details>';
 const privacy=item(14,'<p>'+a[15]+'</p><p>'+a[16]+'</p><a href="https://www.gegevensbeschermingsautoriteit.be/" target="_blank" rel="noopener noreferrer">GBA / APD ↗</a>');
 const seller=item(2,[0,1,2,3,4,5].map(field).join(''));
 const terms=item(10,a[11])+item(12,a[13]);
 const warning=business.seller&&business.favv?'':'<p class="business-note">'+a[3]+'</p>';
 return {privacy,checkout:warning+seller+terms+privacy,footer:'<aside class="business-info"><strong>SHAURMANIA · Antwerpen</strong>'+warning+item(0,a[1])+seller+item(6,field(6)+'<a href="https://favv-afsca.be/" target="_blank" rel="noopener noreferrer">'+a[7]+' ↗</a>')+item(8,a[9])+terms+privacy+'</aside>'};
}
const info=customerInfo(l);
document.head.insertAdjacentHTML('beforeend',`<style>
.business-info{width:min(90%,1250px);margin:48px auto 0}
.business-info>strong{font:600 23px Oswald,sans-serif}
.business-note{background:#fff1ba;border-left:4px solid var(--yellow);padding:12px 15px;border-radius:6px;font-size:14px;line-height:1.55}
.customer-info{border-bottom:1px solid var(--line);font-size:15px;line-height:1.6;overflow-wrap:anywhere}
.customer-info summary{cursor:pointer;list-style:none;padding:14px 0;display:flex;justify-content:space-between;gap:12px;font-weight:800}
.customer-info summary::-webkit-details-marker{display:none}
.customer-info summary:after{content:'+';font-size:20px;line-height:1.15}
.customer-info[open] summary:after{content:'−'}
.customer-info>div{max-width:76ch;padding:0 0 16px;color:#49453e}
.customer-info a{text-decoration:underline}
#body .customer-info{margin-bottom:10px;font-size:14px}
</style>`);
document.querySelector('footer').insertAdjacentHTML('beforebegin',info.footer);
const price=x=>new Intl.NumberFormat(l+'-BE',{style:'currency',currency:'EUR',currencyDisplay:'narrowSymbol',minimumFractionDigits:Number.isInteger(x)?0:2}).format(x);
const ingredients=[...m.ingredients,m.hotIngredients,...m.drinkLines,...m.dessertIngredients];
const allergens=[0,1,2,3].map(i=>[m.allergenNames[0],m.allergenNames[i===3?2:1]].join(', ')).concat(m.hotAllergens,'','','',...m.dessertAllergens);
const categories=[1,1,1,1,2,3,3,3,4,4];
const qty=products.map(()=>0);
try{
 const saved=JSON.parse(localStorage.getItem('shaurmania.cart'));
 if(Array.isArray(saved)&&saved.length===qty.length&&saved.every(n=>Number.isInteger(n)&&n>=0&&n<=99))Object.assign(qty,saved);
}catch{}
const dialog=$('modal'), body=$('body');
let category=0, selected=null, map, active, contacts={},pending=false;
document.documentElement.lang=l;
document.title='Shaurmania • '+t.first+' '+t.second+' • '+t.city;
$('language').value=l;
$('locale').textContent=l==='uk'?'UA':l.toUpperCase();
$('language').onchange=e=>{const url=new URL(location.href);url.searchParams.set('lang',e.target.value);location.assign(url)};
document.querySelectorAll('[data-t]').forEach(el=>el.textContent=t[el.dataset.t]);
document.querySelectorAll('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon));
$('place').textContent=t.city;
$('categories').innerHTML=[t.all,...m.nav].map((s,i)=>'<button class="pill" data-cat="'+i+'">'+icon(i)+s+'</button>').join('');
$('categories').onclick=e=>{
 const b=e.target.closest('button');
 if(!b)return;
 category=Number(b.dataset.cat);
 render();
};
function photo(i){
 const p=products[i];
 return '<div class="photo '+p+'">'+(categories[i]===3?'<div class="cup">SHAUR<br>MANIA</div>':'<img alt="" src="assets/'+p+'.webp">')+'</div>';
}
function stepper(i){
 const btn=(k,label)=>'<button data-'+k+'="'+i+'" aria-label="'+label+' '+titles[i]+'"'+(k==='plus'&&qty[i]>=99?' disabled':'')+'>'+icon(k)+'</button>';
 return '<div class="step">'+(qty[i]?btn('minus',t.remove)+'<b>'+qty[i]+'</b>':'')+btn('plus',t.add)+'</div>';
}
function render(){
 $('count').textContent=qty.reduce((a,b)=>a+b,0);
 [...$('categories').children].forEach((el,i)=>el.setAttribute('aria-pressed',category===i));
 $('products').innerHTML=products.map((p,i)=>category&&categories[i]!==category?'':'<article><button data-show="'+i+'">'+photo(i)+'<h3>'+titles[i]+'</h3><p>'+(i===8?m.portion+' · ':'')+ingredients[i]+'</p></button><div class="bottom"><strong>'+price(prices[i])+'</strong>'+stepper(i)+'</div></article>').join('');
}
function cleanup(){
 active?.abort();
 map?.remove();
 map=null;
}
function show(title,html){
 cleanup();
 $('title').textContent=title;
 body.innerHTML=html;
 if(!dialog.open)dialog.showModal();
 dialog.scrollTop=0;
}
function close(){if(!pending)dialog.close()}
$('close').onclick=close;
dialog.oncancel=e=>{if(pending)e.preventDefault()};
dialog.onclose=cleanup;
dialog.onclick=e=>{const rect=dialog.getBoundingClientRect();if(e.target===dialog&&(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom))close()};
function change(i,n){
 qty[i]=Math.max(0,Math.min(qty[i]+n,99));
 try{localStorage.setItem('shaurmania.cart',JSON.stringify(qty))}catch{}
 render();
}
function addProduct(i){
 if(qty[i]>=99)return;
 change(i,1);
 const drinks=categories[i]===1 ? products.map((_,j)=>categories[j]===3 ? `
  <div class="drink-option">
   ${photo(j)}
   <div><b>${titles[j]}</b><span>${price(prices[j])}</span></div>
   ${stepper(j)}
  </div>` : '').join('') : '';
 show(t.added,`<div class="added">
  <div class="added-item">${photo(i)}<b>${titles[i]} × ${qty[i]}</b><strong>${price(prices[i]*qty[i])}</strong></div>
  <div class="sum" aria-live="polite">${t.total}<strong id="cart-total">${price(total(qty))}</strong></div>
  <button class="action" id="checkout">${t.freeDelivery}${icon('arrow')}</button>
  <button class="back" id="continue">${t.keepShopping}</button>
  ${drinks ? '<section class="drink-options"><h3>'+t.addDrink+'</h3>'+drinks+'</section>' : ''}
 </div>`);
 $('title').insertAdjacentHTML('afterbegin',icon('check'));
 $('checkout').onclick=()=>delivery(true);
 $('continue').onclick=close;
 $('checkout').focus({preventScroll:true});
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');
 if(!b)return;
 const {show:idx,plus,minus}=b.dataset;
 if(idx!=null){
  const i=+idx;
  show(titles[i],photo(i)+'<p>'+ingredients[i]+'</p>'+(allergens[i]?'<p class="muted">'+m.allergens+': '+allergens[i]+'<br>'+m.note+'</p>':'')+'<button class="action" id="add">'+t.add+' · '+price(prices[i])+'</button>');
  $('add').disabled=qty[i]>=99;
  $('add').onclick=()=>addProduct(i);
 }
 if(plus!=null||minus!=null){
  const i=Number(plus??minus),pos=dialog.scrollTop;
  if(plus!=null&&!dialog.open)return addProduct(i);
  const drink=b.closest('.drink-option');
  change(i,plus!=null?1:-1);
  if(drink){
   drink.querySelector('.step').outerHTML=stepper(i);
   $('cart-total').textContent=price(total(qty));
   const focusMinus=qty[i]&&(minus!=null||qty[i]===99);
   drink.querySelector(focusMinus?'[data-minus]':'[data-plus]').focus({preventScroll:true});
  }else if(dialog.open){cart();dialog.scrollTop=pos}
 }
});
const summary=edit=>qty.map((n,i)=>n?'<div class="line">'+(edit?photo(i):'')+'<b>'+(edit?'':n+' × ')+titles[i]+'</b>'+(edit?stepper(i):'')+'<strong>'+price(prices[i]*n)+'</strong></div>':'').join('')+'<div class="sum">'+t.total+'<strong>'+price(total(qty))+'</strong></div>';
function cart(){
 if(!total(qty)){
  show(t.cart,'<p>'+t.empty+'</p><button class="action" id="choose">'+t.choose+'</button>');
  $('choose').onclick=close;
  return;
 }
 show(t.cart,(!endpoint&&!telegram?'<p class="no">'+t.offline+'</p>':'')+summary(true)+'<button class="action" id="next">'+t.next+icon('arrow')+'</button>');
 $('next').onclick=()=>delivery(true);
}
$('cart').onclick=cart;
$('zone').onclick=$('city').onclick=()=>delivery(false);
function delivery(checkout){
 show(checkout?t.address:t.zone,`
  <p>${t.range}</p>${info.privacy}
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
 map=L.map('map',{zoomSnap:0.25}).fitBounds([[51.173,4.323],[51.269,4.508]]);
 L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://osm.org/copyright">OpenStreetMap</a> · © <a href="https://www.arcgis.com/home/item.html?id=8a36fae23d574f9ba0c26ba16747da0e">Stad Antwerpen</a>'}).addTo(map);
 const style={interactive:false,color:'#078041',fillOpacity:0.13,weight:2};
 L.circle(center,{...style,radius:5000}).addTo(map);
 L.polygon(boundary,style).addTo(map);
 function report(msg,ok){status.textContent=msg;status.className=ok==null?'':ok?'yes':'no'}
 function reset(){
  request++;use.disabled=true;candidate=null;search.dismiss();
  marker?.remove();report(t.hint);
 }
 function mark(point){
  marker?.remove();
  marker=L.circleMarker(point,{radius:9,color:'white',fillColor:serves(point)?'#008540':'#ea402d',fillOpacity:1,interactive:false}).addTo(map);
 }
 function choose(item){
  reset();query.value=item.address;query.blur();mark(item.point);
  map.setView(item.point,16,{animate:false});
  const ok=serves(item.point);
  report((ok?t.yes:t.no)+' · '+item.address,ok);
  if(ok){candidate=item;use.disabled=false}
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
 map.on('click',({latlng})=>lookup([latlng.lat,latlng.lng]));
 use.onclick=()=>{
  if(!candidate)return;
  selected=candidate;
  $('place').textContent=selected.address.split(',')[0];
  if(checkout)review();else close();
 };
 if(checkout)$('back').onclick=cart;
}
function review(){
 show(t.check,summary(false)+'<div class="line"><b id="address"></b><button id="edit">'+t.edit+'</button></div><form id="details">'+info.checkout+'<label>'+t.name+'<input autocomplete="name" name="name" required minlength="2" maxlength="70" pattern=".*\\S.*"></label><label>'+t.phone+'<input name="phone" type="tel" autocomplete="tel" required maxlength="24" pattern="(?:[^0-9]*[0-9]){7,15}" placeholder="+32 …"></label><label>'+t.extra+'<input name="extra" maxlength="180"></label><p class="muted">'+(endpoint?t.auto:telegram?t.manual+' (@'+telegram+')':t.offline)+'</p><button class="action">'+(endpoint||telegram?t.confirm:t.preview)+'</button></form>');
 $('address').textContent=selected.address;
 const form=$('details');
 for(const [k,v] of Object.entries(contacts))form.elements.namedItem(k).value=v;
 form.oninput=()=>contacts=Object.fromEntries(new FormData(form));
 $('edit').onclick=()=>delivery(true);
 form.onsubmit=e=>{
  e.preventDefault();
  contacts=Object.fromEntries(new FormData(form));
  if(!/^[+\d ().-]+$/.test(contacts.phone)){form.elements.phone.setCustomValidity(t.phone);form.elements.phone.reportValidity();form.elements.phone.oninput=e=>e.target.setCustomValidity('');return}
  confirmOrder();
 };
}
async function confirmOrder(){
 if(pending||!selected||!serves(selected.point)||!total(qty))return;
 const order={...contacts,...selected,qty:[...qty],id:crypto.randomUUID().slice(0,8).toUpperCase(),date:new Intl.DateTimeFormat('uk-UA',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Brussels'}).format(new Date())};
 let sent=false,configured=false;
 if(endpoint){
  pending=true;show(t.order,'<p>…</p>');
  try{
   const health=await fetch(new URL('/ready',endpoint),{signal:AbortSignal.timeout(4500),cache:'no-store'});
   configured=health.ok&&(await health.json()).configured===true;
    if(configured){
    const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(order),signal:AbortSignal.timeout(15000)});
    if(res.status===503)configured=false;
    const result=await res.json();
    sent=res.ok&&result.ok===true;
   if(sent){order.date=result.date;order.id=result.id}
   }
  }catch{}finally{pending=false}
 }
 const text=message(order);
 show(t.order+' №'+order.id,'<p class="'+(sent?'yes':telegram?'':'no')+'">'+(sent?t.sent:configured?t.fail:telegram?t.draft:t.offline)+'</p><pre id="receipt"></pre>'+(!sent&&telegram?'<a id="send" class="action" target="_blank" rel="noopener noreferrer">'+t.send+' · @'+telegram+'</a>':'')+'<button class="back" id="copy">'+t.copy+'</button><button class="back" id="again">'+t.new+'</button>');
 $('receipt').textContent=text;
 if($('send'))$('send').href='https://t.me/'+telegram+'?text='+encodeURIComponent(text);
 $('copy').onclick=async()=>{try{await navigator.clipboard.writeText(text);$('copy').textContent=t.copied}catch{getSelection().selectAllChildren($('receipt'))}};
 function clear(){qty.fill(0);change(0,0);contacts={};selected=null;$('place').textContent=t.city}
 if(sent)clear();
 $('again').onclick=()=>{clear();close()};
}
render();
