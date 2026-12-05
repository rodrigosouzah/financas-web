import test from 'node:test';
import assert from 'node:assert/strict';
import {newProfile,emptyValues,parseMoney,parseShare,monthIndex,entrySchedule,installmentEndDate,installmentPlan,installmentOverview,editInstallment,installmentDetails,expenseTableAmounts,charges,cardSummary,accountForecast,goalProgress,editValue,validateEntry,validateWorkspace,renameType,convert,type Entry,type Profile} from '../lib/finance.ts';
const idx=(s:string)=>monthIndex(s)!;
function entry(patch:Partial<Entry['values']>={},kind:Entry['kind']='expense'):Entry{return{id:crypto.randomUUID(),kind,posted:true,values:{...emptyValues(),description:'Model test',amount:'100,00',date:'01/11/2026',accountId:'a',...patch}};}
function profile():Profile{const p=newProfile('Model test');p.month='2026-11';p.accounts=[{id:'a',name:'Test account',currency:'EUR',balance:100000,balanceDate:'2026-11-01'}];return p;}
test('strict integer cents and percentages',()=>{assert.equal(parseMoney('R$ 1.234,56'),123456);assert.equal(parseMoney('1,234.56','dot'),123456);assert.equal(parseMoney('(12,34)'),-1234);assert.equal(parseMoney('1,234'),null);assert.equal(parseMoney('1.2.3,45'),null);assert.equal(parseShare('50%'),5000);assert.equal(parseShare('100,01'),null);});
test('all installment cents add to principal, including tiny principals',()=>{for(const cents of [1,2,5,10000,99999])for(const n of [2,3,6,12,360]){const e=entry({mode:'Parcelada',amount:(cents/100).toFixed(2).replace('.',','),finalDate:`01/${String((10+n-1)%12+1).padStart(2,'0')}/${2026+Math.floor((10+n-1)/12)}`});const values=Array.from({length:n},(_,i)=>entrySchedule(e,idx('2026-11')+i).amount);assert.equal(values.reduce((s,x)=>s+x,0),cents);assert.ok(values.every(x=>x>=0));assert.equal(entrySchedule(e,idx('2026-11')+n).amount,0);assert.equal(entrySchedule(e,idx('2026-10')).amount,0);}});
test('a custom monthly installment is preserved in account forecasts and backups',()=>{
 const p=profile();
 const e=entry({mode:'Parcelada',date:'12/11/2026',finalDate:'12/01/2027',monthlyInstallment:'33,00'});
 p.entries=[e];
 assert.deepEqual(validateEntry(p,e),[]);
 assert.deepEqual(['2026-11','2026-12','2027-01','2027-02'].map(month=>accountForecast(p,p.accounts[0],month)?.expense),[3300,3300,3400,0]);
 const restored=validateWorkspace({schemaVersion:1,profiles:[p],activeId:p.id});
 assert.equal(restored.profiles[0].entries[0].values.monthlyInstallment,'33,00');
 assert.throws(()=>editValue(p,e,'amount','66,00'),/última parcela/);
 p.entries=[{...e,values:{...e.values,monthlyInstallment:'50,00'}}];
 assert.match(validateEntry(p,p.entries[0]).join(),/última parcela/);
 assert.deepEqual(charges(p),[]);
});
test('monthly amount and count save an exact schedule with a clamped end date',()=>{
 const plan=installmentPlan('31/01/2027','2','125,45');
 if('error' in plan)assert.fail(plan.error);
 assert.deepEqual(plan,{finalDate:'2027-02-28',amount:'250,90',monthlyInstallment:'125,45'});
 const e=entry({mode:'Parcelada',date:'31/01/2027',...plan});
 assert.deepEqual(validateEntry(profile(),e),[]);
 assert.deepEqual([idx('2027-01'),idx('2027-02'),idx('2027-03')].map(month=>entrySchedule(e,month).amount),[12545,12545,0]);
 assert.ok('error' in installmentPlan('31/01/2027','2.5','125,45'));
 assert.ok('error' in installmentPlan('31/02/2027','2','125,45'));
 assert.ok('error' in installmentPlan('31/01/2027','2','0'));
 assert.ok('error' in installmentPlan('31/01/2027','360','999999999,99'));
});
test('editing an installment count recalculates dates and cents without creating another entry',()=>{
 const p=profile();
 const e=entry({mode:'Parcelada',date:'31/01/2027',finalDate:'2027-03-31',amount:'100,00',monthlyInstallment:'33,00'});
 p.entries=[e];
 const unchanged=editInstallment(p,e,'31/01/2027','3','33,00');
 assert.equal(unchanged.values.amount,'100,00');
 const moved=editValue(p,e,'date','28/02/2027');
 assert.equal(moved.values.amount,'100,00');
 assert.equal(moved.values.finalDate,'2027-04-28');
 const updated=editInstallment(p,e,'31/01/2027','2','45,53');
 assert.equal(updated.id,e.id);
 assert.equal(updated.values.amount,'91,06');
 assert.equal(updated.values.finalDate,'2027-02-28');
 assert.deepEqual(installmentDetails(updated),{count:2,monthly:4553});
 const confirmed={...p,occurrenceStatus:{[e.id]:{'2027-01':{paidAt:'2027-01-31',paidAmount:3300,currency:'EUR' as const}}}};
 assert.throws(()=>editInstallment(confirmed,e,'31/01/2027','2','45,53'),/já confirmadas/);
 assert.equal(editInstallment(confirmed,e,'31/01/2027','2','33,00').values.amount,'66,00');
 assert.throws(()=>editValue(confirmed,e,'date','01/02/2027'),/já confirmadas/);
});
test('expense amount and installment total stay separate through schedule rounding',()=>{
 const plan=entry({mode:'Parcelada',date:'31/01/2027',finalDate:'2027-03-31',amount:'100,00',monthlyInstallment:'33,00'});
 assert.deepEqual(expenseTableAmounts(plan,'2027-01'),{value:3300,total:10000});
 assert.deepEqual(expenseTableAmounts(plan,'2027-03'),{value:3400,total:10000});
 assert.deepEqual(expenseTableAmounts(plan,'2027-04'),{value:null,total:10000});
 assert.deepEqual(expenseTableAmounts(entry({mode:'Avulsa',amount:'25,00'}),'2027-01'),{value:2500,total:null});
 assert.deepEqual(expenseTableAmounts(entry({mode:'Fixa',amount:'25,00'}),'2027-01'),{value:2500,total:null});
});
test('installment overview follows the actual day independently of the selected month',()=>{
 const p=profile();
 p.month='2027-05';
 const e=entry({mode:'Parcelada',date:'10/10/2026',finalDate:installmentEndDate('10/10/2026',6),amount:'600,00'});
 assert.deepEqual(installmentOverview(p,e,'2026-12-05'),{
  count:6,remaining:4,previous:2,remainingAmount:40000,previousAmount:20000,
  next:{date:'2026-12-10',amount:10000},lastDue:'2027-03-10'
 });
 assert.equal(installmentOverview(p,e,'2026-12-10')?.remaining,4);
 assert.equal(installmentOverview(p,e,'2026-12-11')?.remaining,3);
 assert.equal(installmentOverview(p,e,'2027-03-10')?.remaining,1);
 assert.equal(installmentOverview(p,e,'2027-03-11')?.remaining,0);
 const draft={...e,values:{...e.values,amount:''}};
 assert.equal(installmentOverview(p,draft,'2026-12-05')?.remaining,4);
 assert.equal(installmentOverview(p,draft,'2026-12-05')?.remainingAmount,null);
});
test('installments restore the original due day after a shorter month and use card invoice dates',()=>{
 const p=profile();
 const e=entry({mode:'Parcelada',date:'31/01/2027',finalDate:installmentEndDate('31/01/2027',3),amount:'100,00',monthlyInstallment:'33,00'});
 assert.equal(installmentEndDate('31/01/2028',2),'2028-02-29');
 assert.equal(e.values.finalDate,'2027-03-31');
 assert.deepEqual(installmentOverview(p,e,'2027-02-28')?.next,{date:'2027-02-28',amount:3300});
 assert.deepEqual(installmentOverview(p,e,'2027-03-01')?.next,{date:'2027-03-31',amount:3400});
 assert.equal(installmentOverview(p,e,'2027-03-01')?.remainingAmount,3400);
 p.cards=[{id:'card',name:'Test',lastFour:'1234',currency:'EUR',kind:'Crédito',day:5,limit:100000}];
 const cardExpense={...e,values:{...e.values,accountId:'',cardId:'card'}};
 assert.deepEqual(installmentOverview(p,cardExpense,'2027-02-06')?.next,{date:'2027-03-05',amount:3400});
});
test('installment overview keeps confirmed import payments out of the upcoming total',()=>{
 const e=entry({mode:'Parcelada',date:'12/11/2026',finalDate:'12/01/2027'});
 const start=idx('2026-11');
 e.legacy={start,final:start+2,count:3,paid:1,remaining:2,monthly:3300,debt:6000,reference:start,
  schedule:[{month:start,number:1,amount:3300},{month:start+1,number:2,amount:3300},{month:start+2,number:3,amount:3400}]};
 const overview=installmentOverview(profile(),e,'2026-12-05');
 assert.equal(overview?.previous,0);
 assert.equal(overview?.remaining,2);
 assert.equal(overview?.remainingAmount,6700);
});
test('monthly only, gross expenses retained, reimbursements separate and stable',()=>{const p=profile();p.people=[{id:'person',name:'Test person',active:true}];let e=editValue(p,entry({cardId:'deleted',accountId:''}),'category','Casal');p.entries=[e];assert.equal(charges(p).length,1);assert.equal(charges(p)[0].amount,10000);assert.equal(charges(p)[0].share,5000);assert.match(validateEntry(p,e).join(),/excluído/);assert.equal(charges(p,'2026-12').length,0);p.people[0].active=false;p.people.push({id:'new-person',name:'Another person',active:true});assert.equal(charges(p)[0].person,'Test person');});
test('month navigation does not release confirmed card limit',()=>{const p=profile();const c={id:'c',name:'Test bank',lastFour:'1234',kind:'Crédito' as const,currency:'EUR' as const,limit:200000,day:5};p.cards=[c];p.entries=[entry({mode:'Parcelada',amount:'900,00',finalDate:'01/01/2027',cardId:'c',accountId:''})];assert.equal(cardSummary(p,c).due,30000);assert.equal(cardSummary(p,c,'2027-02').due,0);assert.equal(cardSummary(p,c,'2027-02').used,90000);assert.equal(cardSummary(p,c).available,110000);});
test('confirmed bank debt and direct-debit credit commitment remain distinct',()=>{const p=profile();const c={id:'c',name:'Test bank',lastFour:'1234',kind:'Crédito' as const,currency:'EUR' as const,limit:100000,day:5};p.cards=[c];const e=entry({mode:'Parcelada',amount:'600,00',finalDate:'01/12/2026'});e.legacy={start:idx('2026-11'),final:idx('2026-12'),count:6,paid:4,remaining:2,monthly:11000,debt:19000,reference:idx('2026-11'),creditCardId:'c'};p.entries=[e];assert.equal(charges(p)[0].amount,11000);assert.equal(cardSummary(p,c).due,0);assert.equal(cardSummary(p,c).used,19000);assert.equal(entrySchedule(e,idx('2027-01')).debt,19000);});
test('account forecast is cumulative after the reported end-of-day balance',()=>{const p=profile();p.entries=[entry({date:'01/11/2026',amount:'999,00'}),entry({date:'12/11/2026',mode:'Fixa'}),{...entry({date:'01/11/2026',mode:'Fixa',amount:'200,00'},'income'),timing:'endMinus2'},entry({date:'12/11/2026',amount:'100,00',currency:'BRL'})];assert.deepEqual(accountForecast(p,p.accounts[0]),{balance:110000,income:20000,expense:10000});assert.equal(accountForecast(p,p.accounts[0],'2026-12')?.balance,120000);assert.equal(accountForecast(p,p.accounts[0],'2026-10'),null);assert.equal(charges(p,'2028-02').find(c=>c.entry.kind==='income')?.day,27);});
test('goals use assigned savings without duplicating reserve',()=>{const p=profile();const g={id:'g',name:'Test goal',target:100000,currency:'EUR' as const,deadline:'2027-01-01',createdAt:'2026-11-01'};p.goals=[g];p.savings=[{id:'s',date:'2026-11-01',currency:'EUR',amount:10000,goalId:''}];assert.equal(goalProgress(p,g).saved,0);p.savings[0].goalId='g';assert.equal(goalProgress(p,g).saved,10000);assert.equal(goalProgress(p,g).monthly,30000);assert.equal(p.savings.reduce((s,x)=>s+x.amount,0),10000);});
test('type rename preserves data and color, malformed backups rejected',()=>{const p=profile();p.entries=[entry({type:'Mercado'})];const next=renameType(p,'Mercado','Groceries','336699');assert.equal(next.entries[0].values.type,'Groceries');assert.equal(next.colors.groceries,'336699');const state={schemaVersion:1 as const,profiles:[next],activeId:next.id};assert.equal(validateWorkspace(state).profiles.length,1);assert.throws(()=>validateWorkspace({...state,profiles:[{...next,cards:[{id:'bad'}]}]}));assert.throws(()=>validateWorkspace({...state,profiles:[{...next,savings:[{id:'x',amount:NaN}]}]}));assert.throws(()=>validateWorkspace({...state,profiles:[next,next]}));});
test('currency conversion uses published reference cross-rate',()=>{const rates={date:'2026-11-06',fetchedAt:'2026-11-08',source:'ECB' as const,perEuro:{EUR:1,BRL:6,USD:1.2}};assert.equal(convert(60000,'BRL','EUR',rates),10000);assert.equal(convert(10000,'EUR','USD',rates),12000);assert.equal(convert(10000,'BRL','EUR',null),null);});
