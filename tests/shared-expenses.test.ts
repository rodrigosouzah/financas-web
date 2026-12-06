import test from 'node:test';
import assert from 'node:assert/strict';
import {deletePerson,emptyValues,newProfile,removeExpenseEntries} from '../lib/finance.ts';
import {buildSharedSchedule,inviteEmail,netBeforePaymentShares,openSharedTransfers,protectedExpenseIds,projectSharedLine,type SharedBill} from '../lib/shared-expenses.ts';

const fixture=()=>{
 const p=newProfile('Example');
 p.month='2026-12';
 p.entries=[{id:'bill',kind:'expense',posted:true,values:{...emptyValues(),description:'Example bill',mode:'Parcelada',date:'2026-12-01',finalDate:'2027-01-01',amount:'240,01'}}];
 return p;
};

test('shared plans use exact installment cents and support deadlines in an earlier month',()=>{
 const p=fixture();
 const a=buildSharedSchedule(p,'bill','2026-12','2027-01','full','',2);
 assert.deepEqual(a.lines.map(line=>line.total),[12001,12000]);
 assert.equal(a.lines[0].transferDate,'2026-11-29');
 assert.deepEqual(buildSharedSchedule(p,'bill','2026-12','2027-01','half','',0).lines.map(line=>line.share),[6001,6000]);
 assert.deepEqual(buildSharedSchedule(p,'bill','2026-12','2027-01','percent','25,00',0).lines.map(line=>line.share),[3000,3000]);
 assert.throws(()=>buildSharedSchedule(p,'bill','2026-12','2027-01','amount','120,01',0),/2027-01/);
 assert.throws(()=>buildSharedSchedule(p,'bill','2026-12','2027-02','full','',0),/não vence/);
 assert.throws(()=>buildSharedSchedule(p,'bill','2026-12','2027-01','full','',31),/antecedência/);
 p.entries[0].values.share='50';
 assert.throws(()=>buildSharedSchedule(p,'bill','2026-12','2027-01','full','',0),/sem duplicar valores/);
 assert.equal(inviteEmail(' Victoria@Example.com '),'victoria@example.com');
});

test('open totals use the transfer month and clear only the installment marked by its payer',()=>{
 const p=fixture();
 const a=buildSharedSchedule(p,'bill','2026-12','2027-01','full','',2);
 const bill:SharedBill={id:'shared',title:a.title,currency:a.currency,owes:true,person:'Other',state:'accepted',
  ownEntryId:null,ownProfileId:null,createdAt:'2026-11-28',lines:a.lines.map(line=>({...line,paidAt:null}))};
 assert.equal(openSharedTransfers([bill],'2026-11',p.id).outgoing[0].share,12001);
 bill.lines[0].paidAt='2026-11-29';
 assert.equal(openSharedTransfers([bill],'2026-11',p.id).outgoing.length,0);
 assert.equal(openSharedTransfers([bill],'2026-12',p.id).outgoing[0].share,12000);
 const owner={...bill,owes:false,ownProfileId:p.id};
 assert.equal(openSharedTransfers([owner],'2026-12','other').incoming.length,0);
 assert.equal(openSharedTransfers([owner],'2026-12',p.id).incoming[0].share,12000);
 assert.equal(openSharedTransfers([{...bill,state:'pending'}],'2026-12',p.id).outgoing.length,0);
});

test('person deletion removes ID, category and legacy couple links while preserving other records',()=>{
 const p=fixture();
 p.people=[{id:'one',name:'Victoria',active:true},{id:'free',name:'Another person',active:false}];
 const entry=p.entries[0];
 for(const row of [{...entry,personId:'one'},{...entry,values:{...entry.values,category:'VICTORIA'}},{...entry,posted:false,values:{...entry.values,category:'Casal'}}]){
  const original={...p,entries:[row]};
  const removed=deletePerson({...original,entries:[row,{...entry,id:'salary',kind:'income'}]},'one');
  assert.deepEqual(removed.entries.map(entry=>entry.id),['salary']);
  assert.deepEqual(removed.people.map(person=>person.id),['free']);
  const updated=deletePerson(original,'free');
  assert.deepEqual(updated.entries,[row]);
  assert.deepEqual(updated.people.map(person=>person.id),['one']);
 }
});

test('bulk deletion retains both registered expenses and active shared proposals',()=>{
 const p=fixture();
 const entry=p.entries[0];
 p.people=[{id:'one',name:'Victoria',active:true}];
 p.entries=[
  {...entry,personId:'one',id:'registered',importId:'retain'},
  {...entry,id:'connected',importId:'retain'}, {...entry,id:'private',importId:'remove'},
  {...entry,id:'salary',kind:'income'},
 ];
 p.imports=['retain','remove'].map(id=>({id,name:id,headers:[],fingerprint:id}));
 p.occurrenceStatus={private:{'2026-12':{paidAt:'2026-12-01'}},connected:{'2026-12':{paidAt:'2026-12-01'}}};
 const bill:SharedBill={id:'shared',title:'Connected',currency:'EUR',owes:false,person:'Other',state:'pending',
  ownEntryId:'connected',ownProfileId:p.id,createdAt:'2026-11-28',lines:[]};
 const keep=protectedExpenseIds(p,[bill]);
 const next=removeExpenseEntries(p,new Set(p.entries.filter(entry=>!keep.has(entry.id)).map(entry=>entry.id)));
 assert.deepEqual(next.entries.map(entry=>entry.id),['registered','connected','salary']);
 assert.deepEqual(next.imports.map(batch=>batch.id),['retain']);
 assert.deepEqual(Object.keys(next.occurrenceStatus!),['connected']);
});

test('shared terms follow source amount, currency and dates without changing a fixed split',()=>{
 const p=fixture();
 const original=buildSharedSchedule(p,'bill','2026-12','2027-01','amount','35,00',2);
 const projected=projectSharedLine(p,'bill',original.lines[0],original.terms);
 assert.equal(projected?.share,3500);
 p.entries[0].values={...p.entries[0].values,amount:'300,00',currency:'BRL',date:'2027-01-03',finalDate:'2027-02-03'};
 const updated=projectSharedLine(p,'bill',original.lines[0],original.terms);
 assert.deepEqual(updated,{sourceMonth:'2026-12',month:'2027-01',billDay:3,transferDate:'2027-01-01',total:15000,share:3500,currency:'BRL',paidAt:null});
});

test('expense coloring uses the linked bank brand and keeps the tint readable',async()=>{
 const {paymentSourceColor}=await import('../lib/banks.ts');
 const {expenseColorTint}=await import('../lib/shared-expenses.ts');
 const cards=[{id:'card',name:'BBVA',lastFour:'1234',currency:'EUR' as const,kind:'Crédito' as const,limit:2000,day:5}];
 const accounts=[{id:'account',name:'Nubank',currency:'BRL' as const,balance:0,balanceDate:'2026-12-01'}];
 const brands=[{id:'bbva',name:'BBVA',aliases:[],color:'004481'},{id:'nubank',name:'Nubank',aliases:[],color:'820AD1'}];
 assert.equal(paymentSourceColor(brands,cards,accounts,{cardId:'card',accountId:'account'}),'004481');
 assert.equal(paymentSourceColor(brands,cards,accounts,{cardId:'',accountId:'account'}),'820AD1');
 assert.equal(paymentSourceColor(brands,cards,accounts,{cardId:'',accountId:''}),undefined);
 assert.equal(expenseColorTint('#004481'),'color-mix(in srgb, #004481 15%, white)');
 assert.equal(expenseColorTint('invalid'),undefined);
});

test('BBVA debit cards and direct account payments use the light blue payment color',async()=>{
 const {paymentSourceColor}=await import('../lib/banks.ts');
 const brand={id:'bbva',name:'BBVA',aliases:['Banco Bilbao Vizcaya Argentaria'],color:'00288F'};
 const credit={id:'credit',name:'BBVA',lastFour:'0001',currency:'EUR' as const,kind:'Crédito' as const,limit:2000,day:5};
 const debit={...credit,id:'debit',name:'BBVA Débito',lastFour:'0002',kind:'Débito' as const,limit:0};
 const account={id:'account',name:'Banco Bilbao Vizcaya Argentaria',currency:'EUR' as const,balance:0,balanceDate:'2026-12-01'};
 const color=(cardId:string,accountId:string)=>paymentSourceColor([brand],[credit,debit],[account],{cardId,accountId});
 assert.equal(color('credit',''),'00288F');
 assert.equal(color('debit',''),'63ADEE');
 assert.equal(color('','account'),'63ADEE');
 assert.equal(paymentSourceColor([], [debit], [], {cardId:'debit',accountId:''}),'63ADEE');
});

test('net amounts subtract displayed shares in the gross currency and require a positive gross',()=>{
 const first={id:'a',name:'Example A',amount:99887,currency:'EUR' as const,receives:true};
 const second={id:'b',name:'Example B',amount:5000,currency:'BRL' as const,receives:true};
 assert.deepEqual(netBeforePaymentShares([first],{amount:242176,currency:'EUR'}),{EUR:142289});
 assert.deepEqual(netBeforePaymentShares([first,second],{totals:{EUR:242176,BRL:15000,USD:0}}),{EUR:142289,BRL:10000});
 assert.deepEqual(netBeforePaymentShares([second],{amount:242176,currency:'EUR'}),{});
 assert.deepEqual(netBeforePaymentShares([first],{amount:0,currency:'EUR'}),{});
 assert.deepEqual(netBeforePaymentShares([first,second],{euro:242176,rates:null}),{});
 assert.deepEqual(netBeforePaymentShares([first,second],{euro:242176,rates:{
  date:'2026-12-01',fetchedAt:'2026-12-01',perEuro:{EUR:1,BRL:5},source:'ECB',
 }}),{EUR:141289});
});
