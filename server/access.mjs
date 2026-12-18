import {check, Failure, first, normalizeEmail} from './core.mjs';

const utf8 = new TextEncoder();
const keyCache = new Map();

function decode(segment) {
  const b64=segment.replace(/-/g,'+').replace(/_/g,'/');
  return Uint8Array.from(atob(b64), c=>c.charCodeAt(0));
}
const parsePart = segment=>JSON.parse(new TextDecoder().decode(decode(segment)));

export async function accessEmail(request, env) {
  const issuer = env.ACCESS_ISSUER;
  check(/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) && env.ACCESS_AUD, 403, 'FORBIDDEN');
  const raw=request.headers.get('Cf-Access-Jwt-Assertion')||'';
  try {
    const parts=raw.split('.');
    if(parts.length!==3||raw.length>16384) throw Error();
    const [head,body,sig]=parts, header=parsePart(head), claims=parsePart(body);
    const now=Date.now()/1000;
    if(header.alg!=='RS256' || typeof header.kid!=='string' || !header.kid ||
       claims.iss!==issuer || ![claims.aud].flat().includes(env.ACCESS_AUD) ||
       !Number.isFinite(claims.exp) || claims.exp<=now ||
       (claims.nbf!=null && (!Number.isFinite(claims.nbf)||claims.nbf>now+5)) ||
       (claims.iat!=null && (!Number.isFinite(claims.iat)||claims.iat>now+60))) throw Error();
    let bundle=keyCache.get(issuer);
    if(!bundle || bundle.until<=now) {
      const response=await fetch(issuer+'/cdn-cgi/access/certs',{signal:AbortSignal.timeout(4000),redirect:'manual'});
      if(!response.ok) throw Error();
      const {keys}=await response.json();
      bundle={keys,until:now+300};
      keyCache.set(issuer,bundle);
    }
    const jwk=bundle.keys.find(k=>k.kty==='RSA'&&k.kid===header.kid);
    const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
    if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(sig),utf8.encode(head+'.'+body))) throw Error();
    return normalizeEmail(claims.email);
  } catch {
    throw new Failure(403,'FORBIDDEN');
  }
}

export async function staff(ctx) {
  const {request,env,hooks,db}=ctx;
  const email=hooks.identity ? normalizeEmail((await hooks.identity(request))?.email) :
    ctx.verifiedEmail || await accessEmail(request,env);
  const user=await first(db,'SELECT email,role FROM staff WHERE email=?',email);
  check(user,403,'FORBIDDEN');
  return user;
}

// Never persist raw customer tokens or identifiers in the operational order table.
export async function hash(ctx, purpose, value) {
  const secret=ctx.env.SESSION_SECRET;
  check(typeof secret==='string' && secret.length>=32,503,'UNAVAILABLE');
  const key=await (ctx.key ??= crypto.subtle.importKey('raw',utf8.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']));
  const signed=await crypto.subtle.sign('HMAC',key,utf8.encode(purpose+'\n'+value));
  return btoa(String.fromCharCode(...new Uint8Array(signed)));
}

export function session(ctx, allowCreate=false) {
  const name=ctx.hooks.local?'sm_test':'__Host-sm';
  const token=(ctx.request.headers.get('cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1);
  if (/^[0-9a-f]{64}$/.test(token)) return {token,headers:{}};
  check(allowCreate,401,'SESSION');
  const value=(crypto.randomUUID()+crypto.randomUUID()).replaceAll('-','');
  return {token:value,headers:{'Set-Cookie':name+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400'+(ctx.hooks.local?'':'; Secure')}};
}

export async function checkoutAccess(ctx) {
  const key=ctx.request.headers.get('Idempotency-Key')||'';
  check(/^[A-Za-z0-9_-]{32,100}$/.test(key));
  const {token}=session(ctx);
  return {keyHash:await hash(ctx,'idempotency',key),sessionHash:await hash(ctx,'session',token)};
}

export async function limit(ctx, key) {
  const ip=ctx.request.headers.get('CF-Connecting-IP') || 'unknown';
  const binding=ctx.env.LIMIT;
  check(binding,503,'UNAVAILABLE');
  check((await binding.limit({key:key+':'+ip})).success,429,'RATE_LIMIT');
}
