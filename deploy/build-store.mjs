import {readFileSync,writeFileSync} from 'node:fs';
import {build} from './pack.mjs';
const root=new URL('../',import.meta.url);
const result=build(p=>readFileSync(new URL(p,root),'utf8').replace(/\r\n/g,'\n').trimEnd()+'\n',true);
writeFileSync(new URL('store-worker.mjs',import.meta.url),result);
console.log('Production storefront',Buffer.byteLength(result),'bytes');
