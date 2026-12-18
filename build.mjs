import {mkdir,cp,readdir,access} from 'node:fs/promises';
import {paths} from './static-files.mjs';
const images=['classic','mini','double','vegan','hotdog','syrnyky','cake'].map(i=>'order/assets/'+i+'.webp');
const files=[...paths,...images,'order/assets/leaflet.js','order/assets/leaflet.css','order/assets/wrap.svg','order/assets/manrope.woff2','order/assets/oswald.woff2'];
for(const p of files)await access(p);
await mkdir('public',{recursive:true});
if((await readdir('public')).length)throw Error('Build into a clean public directory');
for(const p of files)await cp(p,'public/'+p);
console.log('Static assets ready',files.length)
