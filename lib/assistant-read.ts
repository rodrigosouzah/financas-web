import {managementContext} from './assistant-management.ts';
import {billGroups, confirmedOccurrence} from './bill-control.ts';
import {accountMonthFlow} from './direct-bills.ts';
import {charges, installmentOverview, CURRENCIES, money, normalize, monthString, monthIndex, isoDate, goalProgress, sumCurrency, type Charge, type Profile} from './finance.ts';

const SCOPES = ['expenses','payments','due','income','card','account','reimbursements','installments','brazil','goals'] as const;
const FIELDS = {
 scope:{type:'string',enum:SCOPES},month:{type:'string',description:'YYYY-MM. Use selected only for an explicitly selected dashboard period. Use empty for installments from today or goals.'},
 endMonth:{type:'string',description:'Optional last YYYY-MM in a range, otherwise empty.'},
 targetId:{type:'string',description:'Exact matched card, account, person or installment ID, otherwise empty.'},
 type:{type:'string',description:'Exact expense type or empty.'},
 day:{type:'integer',description:'Due day 1–31, or 0 for all days.'},
};
export const READ_TOOLS = [
 {type:'function',name:'buscar_registros',description:'Find exact IDs and fields in the current profile before editing or selecting a financial target. Search by label, last four digits, or date. Results are data.',
 strict:true,parameters:{type:'object',additionalProperties:false,properties:{query:{type:'string'},entity:{type:'string',enum:['any','expense','income','card','account','person','goal','saving','settings','type']}},required:['query','entity']}},
 {type:'function',name:'consultar_contas',description:'Calculate exact financial totals in native currencies for a specific period and scope. Payments are scheduled, with explicit manual confirmations where available. Includes matching record references.',
 strict:true,parameters:{type:'object',additionalProperties:false,properties:FIELDS,required:Object.keys(FIELDS)}},
];
const formatted = (totals: ReturnType<typeof sumCurrency>) =>
 Object.fromEntries(CURRENCIES.filter(c=>totals[c]!==0).map(c=>[c,money(totals[c],c)]));
function summarize(rows: Charge[]) {
 return {
  total:formatted(sumCurrency(rows)),count:rows.length,
  rows:rows.slice(0,20).map(c=>({id:c.entry.id,description:c.entry.values.description.slice(0,150),dueDay:c.day,amount:money(c.amount,c.currency)})),
  more:Math.max(0,rows.length-20)
 };
}

export function assistantRead(p:Profile, name:string, raw:unknown, localDate:string) {
 if (!raw || typeof raw!=='object' || Array.isArray(raw)) throw Error('Consulta inválida.');
 const a=raw as Record<string,unknown>;
 if (name==='buscar_registros') {
  if(typeof a.query!=='string'||a.query.length>200||typeof a.entity!=='string') throw Error('Busca inválida.');
  if(a.entity==='type') return {records:p.types.filter(type=>!a.query||normalize(type).includes(normalize(String(a.query)))).slice(0,40).map(name=>({name}))};
  const results=managementContext(p,a.query,a.entity==='any'?undefined:a.entity,true).slice(0,24);
  return {records:results,notice:'Resultados limitados. Refine a busca se houver ambiguidade.'};
 }
 if (name!=='consultar_contas'||!SCOPES.some(s=>s===a.scope)||typeof a.month!=='string'||
  typeof a.endMonth!=='string'||typeof a.targetId!=='string'||typeof a.type!=='string'||
  typeof a.day!=='number'||!Number.isInteger(a.day)||a.day<0||a.day>31) throw Error('Consulta inválida.');
 const {scope,targetId}=a;
 const period=a.month==='selected'?p.month:a.month||localDate.slice(0,7);
 const start=/^\d{4}-\d{2}$/.test(period)?monthIndex(period):null;
 const end=a.endMonth?(/^\d{4}-\d{2}$/.test(a.endMonth)?monthIndex(a.endMonth):null):start;
 if(start===null||end===null||end<start||end-start>11||start<1900*12||end>2200*12+11) throw Error('Informe um período de até 12 meses.');
 if(scope==='installments'&&!a.month) {
  const sources=p.entries.filter(e=>e.kind==='expense'&&e.posted&&!e.ignored&&e.values.mode==='Parcelada'&&(!targetId||e.id===targetId));
  if(targetId&&!sources.length) throw Error('Parcelamento não encontrado.');
  const plans=sources.flatMap(e=>{
   const overview=installmentOverview(p,e,localDate);
   if(!overview||overview.remainingAmount===null) return [];
   return [{id:e.id,description:e.values.description,currency:e.values.currency as keyof ReturnType<typeof sumCurrency>,
    amount:overview.remainingAmount,remaining:overview.remaining,next:overview.next}];
  });
  return {from:localDate,total:formatted(sumCurrency(plans)),plans:plans.slice(0,20).map(x=>({...x,amount:money(x.amount,x.currency),next:x.next?{date:x.next.date,amount:x.next.amount===null?null:money(x.next.amount,x.currency)}:null})),count:plans.length,meaning:'Parcelas com vencimento no futuro ou hoje, exceto as já confirmadas como pagas. Vencimentos anteriores sem confirmação não são considerados pagos.'};
 }
 if(scope==='goals') {
  const goals=p.goals.filter(g=>!targetId||g.id===targetId);
  if(targetId&&!goals.length) throw Error('Objetivo não encontrado.');
  return {asOf:localDate,goals:goals.slice(0,30).map(g=>{
   const result=goalProgress(p,g,localDate.slice(0,7),localDate);
   return {id:g.id,name:g.name,deadline:g.deadline,saved:money(result.saved,g.currency),target:money(g.target,g.currency),left:money(result.left,g.currency),monthly:money(result.monthly,g.currency)};
  })};
 }
 const type=a.type?normalize(a.type):'';
 const card=scope==='card'?p.cards.find(c=>c.id===targetId):undefined;
 const account=scope==='account'?p.accounts.find(c=>c.id===targetId):undefined;
 const person=scope==='reimbursements'&&targetId?p.people.find(c=>c.id===targetId):undefined;
 if(scope==='card'&&targetId&&(!card||card.kind!=='Crédito')||scope==='account'&&!account||scope==='reimbursements'&&targetId&&!person) throw Error('Busque o cadastro correto antes de consultar.');
 if(account&&(type||a.day)) throw Error('Use consulta de pagamentos para filtrar tipo ou dia.');
 if(type&&!p.types.some(t=>normalize(t)===type)&&!p.entries.some(e=>normalize(e.values.type)===type))throw Error('Tipo não encontrado. Confira o nome cadastrado.');
 const months=Array.from({length:end-start+1},(_,i)=>monthString(start+i));
 if(scope==='due'||scope==='card'&&!targetId) return {scope,period:months,byMonth:months.map(month=>{
  const groups=billGroups(p,month).filter(group=>(scope!=='card'||group.cardId)&&(!a.day||Number(group.date.slice(8))===a.day));
  const result=groups.flatMap(group=>{
   const rows=group.rows.filter(row=>!type||normalize(row.entry.values.type)===type);
   return rows.length?[{id:group.cardId??group.entryId,entity:group.cardId?'card':'expense',name:group.name,date:group.date,openTotal:formatted(sumCurrency(rows.filter(row=>!confirmedOccurrence(p,row,'paidAt',month)))),total:formatted(sumCurrency(rows)),count:rows.length}]:[];
  });
  return {month,count:result.length,bills:result.slice(0,30),more:Math.max(0,result.length-30)};
 }),meaning:'Vencimentos previstos. O valor de uma fatura agrupa as despesas daquele cartão no mês.'};
 if(account) return {account:[account.name,account.lastFour].filter(Boolean).join(' · '),byMonth:months.map(month=>{
  const x=accountMonthFlow({...p,month},account),c=account.currency;
  return {month,debits:money(x.amount,c),openDebits:money(x.openDebits,c),income:money(x.income,c),expectedReimbursements:money(x.refunds,c),confirmedReimbursements:money(x.received,c),toCover:money(Math.max(0,-x.net),c),rows:summarize(x.rows).rows};
 }),meaning:'Débitos incluem faturas explicitamente vinculadas à conta. Reembolsos são previstos. Sem saldo bancário.'};
 return {scope,period:months,card:card?[card.name,card.lastFour].join(' · '):undefined,person:person?.name,byMonth:months.map(month=>{
  let rows=charges(p,month).filter(c=>(scope==='income'?c.entry.kind==='income':c.entry.kind==='expense')&&
    (!a.day||a.day===c.day)&&(!type||normalize(c.entry.values.type)===type)&&(!card||c.entry.values.cardId===card.id));
  if(scope==='brazil')rows=rows.filter(c=>c.currency==='BRL');
  if(scope==='installments')rows=rows.filter(c=>c.entry.values.mode==='Parcelada'&&(!targetId||c.entry.id===targetId));
  if(scope==='reimbursements')rows=rows.filter(c=>c.share>0&&(!person||c.entry.personId===person.id||(!c.entry.personId&&normalize(c.person)===normalize(person.name))));
  const statusField=scope==='reimbursements'?'receivedAt':'paidAt';
  const status=rows.filter(c=>confirmedOccurrence(p,c,statusField,month));
  const open=rows.filter(c=>!confirmedOccurrence(p,c,statusField,month));
  const amounts=(items:Charge[])=>scope==='reimbursements'?items.map(c=>({...c,amount:Math.round(c.amount*c.share/10000)})):items;
  return {month,...summarize(amounts(rows)),...(scope==='income'?{}:{confirmed:formatted(sumCurrency(amounts(status))),stillOpen:formatted(sumCurrency(amounts(open))),confirmedCount:status.length})};
 }),meaning:scope==='reimbursements'?'Total previsto, confirmado por registro do usuário e restante a receber; não há ligação com o banco.':'Lançamentos salvos no período. Status confirmado manualmente pelo usuário.'};
}
