import {mkdir,cp,readdir,access,lstat} from 'node:fs/promises';
import {paths} from './static-files.mjs';
const images=['classic','mini','double','vegan','hotdog','syrnyky','cake'].map(i=>'order/assets/'+i+'.webp');
const files=[...paths,...images,'order/assets/leaflet.js','order/assets/leaflet.css','order/assets/wrap.svg','order/assets/manrope.woff2','order/assets/oswald.woff2'];
for(const p of files)await access(p);
await mkdir('public',{recursive:true});
if((await lstat('public')).isSymbolicLink())throw Error('Unexpected public link');
for (const path of await readdir('public',{recursive:true})){
  const stat=await lstat('public/'+path);
  const key=path.replaceAll('\\','/');
  if(stat.isSymbolicLink()||!(stat.isDirectory()?files.some(f=>f.startsWith(key+'/')):files.includes(key))){
    throw Error('Unexpected file in static directory: '+key)
  }
}
for(const p of files)await cp(p,'public/'+p);
console.log('Static assets ready',files.length)
