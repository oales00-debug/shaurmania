import {localTime} from '../shared.mjs';
function move(day,n){return new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10)}
function shiftMonth(day,n){
 const d=new Date(day);d.setUTCMonth(d.getUTCMonth()+n);return d.toISOString().slice(0,10)
}
export function range(period,day,end=day){
 let from=day,to=day,previous;
 if(period==='week'){
   from=move(day,-((new Date(day).getUTCDay()+6)%7));to=move(from,6);
 }else if(period==='month'||period==='year'){
   const n=period==='year'?12:1;
   from=period==='year'?day.slice(0,4)+'-01-01':day.slice(0,7)+'-01';
   to=move(shiftMonth(from,n),-1);previous=shiftMonth(from,-n);
 }else if(period==='custom')to=end<day?day:end;
 return {from,to,prevFrom:previous||move(from,-1-(Date.parse(to)-Date.parse(from))/86400000),prevTo:move(from,-1)};
}
export function report(orders,from,to,test=false){
 const r={ordered:0,created:0,accepted:0,delivered:0,cancelled:0,rejected:0,count:0,items:0,fees:0,paid:0,refunds:0,card:0,qr:0,cash:0,net:0,average:0};
 const buckets=new Map(),products=new Map(),byMonth=(Date.parse(to)-Date.parse(from))>90*86400000;
 const bucket=t=>{
  if(!t)return null;
  const day=localTime(t).slice(0,10);
  if(day<from||day>to)return null;
  const id=byMonth?day.slice(0,7):day;
  if(!buckets.has(id))buckets.set(id,{date:id,count:0,net:0,refunds:0,fees:0});
  return buckets.get(id);
 };
 for(const o of orders){
  if(Boolean(o.test)!==test)continue;
  if(bucket(o.createdAt)){r.created++;r.ordered+=o.total??o.subtotal+o.delivery}
  if(bucket(o.acceptedAt))r.accepted++;
  if(bucket(o.deliveredAt))r.delivered++;
  if(['rejected','cancelled'].includes(o.status)&&bucket(o.closedAt))r[o.status]++;
  let paid=false;
  for(const p of o.payments||[]){
   const b=bucket(p.at);if(!b)continue;
   if(p.kind==='refund'){
    r.refunds+=p.amount;b.refunds+=p.amount;b.net-=p.amount;
   }else if(p.kind==='payment'&&!paid){
    paid=true;r.paid+=p.amount;r.items+=o.subtotal;r.fees+=o.delivery;r.count++;
    r[o.paidMethod||p.method]+=p.amount;b.count++;b.net+=p.amount;b.fees+=o.delivery;
    for(const line of o.lines){
      const item=products.get(line.id)||{id:line.id,name:line.text.uk.name,qty:0};
      item.qty+=line.qty;products.set(line.id,item);
    }
   }
  }
 }
 r.net=r.paid-r.refunds;r.average=r.count?Math.round(r.paid/r.count):0;
 return {r,series:[...buckets.values()].sort((a,b)=>a.date.localeCompare(b.date)),top:[...products.values()].sort((a,b)=>b.qty-a.qty)};
}
export const fields={created:'Отримано',ordered:'Сума замовлень',accepted:'Прийнято',delivered:'Виконано',cancelled:'Скасовано',rejected:'Відхилено',count:'Оплачено',items:'За товари',fees:'За доставку',paid:'Надійшло',refunds:'Повернено',card:'Термінал',qr:'QR',cash:'Готівка',net:'Чистий виторг',average:'Середній чек'};
export const amount=(k,v)=>['created','accepted','delivered','cancelled','rejected','count'].includes(k)?v:String((v/100).toFixed(2)).replace('.',',');
export function csv({r,series,top},from,to){
 const encode=v=>'"'+String(v).replace(/^(\s*[=+@-])/u,m=>typeof v==='string'&&!/^-[0-9]+,[0-9]{2}$/.test(v)?"'"+m:m).replaceAll('"','""')+'"';
 return '\ufeff'+[['Від',from,'До',to],['Показник','Значення (кількість / EUR)'],...Object.entries(r).map(([k,v])=>[fields[k],amount(k,v)]),[],
 ['Період','Кількість оплат','Доставка EUR','Повернення EUR','Нетто EUR'],...series.map(b=>[b.date,b.count,...['fees','refunds','net'].map(k=>amount(k,b[k]))]),[],
 ['Товар','Кількість'],...top.map(x=>[x.name,x.qty])].map(row=>row.map(encode).join(';')).join('\r\n');
}
