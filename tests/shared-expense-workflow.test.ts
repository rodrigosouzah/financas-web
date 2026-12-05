import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {charges,emptyValues,newProfile,type Workspace} from '../lib/finance.ts';
import {initializeShared,readShared,saveSharedWorkspace,writeShared} from '../lib/shared-store.ts';
import {accountMonthFlow} from '../lib/direct-bills.ts';
import {expenseColorTint,paymentShares,receivedExpenseRows,sharedExpenseDisplayIds,sharedLineVersion,sharedPaymentsToSend,sharedPaymentVersion,reimbursementsToReceive} from '../lib/shared-expenses.ts';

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
  p.entries=[{id:'one',kind:'expense',posted:true,values:{...emptyValues(),description:'Example expense',type:'Example type',mode:'Parcelada',date:'2026-12-01',finalDate:'2027-01-01',amount:'24,00'}}];
  const other={...p.entries[0],id:'two',values:{...p.entries[0].values}};
  const state:Workspace={schemaVersion:1,profiles:[{...p,entries:[...p.entries,other]}],activeId:p.id};
  await saveSharedWorkspace(db,a.userId,0,state,'2026-12-01');
  await writeShared(db,a,{action:'invite',email:b.email,alias:'',color:'#1847A8'});
  const connection=(await readShared(db,b)).connections[0].id;
  const share={action:'share',connectionId:connection,profileId:p.id,entryId:'one',first:'2026-12',last:'2027-01',mode:'half',portion:'',leadDays:0};
  await assert.rejects(()=>writeShared(db,a,share));
  await writeShared(db,b,{action:'acceptInvite',id:connection});
  await writeShared(db,a,share);
  const initial=await readShared(db,b);
  assert.equal(initial.bills[0].state,'accepted');
  assert.equal(initial.notices?.[0].kind,'shared');
  const received=receivedExpenseRows(initial.bills,'Todas','',[]);
  assert.deepEqual(received.map(row=>[row.entry.values.date,row.entry.values.amount]),[
   ['2026-12-01','6,00'],['2027-01-01','6,00'],
  ]);
  assert.equal(received[0].entry.values.description,'Example expense');
  assert.equal(received[0].entry.values.type,'Example type');
  assert.equal(received[0].bill.person,'Owner');
  assert.equal(expenseColorTint(received[0].bill.color),'color-mix(in srgb, #1847A8 15%, white)');
  assert.equal(receivedExpenseRows(initial.bills,'Compartilhadas','Owner',[]).length,2);
  assert.equal(receivedExpenseRows(initial.bills,'Parceladas','example type',[]).length,2);
  assert.equal(receivedExpenseRows(initial.bills,'Fixas','',[]).length,0);
  assert.equal(receivedExpenseRows(initial.bills,'Todas','unrelated',[]).length,0);
  const sender=await readShared(db,a);
  const senderProfile=state.profiles[0];
  const chargesForBill=charges(senderProfile).filter(row=>row.entry.id==='one');
  const colored=paymentShares(senderProfile,sender.bills,chargesForBill);
  assert.deepEqual(colored.map(row=>[row.name,row.amount,row.color,row.receives]),[['Guest',600,'#1847A8',true]]);
  assert.equal(paymentShares(senderProfile,sender.bills,chargesForBill,'2026-11').length,0);
  assert.equal(paymentShares({...senderProfile,id:'foreign'},sender.bills,chargesForBill).length,0);
  assert.equal(paymentShares(senderProfile,initial.bills,chargesForBill).length,0);
  const debit={id:'synthetic-debit',name:'Example debit account',currency:'EUR' as const,balance:0,balanceDate:'2026-12-01'};
  const receiving={...debit,id:'synthetic-receiving',name:'Example receiving account'};
  const bankProfile={...senderProfile,accounts:[debit,receiving],entries:senderProfile.entries.map(entry=>
   entry.id==='one'?{...entry,values:{...entry.values,accountId:debit.id}}:entry
  )};
  assert.equal(accountMonthFlow(bankProfile,debit,sender.bills).refunds,600);
  assert.equal(accountMonthFlow(bankProfile,receiving,sender.bills).refunds,0);
  const explicitlyRouted={...bankProfile,people:[{id:'p',name:'Guest',active:true,reimbursementAccounts:{EUR:receiving.id}}]};
  assert.equal(accountMonthFlow(explicitlyRouted,debit,sender.bills).refunds,0);
  const routedRefund=accountMonthFlow(explicitlyRouted,receiving,sender.bills);
  assert.equal(routedRefund.refunds,600);
  assert.equal(routedRefund.openDebits,0);
  assert.equal(routedRefund.pendingRefunds,600);
  assert.deepEqual(routedRefund.refundShares.map(row=>[row.name,row.amount,row.color]),[['Guest',600,'#1847A8']]);
  assert.deepEqual(accountMonthFlow(explicitlyRouted,debit,sender.bills).refundShares,[]);
  const additionalBill={...sender.bills[0],id:'example-second-share',lines:[
   {...sender.bills[0].lines[0],share:400},
  ]};
  const combined=accountMonthFlow(explicitlyRouted,receiving,[...sender.bills,additionalBill]);
  assert.equal(combined.pendingRefunds,1000);
  assert.deepEqual(combined.refundShares.map(row=>row.amount),[1000]);
  const earlyTransfer=sender.bills.map(bill=>({...bill,lines:bill.lines.map((line,index)=>index?line:{...line,transferDate:'2026-11-30'})}));
  const earlyRefund=accountMonthFlow({...bankProfile,month:'2026-11'},debit,earlyTransfer);
  assert.equal(earlyRefund.refunds,600);
  assert.equal(earlyRefund.refundShares[0].amount,earlyRefund.pendingRefunds);
  assert.deepEqual(accountMonthFlow(bankProfile,debit,earlyTransfer).refundShares,[]);
  assert.equal(paymentShares(senderProfile,earlyTransfer,chargesForBill)[0].amount,600);
  const local={
   ...p,people:[{id:'local',name:'Guest',active:true},{id:'other',name:'Example payer',active:true}],
   entries:[
    ...p.entries,
    {...p.entries[0],id:'local',personId:'local',values:{...p.entries[0].values,category:'Guest',share:'25'}},
    {...p.entries[0],id:'local-brl',personId:'other',values:{...p.entries[0].values,category:'Example payer',share:'50',currency:'BRL'}},
   ],
  };
  const expected=reimbursementsToReceive(local,sender.bills,charges(local));
  assert.deepEqual(expected.items.map(item=>[item.name,item.currency,item.amount]),[['Example payer','BRL',600],['Guest','EUR',900]]);
  assert.deepEqual(expected.pending,{EUR:900,BRL:600,USD:0});
  assert.deepEqual(expected.total,{EUR:900,BRL:600,USD:0});
  assert.deepEqual(expected.statement.map(line=>[line.person,line.date,line.amount,line.confirmed]),[
   ['Example payer','2026-12-01',600,false],['Guest','2026-12-01',600,false],['Guest','2026-12-01',300,false],
  ]);
  assert.equal(reimbursementsToReceive(p,initial.bills,charges(p)).pending.EUR,0);
  assert.equal(reimbursementsToReceive({...p,id:'another-profile'},sender.bills,[]).pending.EUR,0);
  assert.equal(reimbursementsToReceive({...p,month:'2026-11'},sender.bills,[]).pending.EUR,0);
  assert.equal(receivedExpenseRows(sender.bills,'Todas','',[]).length,0);
  assert.equal(state.profiles[0].entries[0].values.category,'Individual');
  assert.deepEqual([...sharedExpenseDisplayIds(state.profiles[0],sender.bills)],['one']);
  assert.deepEqual([...sharedExpenseDisplayIds({...state.profiles[0],month:'2027-04'},sender.bills)],['one']);
  assert.equal(sharedExpenseDisplayIds({...state.profiles[0],id:'different-profile'},sender.bills).size,0);
  assert.equal(sharedExpenseDisplayIds(state.profiles[0],initial.bills).size,0);
  const oldReimbursement={...other,values:{...other.values,category:'Casal'}};
  assert.deepEqual([...sharedExpenseDisplayIds({...p,entries:[oldReimbursement]},[])],['two']);
  await writeShared(db,b,{action:'editConnection',id:connection,alias:'',color:'#289BA3'});
  assert.equal((await readShared(db,b)).bills[0].color,'#289BA3');
  assert.equal((await readShared(db,a)).bills[0].color,'#1847A8');

  // Window and preference saves do not create an expense notification.
  await saveSharedWorkspace(db,a.userId,1,{...state,profiles:[{...state.profiles[0],month:'2027-01'}]},'2026-12-01');
  assert.equal((await readShared(db,b)).notices?.length,1);
  const edited=structuredClone(state);
  edited.profiles[0].entries[0].values.amount='36,00';
  await saveSharedWorkspace(db,a.userId,2,edited,'2026-12-01');
  const current=await readShared(db,b);
  assert.equal(current.bills[0].lines[0].share,900);
  assert.equal(receivedExpenseRows(current.bills,'Todas','',[])[0].entry.values.amount,'9,00');
  assert.equal(current.notices?.[0].kind,'edited');
  assert.equal((await readShared(db,a)).notices?.length,0);

  const bill=current.bills[0], line=bill.lines[0];
  const change={id:bill.id,month:'2026-12',version:sharedLineVersion(line,line.currency??bill.currency)};
  await writeShared(db,b,{action:'editLine',...change,share:'8,00',date:line.transferDate});
  assert.equal((await readShared(db,a)).notices?.[0].kind,'edited');
  const revised=(await readShared(db,b)).bills[0].lines[0];
  await writeShared(db,b,{action:'markPaid',...change,version:sharedLineVersion(revised,revised.currency??bill.currency)});
  const afterReceipt=reimbursementsToReceive(p,(await readShared(db,a)).bills,charges(p));
  assert.equal(afterReceipt.pending.EUR,0);
  assert.equal(afterReceipt.received.EUR,800);
  assert.equal(afterReceipt.total.EUR,800);
  const booked=await readShared(db,a);
  const confirmedRefund=accountMonthFlow(bankProfile,debit,booked.bills);
  assert.equal(confirmedRefund.received,800);
  assert.equal(confirmedRefund.pendingRefunds,0);
  assert.deepEqual(confirmedRefund.refundShares,[]);
  assert.deepEqual(afterReceipt.statement.map(line=>[line.amount,line.confirmed]),[[800,true]]);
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
  const history=receivedExpenseRows(result.bills,'Todas','',[]);
  assert.deepEqual(history.map(row=>row.entry.values.amount),['8,00']);
  assert.ok(history[0].line.paidAt);

  // The connected person can pay the original bill. The entry owner's
  // reimbursement then appears under A enviar, without moving the bill.
  const secondShare={...share,entryId:'two',payer:'other',mode:'percent',portion:'25'};
  await assert.rejects(()=>writeShared(db,a,{...secondShare,payer:'unknown'}),/quem paga/);
  await writeShared(db,a,secondShare);
  const debtor=(await readShared(db,a)).bills.find(row=>row.ownEntryId==='two')!;
  const payee=(await readShared(db,b)).bills.find(row=>row.id===debtor.id)!;
  assert.equal(debtor.owes,true);
  assert.equal(debtor.ownProfileId,p.id);
  assert.equal(payee.owes,false);
  assert.equal(payee.ownEntryId,null);
  assert.equal(receivedExpenseRows([payee],'Todas','',[])[0].entry.values.amount,'9,00');
  const toSend=sharedPaymentsToSend([debtor],'2026-12',p.id);
  assert.equal(toSend.totals.EUR,300);
  assert.deepEqual(toSend.items.map(item=>[item.name,item.amount,item.count]),[['Guest',300,1]]);
  assert.equal(sharedPaymentsToSend([debtor],'2026-12','another-profile').totals.EUR,0);
  assert.equal(sharedPaymentsToSend([debtor],'2026-11',p.id).totals.EUR,0);
  assert.equal(sharedPaymentsToSend([payee],'2026-12',p.id).totals.EUR,0);

  const direction={action:'editPayer',id:debtor.id,payer:'owner',previousPayer:'other'};
  await assert.rejects(()=>writeShared(db,b,direction));
  await writeShared(db,a,direction);
  assert.equal((await readShared(db,b)).notices?.[0].kind,'edited');
  const reversed=(await readShared(db,b)).bills.find(row=>row.id===debtor.id)!;
  assert.equal(reversed.owes,true);
  assert.equal(sharedPaymentsToSend([reversed],'2026-12',p.id).totals.EUR,300);
  const mark={action:'markPaid',id:debtor.id,month:'2026-12',version:sharedPaymentVersion(reversed,reversed.lines[0])};
  await assert.rejects(()=>writeShared(db,a,mark));
  await writeShared(db,a,{...direction,payer:'other',previousPayer:'owner'});
  await assert.rejects(()=>writeShared(db,b,mark));
  await assert.rejects(()=>writeShared(db,a,mark),/responsável/);
  await writeShared(db,a,{...mark,version:sharedPaymentVersion(debtor,debtor.lines[0])});
  const afterPayment=(await readShared(db,a)).bills.find(row=>row.id===debtor.id)!;
  assert.equal(sharedPaymentsToSend([afterPayment],'2026-12',p.id).totals.EUR,0);
  assert.equal(sharedPaymentsToSend([afterPayment],'2027-01',p.id).totals.EUR,300);
  await assert.rejects(()=>writeShared(db,a,direction),/antes de registrar/);
  assert.deepEqual(JSON.parse(String(sql.prepare('SELECT payload FROM finance_workspaces WHERE user_id=?').get(a.userId)?.payload)),remaining);
 }finally{sql.close();}
});
