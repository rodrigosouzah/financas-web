import {confirmedOccurrence} from './bill-control.ts';
import {sharedTransfers,type PaymentShare,type SharedBill} from './shared-expenses.ts';
import {beneficiary,normalize,charges,validateEntry,type Profile,type BankAccount,type Entry} from './finance.ts';
/** A funding account on a credit-card purchase does not make it a direct debit. */
export function isDirectAccountExpense(p:Profile,entry:Entry){
 if(entry.kind!=='expense')return false;
 const {cardId,accountId}=entry.values;
 return cardId?p.cards.some(card=>card.id===cardId&&card.kind==='Débito'):!!accountId;
}

export function directAccountBills(p:Profile){const due=new Map(charges(p).filter(c=>c.entry.kind==='expense').map(c=>[c.entry.id,c]));return p.entries.filter(e=>e.posted&&!e.ignored&&isDirectAccountExpense(p,e)).map(entry=>({entry,account:p.accounts.find(a=>a.id===entry.values.accountId),card:p.cards.find(c=>c.id===entry.values.cardId),charge:due.get(entry.id)??null,errors:validateEntry(p,entry)}));}

/** Full selected-month outflow; balance-date cutoffs apply only to balance forecasts. */
export function accountMonthDebits(p:Profile,account:BankAccount){const linked=charges(p).filter(c=>c.entry.kind==='expense'&&c.entry.values.accountId===account.id),rows=linked.filter(c=>c.currency===account.currency);return{amount:rows.reduce((sum,c)=>sum+c.amount,0),count:rows.length,rows,foreign:linked.filter(c=>c.currency!==account.currency)};}

/** Expected reimbursements are routed to the registered person's receiving account. */
export function accountMonthFlow(p:Profile,account:BankAccount,bills:SharedBill[]=[]){
 const debits=accountMonthDebits(p,account),all=charges(p),incomes=all.filter(c=>c.entry.kind==='income'&&c.entry.values.accountId===account.id),incomeRows=incomes.filter(c=>c.currency===account.currency);
 const openRows=debits.rows.filter(c=>!confirmedOccurrence(p,c,'paidAt'));
 const openDebits=openRows.reduce((sum,c)=>sum+c.amount,0);
 const acceptedSources=new Set(bills.flatMap(bill=>bill.ownProfileId===p.id&&bill.ownEntryId&&bill.state==='accepted'&&bill.lines.some(line=>line.month===p.month)?[bill.ownEntryId]:[]));
 const local=all.filter(c=>c.entry.kind==='expense'&&c.share>0&&!acceptedSources.has(c.entry.id)).flatMap(c=>{const person=c.entry.personId?p.people.find(person=>person.id===c.entry.personId):p.people.find(person=>normalize(person.name)===normalize(beneficiary(p,c.entry)));if(!person)return[];const destination=person.reimbursementAccounts?.[c.currency]||c.entry.values.accountId;if(destination!==account.id)return[];return[{personKey:'local:'+person.id,currency:c.currency,amount:Math.round(c.amount*c.share/10000),person:person.name,color:undefined,received:confirmedOccurrence(p,c,'receivedAt')}];});
 const connected=sharedTransfers(bills,p.month,p.id).flatMap(line=>{
  if(line.owes) return [];
  const source=line.ownEntryId?p.entries.find(entry=>entry.id===line.ownEntryId):undefined;
  const matches=p.people.filter(person=>normalize(person.name)===normalize(line.person));
  const person=matches.length===1?matches[0]:undefined;
  const sourceAccount=source?p.accounts.find(account=>account.id===source.values.accountId):undefined;
  const sameCurrency=p.accounts.filter(account=>account.currency===line.currency);
  const destination=person?.reimbursementAccounts?.[line.currency]||sourceAccount?.id||(sameCurrency.length===1?sameCurrency[0].id:undefined);
  if(destination!==account.id)return [];
  return [{personKey:line.connectionId?'connected:'+line.connectionId:'name:'+normalize(line.person),currency:line.currency,amount:line.share,person:line.person,color:line.color,received:!!line.paidAt}];
 });
 const routed=[...local,...connected];
 const refundRows=routed.filter(c=>c.currency===account.currency),income=incomeRows.reduce((sum,c)=>sum+c.amount,0),refunds=refundRows.reduce((sum,c)=>sum+c.amount,0);
 const pendingByPerson=new Map<string,PaymentShare>();
 let received=0,pendingRefunds=0;
 for(const row of refundRows){
  if(row.received){received+=row.amount;continue;}
  if(row.amount<=0)continue;
  pendingRefunds+=row.amount;
  const person=pendingByPerson.get(row.personKey);
  if(person)person.amount+=row.amount;
  else pendingByPerson.set(row.personKey,{id:row.personKey,name:row.person,color:row.color,currency:row.currency,amount:row.amount,receives:true});
 }
 const refundShares=[...pendingByPerson.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
 return{...debits,openRows,openDebits,income,incomeRows,refunds,received,pendingRefunds,refundShares,net:income+refunds-debits.amount,foreign:[...debits.foreign,...incomes.filter(c=>c.currency!==account.currency),...routed.filter(c=>c.currency!==account.currency)]};
}
