import {test} from 'node:test';
import assert from 'node:assert/strict';

test('Language chooser is shown first on new visits, with Dutch as default',async()=>{
 const entries=new Map();
 let opened,redirect;
 const storage={getItem:k=>entries.get(k)||null,setItem:(k,v)=>entries.set(k,v)};
 globalThis.sessionStorage=storage;
 globalThis.localStorage={getItem:()=>null};
 globalThis.document={documentElement:{},createElement:()=>({setAttribute(){},showModal(){opened=this}}),body:{append(){}}};
 async function visit(path){
   opened=null;
   const address=new URL(path,'https://example.test');
   globalThis.location={href:address.href,pathname:address.pathname,hash:address.hash,replace:u=>redirect=u.href};
   const mod=await import('./common.mjs?visit='+Math.random());
   mod.pick();
   return mod;
 }
 let mod=await visit('/order/');
 assert.equal(mod.lang,'nl');
 assert.match(opened.innerHTML,/data-l="nl"[^>]*autofocus[^>]*>Nederlands.*data-l="fr"[^>]*>Français.*data-l="uk"[^>]*>Українська.*data-l="en"[^>]*>English/);
 for(const flag of ['🇳🇱','🇫🇷','🇺🇦','🇬🇧'])assert.ok(opened.innerHTML.includes(flag));
 assert.doesNotMatch(opened.innerHTML,/↗/);
 entries.set('shaurmania.lang','uk');
 await visit('/order/?lang=uk');
 assert.ok(opened);
 mod.changeLanguage('fr');
 assert.equal(redirect,'https://example.test/order/?lang=fr');
 mod=await visit('/order/?lang=fr');
 assert.equal(mod.lang,'fr');
 assert.equal(opened,null);
 mod=await visit('/order/');
 assert.equal(mod.lang,'fr');
 assert.equal(opened,null);
 entries.clear();
 await visit('/privacy/?lang=uk');
 assert.equal(opened,null);
});
