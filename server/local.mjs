// Node-only integration/preview harness. Never copied to Static Assets or imported
// from the deployed Worker. By default all data and media live only in RAM.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handle} from '../worker.mjs';
import {center} from '../order/data.mjs';

function localD1(db) {
  return {
    prepare(sql) {
      const prepared=()=>db.prepare(sql);
      let params=[];
      return {
        bind(...args) {params=args;return this;},
        first(){return prepared().get(...params)??null;},
        all(){return {results:prepared().all(...params)};},
        run(){const {changes}=prepared().run(...params);return {success:true,meta:{changes}};}
      };
    },
    batch(statements) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result=statements.map(s=>s.run());
        db.exec('COMMIT');
        return result;
      } catch(error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

export function local({
  file=':memory:',now=Date.now,identity=()=>({email:'owner@test.local'}),onError,
  geo=async()=>[{address:'Grote Markt 1, 2000 Antwerpen',point:center}],
  assets=async()=>new Response('Not found',{status:404}),send
}={}) {
  const db=new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys=ON');
  if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='configuration'").get()) {
    db.exec(readFileSync(new URL('../migrations/0001_staging.sql',import.meta.url),'utf8'));
  }
  db.exec('CREATE TABLE IF NOT EXISTS local_kv (url TEXT PRIMARY KEY, bytes BLOB NOT NULL)');
  const tasks=new Set();
  const execution={
    waitUntil(task) { tasks.add(task);task.then(()=>tasks.delete(task),()=>tasks.delete(task)); }
  };
  const env={
    MODE:'staging',DB:localD1(db),ASSETS:{fetch:assets},APP_ORIGIN:'http://localhost',
    OWNER_EMAIL:'owner@test.local',SESSION_SECRET:crypto.randomUUID()+crypto.randomUUID(),
    LIMIT:{limit:async()=>({success:true})}, CONTACT_DAYS:'7',
    MEDIA:{
      async put(url,data){db.prepare('INSERT INTO local_kv VALUES(?,?)').run(url,data);},
      async get(url){return db.prepare('SELECT bytes FROM local_kv WHERE url=?').get(url)?.bytes;},
      async delete(url){db.prepare('DELETE FROM local_kv WHERE url=?').run(url);}
    }
  };
  const hooks={local:true,now,geo,identity,onError,send};
  return {
    db,env,hooks,
    fetch(request){
      if(!['127.0.0.1','localhost','[::1]'].includes(new URL(request.url).hostname))
        return Response.json({error:'FORBIDDEN'},{status:403});
      return handle(request,env,execution,hooks);
    },
    async settled(){await Promise.all([...tasks]);},
    close(){db.close();}
  };
}
