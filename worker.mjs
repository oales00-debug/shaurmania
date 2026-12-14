// Cloudflare Worker. Only the server reads Telegram credentials.
import {products, serves, total, message} from './order/data.mjs';
const origin='https://oales00-debug.github.io';
function validText(value,max,min=0){
  return typeof value==='string' && value.trim().length>=min && value.length<=max && !/[\x00-\x1f\x7f]/.test(value);
}
export function valid(order){
  if(!order||typeof order!=='object')return false;
  const {name,phone,extra,address,qty,point}=order;
  return validText(name,70,2)&&validText(phone,24,7)&&/^[+\d ().-]+$/.test(phone)&&/^\d{7,15}$/.test(phone.replace(/\D/g,''))&&
    validText(extra,180)&&validText(address,160,4)&&
    Array.isArray(qty)&&qty.length===products.length&&qty.every(n=>Number.isInteger(n)&&n>=0&&n<=99)&&total(qty)>0&&
    Array.isArray(point)&&point.length===2&&point.every(Number.isFinite)&&point[0]>51&&point[0]<52&&point[1]>4&&point[1]<5&&serves(point);
}
export default {
  async fetch(req,env){
    const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Cache-Control':'no-store'};
    const reply=(status,data={ok:false})=>Response.json(data,{headers,status});
    if(req.method==='GET' && new URL(req.url).pathname==='/ready'){
      return reply(200,{configured:Boolean(env.BOT_TOKEN&&env.CHAT_ID)});
    }
    if(req.headers.get('Origin')!==origin)return reply(403);
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(req.method!=='POST'||req.headers.get('Content-Type')!=='application/json')return reply(400);
    if(!env.BOT_TOKEN||!env.CHAT_ID)return reply(503);
    if(!Number(req.headers.get('Content-Length'))||Number(req.headers.get('Content-Length'))>4096)return reply(413);
    if(!(await env.LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'unknown'})).success)return reply(429);
    const order=await req.json().catch(()=>null);
    if(!valid(order))return reply(400);
    const id=typeof order.id==='string' && /^[A-F0-9]{8}$/.test(order.id)?order.id:crypto.randomUUID().slice(0,8).toUpperCase();
    const date=new Intl.DateTimeFormat('uk-UA',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Brussels'}).format(new Date());
    try{
      const response=await fetch('https://api.telegram.org/bot'+env.BOT_TOKEN+'/sendMessage',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({chat_id:env.CHAT_ID,text:message({...order,id,date}),link_preview_options:{is_disabled:true}}),
        signal:AbortSignal.timeout(10000)
      });
      if(response.ok&&(await response.json()).ok===true)return reply(200,{ok:true,id,date});
    }catch{}
    return reply(502);
  }
};
