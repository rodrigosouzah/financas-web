import {charges, dateParts, monthIndex, monthString, sumCurrency, isoDate, type OccurrenceStatus, type Charge, type Profile} from './finance.ts';

export function billGroups(p:Profile, month=p.month) {
 const groups=new Map<string,{key:string;date:string;name:string;cardId?:string;entryId?:string;rows:Charge[]}>();
 for(const charge of charges(p,month)){
  const entry=charge.entry;
  if(entry.kind!=='expense')continue;
  const card=p.cards.find(card=>card.id===entry.values.cardId&&card.kind==='Crédito');
  const date=month+'-'+String(charge.day).padStart(2,'0');
  const key=card?'card:'+card.id+':'+date:'expense:'+entry.id+':'+date;
  let group=groups.get(key);
  if(!group){
   group={key,date,name:card?card.name+' · '+card.lastFour:entry.values.description,cardId:card?.id,entryId:card?undefined:entry.id,rows:[]};
   groups.set(key,group);
  }
  group.rows.push(charge);
 }
 return [...groups.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name)).map(group=>({...group,
  totals:sumCurrency(group.rows),openTotals:sumCurrency(group.rows.filter(row=>!confirmedOccurrence(p,row,'paidAt',month))),
  openCount:group.rows.filter(row=>!confirmedOccurrence(p,row,'paidAt',month)).length,
 }));
}

export function upcomingBills(p:Profile, asOf:string) {
 const index=monthIndex(p.month);
 if(index===null||!dateParts(asOf))return [];
 const selected=asOf.slice(0,7)===p.month;
 const months=selected&&index<2200*12+11?[p.month,monthString(index+1)]:[p.month];
 const open=months.flatMap(month=>billGroups(p,month)).filter(group=>group.openCount>0);
 return [...open.filter(group=>group.date>=asOf),...open.filter(group=>group.date<asOf)];
}

export function overdueBills(p:Profile, asOf:string) {
 const date=isoDate(asOf);
 if(!date)return [];
 return billGroups(p,date.slice(0,7)).filter(group=>!group.cardId&&group.date<date&&group.openCount>0);
}

export function pruneOccurrenceHistory(p:Profile):Profile {
 if(!p.occurrenceStatus)return p;
 const ids=new Set(p.entries.map(entry=>entry.id));
 const entries=Object.entries(p.occurrenceStatus).filter(([id])=>ids.has(id));
 return entries.length===Object.keys(p.occurrenceStatus).length?p:{...p,occurrenceStatus:Object.fromEntries(entries)};
}

export function occurrenceStatus(p:Profile,entryId:string,month=p.month):OccurrenceStatus {
 return Object.hasOwn(p.occurrenceStatus??{},entryId)&&Object.hasOwn(p.occurrenceStatus![entryId],month)?p.occurrenceStatus![entryId][month]:{};
}

type ConfirmationField='paidAt'|'receivedAt';
const confirmationAmount=(row:Charge,field:ConfirmationField)=>field==='paidAt'?row.amount:Math.round(row.amount*row.share/10000);
export function confirmedOccurrence(p:Profile,row:Charge,field:ConfirmationField,month=p.month) {
 const status=occurrenceStatus(p,row.entry.id,month);
 const amount=field==='paidAt'?status.paidAmount:status.receivedAmount;
 return !!status[field]&&(amount===undefined||amount===confirmationAmount(row,field)&&row.currency===status.currency);
}

export function changeOccurrence(p:Profile, entryIds:string[], month:string, field:ConfirmationField, date:string, checked:boolean):Profile {
 if(!/^\d{4}-\d{2}$/.test(month)||monthIndex(month)===null||!date||isoDate(date)!==date)throw Error('Data de confirmação inválida.');
 const possible=new Map(charges(p,month).filter(row=>row.entry.kind==='expense'&&confirmationAmount(row,field)>0).map(row=>[row.entry.id,row]));
 if(!entryIds.length||entryIds.some(id=>!possible.has(id)))throw Error('Nenhuma cobrança válida para confirmar neste mês.');
 const all=Object.fromEntries(Object.entries(p.occurrenceStatus??{}));
 for(const id of entryIds){
  const months={...(Object.hasOwn(all,id)?all[id]:{})};
  const item={...occurrenceStatus(p,id,month)};
  const amountKey=field==='paidAt'?'paidAmount':'receivedAmount';
  if(checked){
   const row=possible.get(id)!;
   if(item.currency&&item.currency!==row.currency) {
    delete item.paidAt;delete item.paidAmount;delete item.receivedAt;delete item.receivedAmount;
   }
   item[field]=date;
   item[amountKey]=confirmationAmount(row,field);
   item.currency=row.currency;
  }else{
   delete item[field];
   delete item[amountKey];
  }
  if(item.paidAt||item.receivedAt)months[month]=item;
  else delete months[month];
  if(Object.keys(months).length)Object.defineProperty(all,id,{value:months,writable:true,configurable:true,enumerable:true});
  else delete all[id];
 }
 return {...p,occurrenceStatus:all};
}
