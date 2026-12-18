// Local demo only. Never include this adapter in the Cloudflare bundle.
import {createServer} from 'node:http';
import {resolve,extname,join,sep} from 'node:path';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {local} from './server/local.mjs';
import {paths} from './static-files.mjs';
const root=fileURLToPath(new URL('.',import.meta.url));
const port=Number(process.env.PORT||8787),host='127.0.0.1:'+port;
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.svg':'image/svg+xml'};
async function assets(request){
 const path=new URL(request.url).pathname;
 const name=path.slice(1)+(path.endsWith('/')?'index.html':'');
 if(!paths.includes(name)&&!/^order\/assets\/[a-zA-Z0-9._-]+$/.test(name))return new Response('Not found',{status:404});
 const type=types[extname(name)];
 if(!type||!resolve(root,name).startsWith(root))return new Response('Not found',{status:404});
 try{
  return new Response(await readFile(join(root,name)),{headers:{'Content-Type':type,'Cache-Control':'no-store'}})
 }catch{
  // The text-only development snapshot reuses existing public menu photos and fonts.
  if(/\.(png|webp|woff2)$/.test(name))return Response.redirect('https://oales00-debug.github.io/shaurmania/'+name,302);
  return new Response('Not found',{status:404})
 }
}
const start=Date.now();
const role=process.env.DEMO_ROLE||'owner';
if(!['owner','kitchen','courier'].includes(role))throw Error('Unknown local role');
const app=local({assets,identity:()=>({email:role+'@test.local'}),now:()=>Date.parse('2026-12-17T15:00:00Z')+(Date.now()-start)});
const server=createServer(async(req,res)=>{
 try{
  if(req.headers.host!==host||!req.url.startsWith('/')||req.url.startsWith('//')){res.writeHead(403);res.end();return}
  const url=new URL(req.url,'http://'+host);
  if(url.host!==host){res.writeHead(403);res.end();return}
  if(['/admin','/order','/privacy'].includes(url.pathname)){res.writeHead(302,{Location:url.pathname+'/'+url.search});res.end();return}
  const chunks=[];let n=0;
  for await(const b of req){n+=b.length;if(n>1100000){res.writeHead(413);res.end();return}chunks.push(b)}
  const input=new Request(url,{method:req.method,headers:req.headers,body:n?Buffer.concat(chunks):undefined});
  const result=await app.fetch(input);
  const headers=Object.fromEntries(result.headers);
  if(headers['set-cookie'])headers['set-cookie']=result.headers.getSetCookie();
  res.writeHead(result.status,headers);res.end(Buffer.from(await result.arrayBuffer()))
 }catch(e){console.error(e.name);res.writeHead(500);res.end()}
});
server.listen(port,'127.0.0.1',()=>console.log('TEST http://'+host+'/order/ • http://'+host+'/admin/'));
server.on('close',()=>app.close());
