// Build-time configuration for a separate, Access-protected workers.dev hostname.
// All identities and secrets are set as runtime bindings in the dashboard.
import {readFile,writeFile} from 'node:fs/promises';
const env=process.env;
const db=env.STAGING_DB_ID||'',kv=env.STAGING_KV_ID||'';
if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(db)||
   !/^[a-f0-9]{32}$/i.test(kv))throw Error('Provide separate STAGING_DB_ID (D1 EU) and STAGING_KV_ID (media) for shaurmania-staging.');
if(env.WORKERS_CI_BRANCH && env.WORKERS_CI_BRANCH!=='codex/shaurmania-staging')throw Error('Unexpected branch');
const c=JSON.parse(await readFile('wrangler.jsonc','utf8'));
if(c.name!=='shaurmania-staging'||c.vars.MODE!=='staging'||c.d1_databases[0].database_name!=='shaurmania-staging'
  ||c.main!=='worker.mjs'||c.assets.run_worker_first!==true||c.routes||c.route)throw Error('Unexpected staging target');
c.d1_databases[0].database_id=db;
c.kv_namespaces[0].id=kv;
c.workers_dev=true;
c.preview_urls=false;
c.keep_vars=true;
c.vars={MODE:'staging',REQUIRE_ACCESS:'true',CONTACT_DAYS:'7'};
await writeFile('.wrangler-staging.json',JSON.stringify(c,null,2)+'\n',{mode:0o600});
console.log('Prepared shaurmania-staging. All routes require Cloudflare Access.');
