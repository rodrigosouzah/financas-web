import {confirmedOccurrence} from './bill-control.ts';
import {charges, dateParts, emptyValues, eurTotal, inputMoney, monthIndex, monthString, normalize, parseMoney, parseShare, registeredExpenseIds, sumCurrency, type Charge, type Currency, type Entry, type Mode, type Profile, type Rates} from './finance.ts';

export const SHARE_MODES = ['half','full','amount','percent'] as const;
export type SplitMode = typeof SHARE_MODES[number];
export type InvitationState = 'pending'|'accepted'|'declined'|'ended';
export type SharedState = 'pending'|'accepted'|'declined'|'cancelled';
export interface Connection {
 id:string;
 name:string;
 email:string;
 alias:string;
 color:string;
 state:InvitationState;
 incoming:boolean;
}
export interface ShareLine {
 month:string;
 billDay:number;
 transferDate:string;
 total:number;
 share:number;
}
export interface SharedLine extends ShareLine {
 paidAt:string|null;
 sourceMonth?:string;
 currency?:Currency;
}
export interface SharedBill {
 id:string;
 connectionId?:string;
 title:string;
 expenseType?:string;
 expenseMode?:Mode;
 person:string;
 color?:string;
 currency:Currency;
 owes:boolean;
 connectionPayer?:'owner'|'other';
 split?:SharedSplit;
 state:SharedState;
 ownEntryId:string|null;
 ownProfileId:string|null;
 lines:SharedLine[];
 createdAt:string;
}
export interface SharedNotice {
 id:number;
 kind:'shared'|'edited'|'removed';
 title:string;
}
export interface SharedData { connections:Connection[]; bills:SharedBill[]; notices?:SharedNotice[] }

export function protectedExpenseIds(p:Profile,bills:SharedBill[]){
 const ids=registeredExpenseIds(p);
 for(const bill of bills){
  if(bill.ownProfileId===p.id&&bill.ownEntryId&&(bill.state==='accepted'||bill.state==='pending'))ids.add(bill.ownEntryId);
 }
 return ids;
}

export function sharedExpenseDisplayIds(profile:Profile,bills:SharedBill[]):Set<string>{
 const ids=new Set(profile.entries.filter(entry=>{
  const category=normalize(entry.values.category);
  return entry.kind==='expense'&&!!category&&category!=='individual';
 }).map(entry=>entry.id));
 for(const bill of bills){
  if(bill.ownProfileId===profile.id&&bill.ownEntryId&&bill.lines.length&&(bill.state==='accepted'||bill.state==='pending')){
   ids.add(bill.ownEntryId);
  }
 }
 return ids;
}

export interface ReceivedExpenseRow {
 entry:Entry;
 bill:SharedBill;
 line:SharedLine;
}

/** One display row per shared payment. These rows never enter the recipient's ledger. */
export function receivedExpenseRows(bills:SharedBill[],tab:string,query:string,existing:Entry[],selectedMonth?:string):ReceivedExpenseRow[]{
 const mode=({Avulsas:'Avulsa',Fixas:'Fixa',Parceladas:'Parcelada'} as const)[tab as 'Avulsas'|'Fixas'|'Parceladas'];
 if(!mode&&tab!=='Todas'&&tab!=='Compartilhadas')return [];
 const used=new Set(existing.map(entry=>entry.id));
 const search=normalize(query);
 const result:ReceivedExpenseRow[]=[];
 for(const bill of bills){
  if(bill.ownEntryId!==null||bill.state!=='accepted'&&bill.state!=='cancelled')continue;
  const expenseMode=bill.expenseMode??(bill.lines.length>1?'Parcelada':'Avulsa');
  if(mode&&mode!==expenseMode)continue;
  if(search&&!normalize([bill.title,bill.person,bill.expenseType??''].join(' ')).includes(search))continue;
  for(const line of bill.lines){
   if(bill.state==='cancelled'&&!line.paidAt)continue;
   if(expenseMode==='Fixa'&&selectedMonth&&line.month!==selectedMonth&&line.transferDate.slice(0,7)!==selectedMonth)continue;
   let id='received:'+bill.id+':'+(line.sourceMonth??line.month);
   while(used.has(id))id='received:'+id;
   used.add(id);
   result.push({
    bill,line,
    entry:{id,kind:'expense',posted:true,values:{
     ...emptyValues(),description:bill.title,type:bill.expenseType??'',mode:expenseMode,
     amount:inputMoney(receivedExpenseAmount(bill,line)),currency:line.currency??bill.currency,category:'Compartilhada',date:receivedExpenseDate(bill,line),
    }},
   });
  }
 }
 return result;
}

export function receivedExpenseAmount(bill:SharedBill,line:SharedLine){
 return bill.owes?line.share:line.total-line.share;
}

export function receivedExpenseDate(bill:SharedBill,line:SharedLine){
 return bill.owes?line.transferDate:transferDate(line.month,line.billDay,0);
}

export type ConnectionPayer = 'owner'|'other';
export interface SharedSplit {mode:SplitMode;portion:number}
export interface SharedTerms extends SharedSplit {leadDays:number;startMonth:number|null;payer?:ConnectionPayer;recurs?:boolean;split?:SharedSplit}

export function parseSharedSplit(mode:string,portion:string):SharedSplit{
 if(!SHARE_MODES.includes(mode as SplitMode))throw Error('Escolha como dividir a despesa.');
 const value=mode==='percent'||mode==='amount'?parseMoney(portion):null;
 if(mode==='percent'&&(value===null||value<1||value>10000)||mode==='amount'&&(value===null||value<1))throw Error('Informe um valor ou percentual válido.');
 return {mode:mode as SplitMode,portion:value??0};
}

function transferDate(month:string,billDay:number,leadDays:number){
 const date=dateParts(month+'-'+String(billDay).padStart(2,'0'))!;
 return new Date(Date.UTC(date.year,date.month-1,date.day-leadDays)).toISOString().slice(0,10);
}

function splitShare(total:number,mode:SplitMode,portion:number){
 return mode==='half'?Math.floor((total+1)/2):mode==='full'?total:mode==='amount'?portion:Math.round(total*portion/10000);
}

export function projectSharedLine(p:Profile,entryId:string,line:ShareLine,terms?:SharedTerms,sourceMonth=line.month){
 const entry=p.entries.find(row=>row.id===entryId&&row.kind==='expense');
 if(!entry)return null;
 const month=monthIndex(sourceMonth)!;
 const start=monthIndex(entry.values.date);
 const due=terms?.startMonth!=null&&start!==null?monthString(month+start-terms.startMonth):sourceMonth;
 const charge=charges({...p,entries:[entry]},due)[0];
 if(!charge)return null;
 const originalDate=transferDate(line.month,line.billDay,0);
 const lead=terms?.leadDays??Math.round((Date.parse(originalDate)-Date.parse(line.transferDate))/86400000);
 const split=terms?.split??(terms?.mode?terms:undefined);
 const share=Math.min(charge.amount,split?splitShare(charge.amount,split.mode,split.portion):Math.round(charge.amount*line.share/line.total));
 if(share<1)return null;
 return {sourceMonth,month:due,billDay:charge.day,transferDate:transferDate(due,charge.day,lead),
  total:charge.amount,share,currency:charge.currency,paidAt:null};
}

export function sharedLineVersion(line:ShareLine,currency:Currency){
 return [line.month,line.billDay,line.transferDate,line.total,line.share,currency].join(':');
}

export function sharedPaymentVersion(bill:SharedBill,line:SharedLine){
 const version=sharedLineVersion(line,line.currency??bill.currency);
 return bill.connectionPayer==='other'?version+':other-pays':version;
}

export function inviteEmail(value:unknown){
 const email=typeof value==='string'?value.trim().toLowerCase():'';
 if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Informe um e-mail válido.');
 return email;
}

export function connectionAppearance(input:Record<string,unknown>){
 const alias=input.alias===undefined?'':input.alias;
 const color=input.color===undefined?'':input.color;
 if(typeof alias!=='string'||alias.trim().length>80)throw Error('Use um nome de até 80 caracteres.');
 if(typeof color!=='string'||color!==''&&!/^#[a-f0-9]{6}$/i.test(color))throw Error('Escolha uma cor válida.');
 return {alias:alias.trim(),color:color.toUpperCase()};
}

export function buildSharedSchedule(p:Profile,entryId:string,first:string,last:string,mode:SplitMode,portion:string,leadDays:number){
 const start=monthIndex(first),end=monthIndex(last);
 if(!/^\d{4}-\d{2}$/.test(first)||!/^\d{4}-\d{2}$/.test(last)||start===null||end===null||end<start||end-start>=36||
    !Number.isInteger(leadDays)||leadDays<0||leadDays>30)throw Error('Confira o período (até 36 meses) e a antecedência (0 a 30 dias).');
 const split=parseSharedSplit(mode,portion);
 const entry=p.entries.find(row=>row.id===entryId&&row.kind==='expense'&&row.posted&&!row.ignored);
 if(!entry)throw Error('Escolha uma despesa salva neste perfil.');
 if((parseShare(entry.values.share)??0)>0)throw Error('Esta despesa já tem um reembolso local. Para compartilhá-la sem duplicar valores, remova primeiro o reembolso local.');
 const lines:ShareLine[]=[];
 for(let index=start;index<=end;index++){
  const month=monthString(index);
  const charge=charges({...p,entries:[entry]},month).find(row=>row.entry.id===entryId);
  if(!charge)throw Error('A despesa não vence em '+month+'. Escolha apenas os meses com cobrança.');
  const share=splitShare(charge.amount,split.mode,split.portion);
  if(share<1||share>charge.amount)throw Error('A parte compartilhada em '+month+' deve ficar entre '+inputMoney(1)+' e '+inputMoney(charge.amount)+'.');
  lines.push({month,billDay:charge.day,transferDate:transferDate(month,charge.day,leadDays),total:charge.amount,share});
 }
 return {title:entry.values.description.slice(0,200),currency:entry.values.currency as Currency,lines,
  terms:{...split,leadDays,startMonth:monthIndex(entry.values.date)}};
}

export function expenseColorTint(color?:string){
 return color&&/^#[a-f0-9]{6}$/i.test(color)?`color-mix(in srgb, ${color} 15%, white)`:undefined;
}

export interface PaymentShare {
 id:string;
 name:string;
 color?:string;
 currency:Currency;
 amount:number;
 receives:boolean;
}

export type SharedExpenseGross =
 | {amount:number;currency:Currency}
 | {totals:Record<Currency,number>}
 | {euro:number;rates:Rates|null};

export function netBeforePaymentShares(shares:PaymentShare[],gross?:SharedExpenseGross){
 const result:Partial<Record<Currency,number>>={};
 if(!gross||!shares.length)return result;
 const totals=sumCurrency(shares);
 if('euro' in gross){
  const converted=eurTotal(totals,gross.rates);
  if(gross.euro>0&&!converted.missing.length)result.EUR=gross.euro-converted.amount;
 }else if('totals' in gross){
  for(const currency of Object.keys(totals) as Currency[]){
   if(gross.totals[currency]>0&&totals[currency]>0)result[currency]=gross.totals[currency]-totals[currency];
  }
 }else if(gross.amount>0&&totals[gross.currency]>0){
  result[gross.currency]=gross.amount-totals[gross.currency];
 }
 return result;
}

export function paymentShares(profile:Profile,bills:SharedBill[],rows:Charge[],month=profile.month){
 const linked=new Map<string,SharedBill[]>();
 const appearances=new Map<string,SharedBill|null>();
 for(const bill of bills){
  if(bill.state!=='accepted')continue;
  const name=normalize(bill.person);
  const known=appearances.get(name);
  if(known===undefined)appearances.set(name,bill);
  else if(known&&known.connectionId!==bill.connectionId)appearances.set(name,null);
  if(bill.ownProfileId!==profile.id||!bill.ownEntryId)continue;
  const shares=linked.get(bill.ownEntryId)??[];
  shares.push(bill);linked.set(bill.ownEntryId,shares);
 }
 const shares=new Map<string,PaymentShare>();
 const add=(part:Omit<PaymentShare,'id'>,identity:string)=>{
  const id=JSON.stringify([identity,part.currency,part.receives]);
  const current=shares.get(id);
  if(current)current.amount+=part.amount;
  else if(part.amount>0)shares.set(id,{...part,id});
 };
 for(const row of rows){
  if(row.entry.kind!=='expense')continue;
  const bills=linked.get(row.entry.id)??[];
  let shared=false;
  for(const bill of bills){
   for(const line of bill.lines){
    const currency=line.currency??bill.currency;
    if(line.month!==month||line.billDay!==row.day||row.currency!==currency)continue;
    shared=true;
    add({name:bill.person,color:bill.color,currency,amount:bill.owes?line.total-line.share:line.share,receives:!bill.owes},bill.connectionId??normalize(bill.person));
   }
  }
  if(!shared&&row.share>0){
   const name=row.person||'Pessoa a definir';
   const related=appearances.get(normalize(row.person));
   add({name,color:related?.color,currency:row.currency,amount:Math.round(row.amount*row.share/10000),receives:true},related?.connectionId??normalize(name));
  }
 }
 return [...shares.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')||a.currency.localeCompare(b.currency));
}

export function sharedTransfers(bills:SharedBill[],month:string,profileId:string){
 return bills.flatMap(bill=>{
  if(bill.state!=='accepted'||bill.ownProfileId!==null&&bill.ownProfileId!==profileId)return [];
  return bill.lines.filter(line=>line.transferDate.slice(0,7)===month).map(line=>({...line,billId:bill.id,connectionId:bill.connectionId,ownEntryId:bill.ownEntryId,title:bill.title,person:bill.person,color:bill.color,owes:bill.owes,currency:line.currency??bill.currency}));
 }).sort((a,b)=>a.transferDate.localeCompare(b.transferDate));
}

export function openSharedTransfers(bills:SharedBill[],month:string,profileId:string){
 const open=sharedTransfers(bills,month,profileId).filter(line=>!line.paidAt);
 return {outgoing:open.filter(line=>line.owes),incoming:open.filter(line=>!line.owes)};
}

export function sharedPaymentsToSend(bills:SharedBill[],month:string,profileId:string){
 const {outgoing}=openSharedTransfers(bills,month,profileId);
 const recipients=new Map<string,{id:string;name:string;currency:Currency;amount:number;count:number}>();
 for(const line of outgoing){
  const id=JSON.stringify([line.connectionId??line.person,line.currency]);
  const recipient=recipients.get(id);
  if(recipient){recipient.amount+=line.share;recipient.count++;}
  else recipients.set(id,{id,name:line.person,currency:line.currency,amount:line.share,count:1});
 }
 const items=[...recipients.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')||a.currency.localeCompare(b.currency));
 return {totals:sumCurrency(items),items};
}

export function reimbursementsToReceive(profile:Profile,bills:SharedBill[],chargesThisMonth:Charge[]){
 const {id:profileId,month}=profile;
 const transfers=sharedTransfers(bills,month,profileId).filter(line=>!line.owes);
 const connectedEntries=new Set(bills.flatMap(bill=>
  bill.ownProfileId===profileId&&bill.ownEntryId&&bill.state==='accepted'&&bill.lines.some(line=>line.month===month)
   ?[bill.ownEntryId]:[]));
 const linksByName=new Map<string,Set<string>>();
 for(const line of transfers){
  if(!line.connectionId)continue;
  const name=normalize(line.person);
  const links=linksByName.get(name)??new Set<string>();
  links.add(line.connectionId);
  linksByName.set(name,links);
 }
 const rows=transfers.map(line=>({
  id:'shared:'+line.billId+':'+(line.sourceMonth??line.month),title:line.title,date:line.transferDate,
  person:line.person,identity:line.connectionId?'connection:'+line.connectionId:'name:'+normalize(line.person),
  currency:line.currency,amount:line.share,confirmed:!!line.paidAt,
 }));
 for(const charge of chargesThisMonth){
  if(charge.entry.kind!=='expense'||charge.share<=0||connectedEntries.has(charge.entry.id))continue;
  const amount=Math.round(charge.amount*charge.share/10000);
  if(!amount)continue;
  const name=normalize(charge.person);
  const links=linksByName.get(name);
  const identity=links?.size===1?'connection:'+links.values().next().value:'name:'+name;
  rows.push({
   id:'local:'+charge.entry.id,title:charge.entry.values.description,date:month+'-'+String(charge.day).padStart(2,'0'),
   person:charge.person,identity,currency:charge.currency,amount,confirmed:confirmedOccurrence(profile,charge,'receivedAt'),
  });
 }
 const pendingByPerson=new Map<string,{id:string;name:string;currency:Currency;amount:number}>();
 for(const row of rows){
  if(row.confirmed)continue;
  const id=JSON.stringify([row.identity,row.currency]);
  const existing=pendingByPerson.get(id);
  if(existing)existing.amount+=row.amount;
  else pendingByPerson.set(id,{id,name:row.person||'Pessoa a definir',currency:row.currency,amount:row.amount});
 }
 const items=[...pendingByPerson.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')||a.currency.localeCompare(b.currency));
 const statement=rows.sort((a,b)=>Number(a.confirmed)-Number(b.confirmed)||a.date.localeCompare(b.date)||a.person.localeCompare(b.person,'pt-BR'));
 return {items,statement,pending:sumCurrency(items),received:sumCurrency(rows.filter(row=>row.confirmed)),total:sumCurrency(rows)};
}

export function overdueSharedPayments(bills:SharedBill[],date:string,profileId:string){
 return openSharedTransfers(bills,date.slice(0,7),profileId).outgoing.filter(line=>line.transferDate<date);
}
