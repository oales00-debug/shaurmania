import {lang,notice,changeLanguage,legalText,bootstrap,tr} from '../common.mjs';
const data=await bootstrap();
const select=document.querySelector('select');
select.value=lang;select.onchange=()=>changeLanguage(select.value);
document.querySelector('a').href='/?lang='+lang;
document.querySelector('h1').textContent=legalText[14];
if(data.test)document.querySelector('#draft').textContent=tr('Concept • Testomgeving. Gebruik fictieve gegevens.|Чернетка • Тестова версія. Використовуйте вигадані дані.|Draft • Test environment. Use fictitious data.|Brouillon • Version de test. Utilisez des données fictives.');
document.querySelector('article').innerHTML=notice(data.settings,lang,data);
