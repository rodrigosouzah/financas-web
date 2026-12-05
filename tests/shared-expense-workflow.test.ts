import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {emptyValues,newProfile,type Workspace} from '../lib/finance.ts';
import {initializeShared,readShared,saveSharedWorkspace,writeShared} from '../lib/shared-store.ts';
import {sharedLineVersion} from '../lib/shared-expenses.ts';

test('approved connection receives expenses, edits and row deletion without an additional approval',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  function prepare(query:string,values:unknown[]=[]):any{
   return {
    bind:(...args:unknown[])=>prepare(query,args),
    execute:()=>{const statement=sql.prepare(query);return statement.columns().length?{results:statement.all(...values as any[])}:{success:true,...statement.run(...values as any[])};},
    run:async()=>({success:true,...sql.prepare(query).run(...values as any[])}),
    first:async()=>sql.prepare(query).get(...values as any[])??null,
    all:async()=>({results:sql.prepare(query).all(...values as any[])}),
   };
  }
  const db:any={prepare,batch:async(stmts:any[])=>{
   sql.exec('BEGIN');
   try{const results=stmts.map(stmt=>stmt.execute());sql.exec('COMMIT');return results;}
   catch(error){sql.exec('ROLLBACK');throw error;}
  }};
  sql.exec('CREATE TABLE finance_workspaces(user_id TEXT PRIMARY KEY,revision INTEGER,payload TEXT,updated_at TEXT)');
  await initializeShared(db);
  const a={userId:'owner',email:'owner@example.invalid',displayName:'Owner'};
  const b={userId:'guest',email:'guest@example.invalid',displayName:'Guest'};
  const p=newProfile('Example');
  p.month='2026-12';
  p.entries=[{id:'one',kind:'expense',posted:true,values:{...emptyValues(),description:'Example expense',mode:'Parcelada',date:'2026-12-01',finalDate:'2027-01-01',amount:'24,00'}}];
  const other={...p.entries[0],id:'two'};
  const state:Workspace={schemaVersion:1,profiles:[{...p,entries:[...p.entries,other]}],activeId:p.id};
  await saveSharedWorkspace(db,a.userId,0,state,'2026-12-01');
  await writeShared(db,a,{action:'invite',email:b.email,alias:'',color:''});
  const connection=(await readShared(db,b)).connections[0].id;
  const share={action:'share',connectionId:connection,profileId:p.id,entryId:'one',first:'2026-12',last:'2027-01',mode:'half',portion:'',leadDays:0};
  await assert.rejects(()=>writeShared(db,a,share));
  await writeShared(db,b,{action:'acceptInvite',id:connection});
  await writeShared(db,a,share);
  const initial=await readShared(db,b);
  assert.equal(initial.bills[0].state,'accepted');
  assert.equal(initial.notices?.[0].kind,'shared');

  // Window and preference saves do not create an expense notification.
  await saveSharedWorkspace(db,a.userId,1,{...state,profiles:[{...state.profiles[0],month:'2027-01'}]},'2026-12-01');
  assert.equal((await readShared(db,b)).notices?.length,1);
  const edited=structuredClone(state);
  edited.profiles[0].entries[0].values.amount='36,00';
  await saveSharedWorkspace(db,a.userId,2,edited,'2026-12-01');
  const current=await readShared(db,b);
  assert.equal(current.bills[0].lines[0].share,900);
  assert.equal(current.notices?.[0].kind,'edited');
  assert.equal((await readShared(db,a)).notices?.length,0);

  const bill=current.bills[0], line=bill.lines[0];
  const change={id:bill.id,month:'2026-12',version:sharedLineVersion(line,line.currency??bill.currency)};
  await writeShared(db,b,{action:'editLine',...change,share:'8,00',date:line.transferDate});
  assert.equal((await readShared(db,a)).notices?.[0].kind,'edited');
  const revised=(await readShared(db,b)).bills[0].lines[0];
  await writeShared(db,b,{action:'markPaid',...change,version:sharedLineVersion(revised,revised.currency??bill.currency)});
  const remove={action:'deleteExpense',profileId:p.id,entryId:'one'};
  await assert.rejects(()=>writeShared(db,b,remove));
  await writeShared(db,a,remove);
  const remaining=JSON.parse(String(sql.prepare('SELECT payload FROM finance_workspaces WHERE user_id=?').get(a.userId)?.payload));
  assert.deepEqual(remaining.profiles[0].entries.map((item:{id:string})=>item.id),['two']);
  const result=await readShared(db,b);
  assert.equal(result.connections[0].state,'accepted');
  assert.equal(result.notices?.[0].kind,'removed');
  assert.equal(result.bills[0].state,'cancelled');
  assert.equal(result.bills[0].lines.length,1);
  assert.ok(result.bills[0].lines[0].paidAt);
 }finally{sql.close();}
});
