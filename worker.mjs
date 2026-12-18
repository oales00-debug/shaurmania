import {check,Failure,json,body} from './server/core.mjs';
import {initialize,saveConfig} from './server/config.mjs';
import {photo,upload} from './server/photo.mjs';
import {shopMenu,shopQuote,createOrder,status} from './server/orders.mjs';
import {adminState,changeOrder} from './server/admin.mjs';
import {staff,accessEmail} from './server/access.mjs';
import {maintenance} from './server/notifications.mjs';

function context(env,hooks={}) {
  return {env,db:env.DB,hooks,now:hooks.now||Date.now};
}

async function serve(ctx) {
  const {request,env,hooks}=ctx;
  const url=new URL(request.url);
  const path=url.pathname;
  const get=request.method==='GET';
  const post=request.method==='POST';
  // Reject ambiguous encoded paths before passing them to a static handler.
  check(!/[%\\]/.test(path)&&!path.includes('//'),404,'NOT_FOUND');
  const storefront=hooks.storefront===true&&env.MODE==='production';
  if(storefront){
    check(url.protocol==='https:'&&url.origin===env.APP_ORIGIN,403,'FORBIDDEN');
    if(hooks.pairedPrincipal)ctx.verifiedEmail=hooks.pairedPrincipal;
  }else if(!hooks.local){
    check(env.MODE==='staging' && url.origin===env.APP_ORIGIN && url.protocol==='https:',403,'FORBIDDEN');
    // The test worker on a shared hostname fails closed, even before Access is
    // attached in the dashboard. Never trust an unsigned email header.
    if(hooks.pairedPrincipal){
      // Only the separate dashboard entrypoint can supply a validated device.
      ctx.verifiedEmail=hooks.pairedPrincipal;
    } else if(url.hostname.endsWith('.workers.dev') || env.REQUIRE_ACCESS==='true'){
      ctx.verifiedEmail=await accessEmail(request,env);
    }
  }
  if(post) {
    check(request.headers.get('Origin')===url.origin,403,'FORBIDDEN');
    check(!['cross-site','same-site'].includes(request.headers.get('Sec-Fetch-Site')),403,'FORBIDDEN');
  }
  if(get && (path==='/shaurmania' || path.startsWith('/shaurmania/'))) {
    url.pathname=path.slice('/shaurmania'.length)||'/';
    return Response.redirect(url.href,302);
  }
  if(get && path.startsWith('/media/')) return photo(env,path);
  const admin=/^\/(?:api\/)?admin(?:\/|$)/i.test(path);
  const api=path==='/api'||path.startsWith('/api/');
  if(api||admin) {
    check((storefront||env.MODE==='staging') && env.DB && env.OWNER_EMAIL,503,'UNAVAILABLE');
    if(!storefront)await initialize(ctx);
    if(admin){
      check(!storefront||ctx.verifiedEmail,401,'SESSION');
      ctx.user=await staff(ctx);
    }
  }
  if(!api && (get||request.method==='HEAD')) {
    const response=await env.ASSETS.fetch(request);
    if(!admin)return response;
    const wrapped=new Response(response.body,response);
    wrapped.headers.set('Cache-Control','private, no-store');
    wrapped.headers.set('Referrer-Policy','no-referrer');
    wrapped.headers.set('X-Frame-Options','DENY');
    return wrapped;
  }
  if(get && path==='/api/menu') return shopMenu(ctx);
  if(get && path==='/api/status') return status(ctx);
  if(post && path==='/api/quote') return shopQuote(ctx,await body(request));
  if(post && path==='/api/orders') return createOrder(ctx,await body(request));
  if(get && path==='/api/admin/state') return json(await adminState(ctx,url));
  if(post && path==='/api/admin/photo') return json(await upload(ctx),201);
  if(post && path==='/api/admin/config') return json(await saveConfig(ctx,await body(request,512*1024)));
  const match=path.match(/^\/api\/admin\/orders\/([A-F0-9]{12}|P-\d{1,15})$/);
  if(post && match) return json(await changeOrder(ctx,match[1],await body(request)));
  throw new Failure(404,'NOT_FOUND');
}

// Internal hooks are supplied by the calling entrypoint, never by HTTP input.
export async function handle(request,env,execution,hooks={}) {
  const ctx={...context(env,hooks),request,defer:task=>execution.waitUntil(task)};
  try { return await serve(ctx); }
  catch(err) {
    if(err instanceof Failure)return json({error:err.message},err.status);
    hooks.onError?.(err);
    return json({error:'UNAVAILABLE'},503);
  }
}

export default {
  fetch(request,env,execution) {return handle(request,env,execution);},
  async scheduled(_event,env) {
    if(env.MODE==='staging')await maintenance(context(env));
  }
};
