// Build without a package install. Only relative ES modules with named exports
// and the explicit web asset list are accepted. Test adapters are never imported.
export function build(read, store=false) {
  const sources=[
  "admin/index.html",
  "admin/panel.css",
  "admin/panel.mjs",
  "admin/reports.mjs",
  "app.js",
  "common.css",
  "common.mjs",
  "copy.mjs",
  "index.html",
  "order/addresses.mjs",
  "order/data.mjs",
  "order/deurne.mjs",
  "order/index.html",
  "order/menu.mjs",
  "order/shop.mjs",
  "order/style.css",
  "order/ui.mjs",
  "privacy/index.html",
  "privacy/notice.mjs",
  "shared.mjs",
  "style.css"
];
  const media={
  "cake.png": "af9759e1569f459c28bac1c239f4526dcb07f2b5",
  "classic.png": "0dc97dde496480fd3b5e03922c6e1b1080d6b842",
  "double.png": "e32e7e67449c690942778515ccaea9f05371b651",
  "hotdog.png": "faf7f21476381d634b4762d6823de8445f49cb77",
  "mini.png": "41bb8669566b824a0d837bcddbdc8f21c922f18d",
  "order/assets/cake.webp": "4423e58b88f4d1c54429b689118cb810a79742dc",
  "order/assets/classic.webp": "9622211f8b395f64514561cc9e6d56d3bb708bec",
  "order/assets/double.webp": "ddb136b6622f34554b8f13799f2e723dd95456f1",
  "order/assets/hotdog.webp": "b29dd9e4b9e8f44f8555121b2c046da442c308e5",
  "order/assets/leaflet.css": "2961b7618a57617d1015d31d2094c425c3d86ce9",
  "order/assets/leaflet.js": "a3bf693d0fcaff885cc5f21b3a699aaa567b3533",
  "order/assets/manrope.woff2": "939a05768cbb87d8572369eca8726b0b78de4263",
  "order/assets/mini.webp": "5eabfd6cb6e9cab537835b4dabc49bb538c43efe",
  "order/assets/oswald.woff2": "dbabadd5c91448a42654a556124a933659e09d79",
  "order/assets/syrnyky.webp": "f5a9f8a70c347579a839dcbd65c1641eb48106e7",
  "order/assets/vegan.webp": "ebcd5ef4a63a7d45f93bfa8937dec77e9eb220ee",
  "order/assets/wrap.svg": "000f88e8b3a772a0fa34f8d83e5e84e5ec90f0ab",
  "syrnyky.png": "8d0c237827311c0707dc3154149604338d75f1a9",
  "vegan.png": "5e71bc1102fa4af8ff34d2dc613b12fb28bb0c22"
};
  const rev='8ad028a1599d03ea23e1ec9d3fe3cb4e80b95676';
  if(store){
    for(const path of ['index.html','app.js','style.css'])sources.splice(sources.indexOf(path),1);
    for(const path of Object.keys(media))if(!path.startsWith('order/assets/'))delete media[path];
  }
  const schema=[store?'store/0001_store':'0001_staging','0002_devices'].flatMap(n=>read('migrations/'+n+'.sql')
    .replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean)
    .map(s=>s.replace(/^CREATE (TABLE|(?:UNIQUE )?INDEX) (?!IF NOT EXISTS )/,'CREATE $1 IF NOT EXISTS ')));
  if(schema.some(sql=>!/^CREATE (TABLE|(?:UNIQUE )?INDEX) IF NOT EXISTS /.test(sql)))throw Error('Non-additive migration');
  const resources={files:media,source:rev,embedded:Object.fromEntries(sources.map(p=>[p,read(p)])),schema};
  let code='',browser=false;
  const slots=new Map();
  function include(p){
    if(slots.has(p))return slots.get(p);
    if(browser&&!sources.includes(p))throw Error('Blocked client import '+p);
    if(!browser&&!/^(?:server\/[a-z]+|worker|order\/(?:data|deurne|menu)|copy|shared|deploy\/resources)\.mjs$/.test(p)||p==='server/local.mjs')throw Error('Blocked import '+p);
    const index='m'+slots.size;
    slots.set(p,index);
    if(p==='deploy/resources.mjs'){
      code+='const '+index+'='+JSON.stringify(resources)+';\n';
      return index;
    }
    let file=read(p),exports=[];
    file=file.replace(/^import (.+?) from ['"](.+?)['"];?$/gm,(_,what,rel)=>{
      const parts=p.split('/').slice(0,-1);
      for(const bit of rel.split('/'))if(bit==='..')parts.pop();else if(bit!=='.')parts.push(bit);
      const slot=include(parts.join('/'));
      return 'const '+what.replace(/\s+as\s+/g,':')+'='+slot+(what.startsWith('{')?'':'.default')+';';
    });
    file=file.replace(/^export default /gm,()=>{exports.push('default:moduleDefault');return 'const moduleDefault='});
    file=file.replace(/^export const \[([\w,$ ]+)\]/gm,(_,list)=>{exports.push(...list.split(',').map(x=>x.trim()));return 'const ['+list+']'});
    file=file.replace(/^export ((?:async )?(?:class|function|const) ([\w$]+))/gm,(_,decl,k)=>{exports.push(k);return decl});
    if(/^(?:import|export) /m.test(file))throw Error('Unsupported declaration in '+p);
    code+='// '+p+'\nconst '+index+'=('+(p==='order/shop.mjs'?'async ':'')+'()=>{\n'+file+'\nreturn {'+exports.join(',')+'};\n})();\n';
    return index;
  }
  if(store){
    // Deliver the complete shopping page as one ES module. Keep staff and server modules outside it.
    browser=true;
    const shop=include('order/shop.mjs');
    resources.embedded['order/shop.mjs']=code+'await '+shop+';\n';
    slots.clear();browser=false;
  }
  code=store?'// SHAURMANIA public order store v2\n':'// SHAURMANIA · PRIVATE TEST · dashboard build v3\n';
  const main=include(store?'server/store.mjs':'server/dashboard.mjs');
  return code+'export default '+main+'.default;\n// end SHAURMANIA dashboard\n';
}
