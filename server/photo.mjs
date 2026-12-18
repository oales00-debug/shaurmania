import {check,bytes,event,stmt} from './core.mjs';

const chars=(u,i)=>String.fromCharCode(...u.subarray(i,i+4));
const u24=(u,i)=>u[i]+u[i+1]*256+u[i+2]*65536;

// Chromium canvas WebP files may include a browser-generated ICC profile.
// Remove only a bounded leading ICCP chunk. The strict parser below still
// checks the image dimensions, frame count and absence of EXIF/XMP.
export function stripProfile(u){
  if(u.length<38||chars(u,12)!=='VP8X'||!(u[20]&0x20))return u;
  const view=new DataView(u.buffer,u.byteOffset,u.byteLength);
  check(view.getUint32(4,true)===u.length-8 && view.getUint32(16,true)===10 && chars(u,30)==='ICCP');
  const n=view.getUint32(34,true),end=38+n+(n%2);
  check(n>0&&n<=65536&&end+8<=u.length);
  const picture=new Uint8Array(30+u.length-end);
  picture.set(u.subarray(0,30));picture.set(u.subarray(end),30);
  picture[20]&=~0x20;
  new DataView(picture.buffer).setUint32(4,picture.length-8,true);
  return picture;
}

// Accept only the still WebP emitted after client-side resize/re-encode.
// Reject animation, metadata and unrecognised chunks rather than storing originals.
export function dimensions(u) {
  const view=new DataView(u.buffer,u.byteOffset,u.byteLength);
  const u32=i=>view.getUint32(i,true);
  check(u.length>=26 && chars(u,0)==='RIFF' && u32(4)===u.length-8 && chars(u,8)==='WEBP');
  let canvas, frame, alpha=false;
  for(let i=12;i<u.length;) {
    check(i+8<=u.length&&!frame);
    const kind=chars(u,i), len=u32(i+4), off=i+8;
    i=off+len+(len%2);
    check(len>0 && i<=u.length);
    if(kind==='VP8X') {
      check(off===20 && len===10 && (u[off]&~0x10)===0);
      canvas=[1+u24(u,off+4),1+u24(u,off+7)];
    } else if (kind==='ALPH') {
      check(canvas && !alpha);
      alpha=true;
    } else if(kind==='VP8 ') {
      check(len>10 && !(u[off]&1) && u24(u,off+3)===0x2a019d);
      frame=[view.getUint16(off+6,true)&0x3fff,view.getUint16(off+8,true)&0x3fff];
    } else if(kind==='VP8L') {
      check(!alpha && len>5 && u[off]===0x2f);
      const packed=u32(off+1);
      check((packed>>>29)===0);
      frame=[1+(packed&0x3fff),1+((packed>>>14)&0x3fff)];
    } else check(false);
  }
  check(frame && frame.every((n,i)=>n>=1 && n<=2048 && (!canvas||canvas[i]===n)));
  return frame;
}
export async function upload(ctx) {
  const {env,request,user,db}=ctx;
  check(user.role==='owner',403,'FORBIDDEN');
  check(request.headers.get('Content-Type')==='image/webp',415);
  const data=stripProfile(await bytes(request,1048576));
  const [width,height]=dimensions(data);
  const url='/media/'+crypto.randomUUID()+'.webp';
  const at=ctx.now();
  await env.MEDIA.put(url,data);
  try {
    await db.batch([stmt(db,'INSERT INTO media(url,width,height,createdAt) VALUES(?,?,?,?)',url,width,height,at),
      event(db,at,user.email,'photo',null,null,url)]);
  } catch(err) {
    await env.MEDIA.delete(url).catch(()=>{});
    throw err;
  }
  return {url};
}

export async function photo(env,path) {
  check(/^\/media\/[a-f0-9-]{36}\.webp$/.test(path),404,'NOT_FOUND');
  let data=await env.MEDIA.get(path,'arrayBuffer');
  const delayed=!data;
  if(delayed){
    const menu=await env.DB.prepare('SELECT document FROM menu WHERE id=1').first();
    const older=menu&&JSON.parse(menu.document)._previous?.[path];
    if(older)data=await env.MEDIA.get(older,'arrayBuffer');
  }
  check(data,404,'NOT_FOUND');
  return new Response(data,{headers:{'Content-Type':'image/webp','X-Content-Type-Options':'nosniff',
    'Cache-Control':delayed?'private,no-store':'private,max-age=31536000,immutable'}});
}
