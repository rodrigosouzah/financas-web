import test from 'node:test';
import assert from 'node:assert/strict';
import {charges,emptyValues,money,newProfile, type Entry} from '../lib/finance.ts';
import {assistantRead} from '../lib/assistant-read.ts';
import {previewPlan,type PlanCommand} from '../lib/assistant-plan.ts';
import {signReceipt,verifyReceipt} from '../lib/assistant-receipt.ts';
import {billGroups,changeOccurrence,confirmedOccurrence,occurrenceStatus,overdueBills,upcomingBills} from '../lib/bill-control.ts';
import {dashboardWidgets} from '../lib/widgets.ts';
import {requestAssistant} from '../lib/assistant-provider.ts';

function fixture(){
 const profile=newProfile('Sample');
 profile.month='2026-12';
 profile.accounts=[{id:'acct',name:'Test credit union',lastFour:'1234',currency:'EUR',balance:0,balanceDate:'2026-11-01',balanceKnown:false}];
 profile.cards=[{id:'card',name:'Test card',lastFour:'4321',kind:'Crédito',currency:'EUR',limit:200000,day:5}];
 profile.people=[{id:'person',name:'Lia',active:true}];
 function row(id:string,description:string,values:Partial<Entry['values']>):Entry{
  return {id,kind:'expense',posted:true,values:{...emptyValues(),description,amount:'100,00',date:'2026-12-01',...values}};
 }
 profile.entries=[
  row('ticket','Ticket',{amount:'270,00',type:'Viagens',mode:'Parcelada',date:'2026-11-01',finalDate:'2027-01-01',cardId:'card'}),
  row('groceries','Groceries',{amount:'35,00',type:'Mercado',cardId:'card'}),
  row('rent','Rent',{mode:'Fixa',date:'2026-12-09',accountId:'acct'}),
  {...row('pending','Pending',{amount:'900,00',cardId:'card'}),posted:false}
 ];
 return profile;
}
const nonce='a0aaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', date='2026-12-01';
const cmd=(operation:PlanCommand['operation'],entity:PlanCommand['entity'],targetId:string,fields:Record<string,string>,reference=''):PlanCommand=>({operation,entity,targetId,reference,fields:Object.entries(fields).map(([field,value])=>({field,value}))});

test('overdue reminders exclude credit card invoices and retain unpaid direct payments',()=>{
 const p={...fixture(),month:'2026-11'};
 assert.deepEqual(overdueBills(p,'2026-12-05'),[]);
 assert.deepEqual(overdueBills(p,'2026-12-09'),[]);
 assert.deepEqual(overdueBills(p,'2026-12-10').map(group=>[group.date,group.openTotals.EUR]),[['2026-12-09',10000]]);
 assert.equal(billGroups(p,'2026-12').find(group=>group.cardId==='card')?.openTotals.EUR,12500);
 const paid=changeOccurrence(p,['rent'],'2026-12','paidAt','2026-12-10',true);
 assert.deepEqual(overdueBills(paid,'2026-12-11'),[]);
 assert.deepEqual(overdueBills(paid,'2027-01-02'),[]);
 assert.ok(dashboardWidgets({widgets:['calendar'],widgetCatalogVersion:4}).includes('overdue'));
 assert.deepEqual(dashboardWidgets({widgets:['calendar','refunds'],widgetCatalogVersion:5}),['calendar','refunds','sharedPayments']);
 assert.deepEqual(dashboardWidgets({widgets:['calendar'],widgetCatalogVersion:6}),['calendar']);
 assert.deepEqual(dashboardWidgets({widgets:['payments','upcoming','calendar'],widgetCatalogVersion:6}),['payments','calendar']);
});

test('assistant retries a short provider limit and reports quota without retrying',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const rate=()=>Response.json({error:{code:'rate_limit_exceeded'}},{status:429});
 const quota=()=>Response.json({error:{code:'insufficient_quota'}},{status:429});
 let reply=quota();
 const fetch=t.mock.method(globalThis,'fetch',async()=>reply);
 assert.equal((await requestAssistant({})).limit,'quota');
 assert.equal(fetch.mock.callCount(),1);
 reply=rate();
 const pending=requestAssistant({});
 await new Promise(resolve=>setImmediate(resolve));
 reply=Response.json({status:'completed'});
 t.mock.timers.tick(1000);
 assert.equal((await pending).response.ok,true);
 assert.equal(fetch.mock.callCount(),3);
});

test('read tools use the requested month and group exact card and direct bills',()=>{
 const p=fixture();
 const read=(scope:string,month:string,extra={})=>assistantRead(p,'consultar_contas',{scope,month,endMonth:'',targetId:'',type:'',day:0,...extra},date) as any;
 assert.deepEqual(read('expenses','2026-11').byMonth[0].total,{EUR:money(9000)});
 assert.deepEqual(read('expenses','selected',{type:'Mercado'}).byMonth[0].total,{EUR:money(3500)});
 const bills=read('card','selected').byMonth[0].bills;
 assert.equal(bills.length,1);
 assert.equal(bills[0].date,'2026-12-05');
 assert.deepEqual(bills[0].total,{EUR:money(12500)});
 assert.equal(read('due','selected').byMonth[0].count,2);
 assert.equal(read('installments','').plans[0].remaining,2);
 assert.throws(()=>read('expenses','2026-11',{type:'Unregistered'}),/Tipo não encontrado/);
 assert.equal((assistantRead(p,'buscar_registros',{query:'nonexistent',entity:'card'},date) as any).records.length,0);
});
test('a linked proposal previews and applies atomically with deterministic IDs',()=>{
 const p=fixture();
 const request=[
  cmd('create','account','',{name:'Revolut',lastFour:'5678',currency:'EUR'},'new_account'),
  cmd('create','income','',{description:'Salary',amount:'1200,00',currency:'EUR',mode:'Fixa',date,timing:'endMinus2',accountId:'@new_account'})
 ];
 const {next,review}=previewPlan(p,request,1,nonce,date);
 assert.equal(p.accounts.length,1);
 assert.equal(next.accounts.length,2);
 assert.equal(next.entries.at(-1)?.values.accountId,next.accounts.at(-1)?.id);
 assert.ok(review.items[1].changes.some(c=>c.after.includes('Revolut')));
 assert.deepEqual(previewPlan(p,review.commands,1,nonce,date).next,next);
 assert.throws(()=>previewPlan(p,[...request,cmd('create','card','',{name:'No details'})],1,nonce,date),/Ação 3/);
 assert.equal(p.entries.length,4);
});
test('changing a payment method previews its implicit removal of the prior link',()=>{
 const {review,next}=previewPlan(fixture(),[cmd('update','expense','groceries',{accountId:'acct'})],2,nonce,date);
 assert.ok(review.items[0].changes.some(c=>c.field==='Cartão'&&c.before.includes('4321')&&!c.after));
 assert.equal(next.entries.find(e=>e.id==='groceries')?.values.cardId,'');
});
test('confirming December removes the bill from open totals only and preserves January',()=>{
 const p=fixture();
 const {next,review}=previewPlan(p,[cmd('confirm','card','card',{month:'2026-12',kind:'payment'})],1,nonce,date);
 assert.equal(review.affected,2);
 assert.equal(review.needsPaymentWord,true);
 assert.equal(billGroups(next,'2026-12')[0].totals.EUR,12500);
 assert.equal(billGroups(next,'2026-12')[0].openTotals.EUR,0);
 assert.equal(occurrenceStatus(next,'ticket','2027-01').paidAt,undefined);
 assert.ok(upcomingBills(next,date).some(b=>b.cardId==='card'&&b.date==='2027-01-05'));
 const reverted=changeOccurrence(next,['ticket'],'2026-12','paidAt',date,false);
 assert.equal(billGroups(reverted,'2026-12')[0].openTotals.EUR,9000);
 assert.equal(billGroups(p,'2026-12')[0].openTotals.EUR,12500);
});
test('signed confirmations expire and bind exact changes, profile, owner and revision',async()=>{
 const secret='fixture-key';
 const receipt={userId:'owner',profileId:'profile',revision:7,nonce,date,expiresAt:2000,commands:[cmd('delete','card','card',{})]};
 const signature=await signReceipt(secret,receipt);
 assert.equal(await verifyReceipt(secret,receipt,signature,1500),true);
 assert.equal(await verifyReceipt(secret,receipt,signature,2001),false);
 for(const patch of [{userId:'other'},{profileId:'another'},{revision:8},{commands:[]}])assert.equal(await verifyReceipt(secret,{...receipt,...patch},signature,1500),false);
});

test('a confirmation never silently covers a revised amount',()=>{
 const p=fixture();
 const paid=changeOccurrence(p,['groceries'],'2026-12','paidAt',date,true);
 assert.equal(occurrenceStatus(paid,'groceries').paidAmount,3500);
 assert.equal(confirmedOccurrence(paid,charges(paid).find(c=>c.entry.id==='groceries')!,'paidAt'),true);
 const revised={...paid,entries:paid.entries.map(e=>e.id==='groceries'?{...e,values:{...e.values,amount:'45,00'}}:e)};
 assert.equal(billGroups(revised)[0].openTotals.EUR,13500);
});

test('creating a past installment leaves it open and payment requires a separate proposal',()=>{
 const p=fixture();
 const expense=cmd('create','expense','',{description:'MacBook',mode:'Parcelada',amount:'90,55',amountBasis:'monthly',
  installmentCount:'36',date:'2026-09-05',accountId:'acct',currency:'EUR'});
 const created=previewPlan(p,[expense],1,nonce,date);
 const id=created.review.items[0].id;
 assert.equal(created.review.needsPaymentWord,false);
 assert.equal(occurrenceStatus(created.next,id,'2026-12').paidAt,undefined);
 const payment=cmd('confirm','expense',id,{month:'2026-12',kind:'payment'});
 assert.throws(()=>previewPlan(p,[expense,payment],1,nonce,date),/separadamente/);
 const confirmed=previewPlan(created.next,[payment],2,nonce,date);
 assert.equal(confirmed.review.needsPaymentWord,false);
 assert.equal(occurrenceStatus(confirmed.next,id,'2026-12').paidAmount,9055);
 assert.equal(occurrenceStatus(confirmed.next,id,'2027-01').paidAt,undefined);
});
