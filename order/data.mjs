import deurne from './deurne.mjs';
import {menu} from './menu.mjs';
export const center=[51.2211,4.3997];
export const boundary=deurne.map(([x,y])=>[y,x]);
export const products=['classic','double','mini','vegan','hotdog','cola','tea','water','syrnyky','cake'];
export const prices=[12,17,8,11,5.5,3,3,3,4,4.5];
export const names=m=>[...m.names,m.hotName,...m.drinkNames,...m.dessertNames];
export const total=qty=>qty.reduce((sum,n,i)=>sum+n*prices[i],0);
export function distance([y,x],[a,b]){
  const rad=Math.PI/180;
  const h=Math.sin((a-y)*rad/2)**2 + Math.cos(y*rad)*Math.cos(a*rad)*Math.sin((b-x)*rad/2)**2;
  return 12742000*Math.asin(Math.sqrt(h));
}
export function serves([y,x]){
  if(distance([y,x],center)<=5000)return true;
  let inside=false;
  for(let i=0,j=deurne.length-1;i<deurne.length;j=i++){
    const [xi,yi]=deurne[i], [xj,yj]=deurne[j];
    if((yi>y)!==(yj>y) && x<(xj-xi)*(y-yi)/(yj-yi)+xi)inside=!inside;
  }
  return inside;
}
export function message({qty,name,phone,extra,address,point,id,date}){
  const items=names(menu.uk).map((label,i)=>qty[i] && (i<4?'Шаурма ':'')+label+' × '+qty[i]+' — €'+prices[i]*qty[i]).filter(Boolean);
  return ['SHAURMANIA №'+id+' • '+date,name,phone,...items,'Разом за страви: €'+total(qty),address,extra,'https://maps.google.com/?q='+point.join(',')].filter(Boolean).join('\n');
}
