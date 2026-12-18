import {preNotice,lang,notice,changeLanguage,legalText,bootstrap,tr} from '../common.mjs';
const data=await bootstrap();
const select=document.querySelector('select');
select.value=lang;select.onchange=()=>changeLanguage(select.value);
document.querySelector('a').href='/?lang='+lang;
document.querySelector('h1').textContent=legalText[14];
if(data.test)document.querySelector('#draft').textContent=tr('Concept • Testomgeving. Gebruik fictieve gegevens.|Чернетка • Тестова версія. Використовуйте вигадані дані.|Draft • Test environment. Use fictitious data.|Brouillon • Version de test. Utilisez des données fictives.');
const article=document.querySelector('article');
const info={
  "nl": [
    "Menu en privacy",
    "U kunt het menu bekijken en uw winkelmandje samenstellen. Bestellen is gepauzeerd. Wij vragen hierbij geen naam, telefoonnummer of betaalgegevens.",
    "De browser bewaart uw taal en gekozen adres voor deze sessie en de producten en prijzen op dit apparaat tot u uw mandje of de sitegegevens wist.",
    "Cloudflare verzorgt de hosting en verwerkt technische verzoeken. Als u de bezorgzone opent, ontvangt OpenStreetMap uw IP-adres en kaartverzoeken. Bij het zoeken naar een adres ontvangt Digitaal Vlaanderen de zoektekst of coördinaten.",
    "Wij gebruiken geen advertentiecookies."
  ],
  "uk": [
    "Меню та приватність",
    "Можна переглядати меню й додавати страви в кошик. Приймання замовлень призупинено. Ми не запитуємо ім’я, телефон або платіжні реквізити.",
    "Браузер зберігає мову й вибрану адресу протягом сеансу. Склад і ціни кошика лишаються на пристрої, доки ви не очистите кошик або дані сайту.",
    "Cloudflare розміщує сайт і обробляє технічні запити. Якщо відкрити зону доставки, OpenStreetMap отримує IP-адресу та запити карти. Під час пошуку адреси Digitaal Vlaanderen отримує текст запиту або координати.",
    "Ми не використовуємо рекламні файли cookie."
  ],
  "en": [
    "Menu and privacy",
    "You can browse the menu and add items to your basket. Ordering is paused. We do not ask for your name, phone number or payment details.",
    "Your browser keeps the language and selected address for the session. Basket items and prices remain on this device until you clear your basket or site data.",
    "Cloudflare hosts the site and handles technical requests. If you open the delivery map, OpenStreetMap receives your IP address and map requests. Digitaal Vlaanderen receives your search text or coordinates during address searches.",
    "We do not use advertising cookies."
  ],
  "fr": [
    "Menu et confidentialité",
    "Vous pouvez consulter le menu et remplir votre panier. Les commandes sont en pause. Nous ne demandons ni nom, ni téléphone, ni coordonnées de paiement.",
    "Votre navigateur conserve la langue et l’adresse choisie pour la session. Les produits et les prix restent sur cet appareil jusqu’à ce que vous vidiez le panier ou effaciez les données du site.",
    "Cloudflare héberge le site et traite les requêtes techniques. Si vous ouvrez la carte de livraison, OpenStreetMap reçoit votre adresse IP et les requêtes cartographiques. Lors des recherches d’adresse, Digitaal Vlaanderen reçoit la requête ou les coordonnées.",
    "Nous n’utilisons pas de cookies publicitaires."
  ]
};
if(data.salesEnabled===false&&!data.contactDays){
 const [title,...paragraphs]=info[lang];
 document.querySelector('h1').textContent=title;
 if(data.preorders)paragraphs[0]=preNotice+' '+tr('We bewaren het nummer, het tijdstip, de artikelen en de prijsindicatie zonder contactgegevens. Je browser bewaart een referentie om dubbele verzending te voorkomen.|Зберігаємо номер, час, склад і орієнтовну суму без контактних даних. Браузер зберігає ідентифікатор для захисту від дублів.|We store the number, time, items and estimated price without contact details. Your browser stores a reference to prevent duplicates.|Nous enregistrons le numéro, la date, les articles et le prix estimé sans coordonnées. Votre navigateur conserve une référence pour éviter les doublons.');
 for(const line of paragraphs){const p=document.createElement('p');p.textContent=line;article.append(p)}
}else article.innerHTML=notice(data.settings,lang,data);
