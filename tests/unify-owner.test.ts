import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {newProfile,type Workspace} from '../lib/finance.ts';
import {initializeShared,saveSharedWorkspace} from '../lib/shared-store.ts';
import {initializeReports} from '../lib/assistant-reports.ts';
import {combineOwnerWorkspaces,OWNER_EMAIL,unifyOwner} from '../lib/unify-owner.ts';

test('combines accounts without duplicating identical profiles or losing divergent profiles',()=>{
 const a=newProfile('Example');
 const b={...a,name:'Alternate version'};
 const c=newProfile('Second profile');
 const state=combineOwnerWorkspaces({schemaVersion:1,profiles:[b,c],activeId:b.id},{schemaVersion:1,profiles:[a],activeId:a.id});
 assert.equal(state.activeId,a.id);
 assert.deepEqual(state.profiles.map(p=>p.name),['Example','Alternate version (e-mail)','Second profile']);
 assert.equal(new Set(state.profiles.map(p=>p.id)).size,3);
 assert.equal(combineOwnerWorkspaces({schemaVersion:1,profiles:[a],activeId:a.id},{schemaVersion:1,profiles:[a],activeId:a.id}).profiles.length,1);
});

test('one atomic merge preserves both workspaces and moves device, report and shared access once',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  function prepare(query:string,values:unknown[]=[]):any{
   return {
    bind:(...args:unknown[])=>prepare(query,args),
    execute:()=>{const statement=sql.prepare(query);return statement.columns().length?{results:statement.all(...values as any[])}:{success:true,...sql.prepare(query).run(...values as any[])};},
    run:async()=>({success:true,...sql.prepare(query).run(...values as any[])}),
    first:async()=>sql.prepare(query).get(...values as any[])??null,
   };
  }
  const db:any={prepare,batch:async(stmts:any[])=>{
   sql.exec('BEGIN');
   try{const results=stmts.map(stmt=>stmt.execute());sql.exec('COMMIT');return results;}
   catch(error){sql.exec('ROLLBACK');throw error;}
  }};
  sql.exec(`CREATE TABLE finance_workspaces(user_id TEXT PRIMARY KEY, revision INTEGER, payload TEXT, updated_at TEXT);
   CREATE TABLE finance_native_devices(id TEXT PRIMARY KEY,user_id TEXT);
   CREATE TABLE finance_access(user_id TEXT PRIMARY KEY,email TEXT,status TEXT);
   CREATE TABLE finance_roles(user_id TEXT PRIMARY KEY,role TEXT,bootstrap_key TEXT UNIQUE);
   INSERT INTO finance_roles VALUES ('canonical','superuser','initial-owner'),('original','superuser',NULL);
   INSERT INTO finance_native_devices VALUES ('device','original');`);
  sql.prepare('INSERT INTO finance_access VALUES (?,?,?)').run('original',OWNER_EMAIL,'approved');
  await initializeShared(db);
  await initializeReports(db);
  sql.exec(`INSERT INTO finance_share_connections VALUES ('link','original','owner@example.invalid','Example','friend@example.invalid','friend','Friend','accepted','2026-12-01','2026-12-01');
   INSERT INTO finance_share_appearance VALUES ('link','original','Friend','FFFFFF');
   INSERT INTO finance_assistant_reports VALUES ('report','original','question','reply','test','2026-12-01','open');`);
  const workspace=(name:string):Workspace=>{const profile=newProfile(name);return {schemaVersion:1,profiles:[profile],activeId:profile.id};};
  const source=workspace('Original');
  sql.prepare('INSERT INTO finance_workspaces VALUES (?,?,?,?)').run('original',9,JSON.stringify(source),'2026-12-01');
  sql.prepare('INSERT INTO finance_workspaces VALUES (?,?,?,?)').run('canonical',2,JSON.stringify(workspace('Email')),'2026-12-01');
  assert.equal(await unifyOwner(db,'canonical','unknown'),false);
  assert.equal(await unifyOwner(db,'canonical','original'),true);
  assert.equal(await unifyOwner(db,'canonical','original'),true);
  const merged=sql.prepare("SELECT * FROM finance_workspaces WHERE user_id='canonical'").get()!;
  assert.equal(merged.revision,10);
  assert.deepEqual(sql.prepare("SELECT revision FROM finance_owner_merge_backup ORDER BY revision").all().map(row=>row.revision),[2,9]);
  assert.deepEqual(JSON.parse(String(merged.payload)).profiles.map((p:{name:string})=>p.name),['Original','Email']);
  assert.equal(JSON.parse(String(merged.payload)).activeId,source.activeId);
  assert.equal(sql.prepare("SELECT revision FROM finance_workspaces WHERE user_id='original'").get()?.revision,9);
  assert.equal(sql.prepare("SELECT user_id FROM finance_native_devices").get()?.user_id,'canonical');
  assert.equal(sql.prepare("SELECT user_id FROM finance_assistant_reports").get()?.user_id,'canonical');
  assert.equal(sql.prepare("SELECT inviter FROM finance_share_connections").get()?.inviter,'canonical');
  assert.equal(sql.prepare("SELECT user_id FROM finance_share_appearance").get()?.user_id,'canonical');
  await assert.rejects(()=>saveSharedWorkspace(db,'original',9,source,'2026-12-01'));
  assert.equal(sql.prepare("SELECT revision FROM finance_workspaces WHERE user_id='original'").get()?.revision,9);
 }finally{sql.close();}
});
