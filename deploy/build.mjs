import {readFileSync,writeFileSync} from 'node:fs';
import {build} from './pack.mjs';
const root=new URL('../',import.meta.url);
const result=build(p=>readFileSync(new URL(p,root),'utf8').replace(/\r\n/g,'\n').trimEnd()+'\n');
writeFileSync(new URL('staging-worker.mjs',import.meta.url),result);
console.log('Dashboard build',Buffer.byteLength(result),'bytes');
