import {menu as copy} from './order/menu.mjs';
import {prices,products,names} from './order/data.mjs';
export const langs=['nl','uk','en','fr'];
export const locales=fn=>Object.fromEntries(langs.map(l=>[l,fn(l,copy[l])]));
export const defaults={
  min:1400,free:2000,fee:350,closed:false,pauseUntil:0,exceptions:{},
  hours:[['16:00','21:00'],null,...Array.from({length:5},()=>['14:00','21:30'])],
  eta:'',termsVersion:'1',allergensApproved:false,
  business:{controller:'',address:'',kbo:'',email:'',phone:'',vat:'',favv:''},
  privacy:{date:'',version:'',...locales(()=>({providers:'',retention:'',transfers:'',storage:''}))},
  terms:locales(()=>'')
};
const groups=['wraps','hotdog','drinks','desserts'];
export const initialMenu={
  categories:groups.map((id,i)=>({id,visible:true,photo:'',names:locales((l,m)=>m.nav[i])})),
  products:products.map((id,i)=>({
    id,category:groups[i<4?0:i===4?1:i<8?2:3],price:Math.round(prices[i]*100),
    visible:true,available:true,photo:'',detail:'',banner:'',
    text:locales((l,m)=>({
      name:names(m)[i],portion:i===8?m.portion:'',
      description:[...m.ingredients,m.hotIngredients,...m.drinkLines,...m.dessertIngredients][i],
      allergens:i<4?[m.allergenNames[0],m.allergenNames[i===3?2:1]].join(', '):i===4?m.hotAllergens:i<8?'':m.dessertAllergens[i-8]
    }))
  }))
};
export function totals(subtotal,s=defaults){
  const eligible=subtotal>=s.min;
  const delivery=eligible&&subtotal<s.free?s.fee:0;
  return {subtotal,delivery,total:subtotal+delivery,eligible};
}
export function quote(items,menu=initialMenu,settings=defaults){
  const seen=new Set();
  if(!Array.isArray(items)||!items.length||items.length>menu.products.length)throw Error('ITEMS');
  const lines=items.map(({id,qty})=>{
    const p=menu.products.find(x=>x.id===id);
    if(!p?.visible||!p.available||!menu.categories.some(c=>c.id===p.category&&c.visible!==false)||seen.has(id)||!Number.isInteger(qty)||qty<1||qty>99)throw Error('ITEMS');
    seen.add(id);
    return {id,qty,price:p.price,text:p.text};
  });
  const sum=lines.reduce((s,p)=>s+p.price*p.qty,0);
  if(!Number.isSafeInteger(sum))throw Error('TOTAL');
  return {...totals(sum,settings),lines};
}
const clock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const localTime=(now=Date.now())=>clock.format(now);
export function shift(s,date){
  return Object.hasOwn(s.exceptions,date)?s.exceptions[date]:s.hours[new Date(date+'T12:00Z').getUTCDay()];
}
export function isOpen(s,now=Date.now()){
  const [day,time]=localTime(now).split(' '), hours=shift(s,day);
  return Boolean(!s.closed&&!(s.pauseUntil>+now)&&hours&&hours[0]<=time&&time<hours[1]);
}
export function nextOpen(s,now=Date.now()){
  if(s.closed)return '';
  const [day,time]=localTime(Math.max(+now,s.pauseUntil||0)).split(' ');
  for(let n=0;n<370;n++){
    const date=new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
    const hours=shift(s,date);
    if(hours&&(n||time<hours[1]))return date+' '+(!n&&time>hours[0]?time:hours[0]);
  }
  return '';
}
