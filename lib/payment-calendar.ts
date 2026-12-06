import {CURRENCIES,MONTHS,convert,monthIndex,sumCurrency,type Charge,type Currency,type Mode,type Profile,type Rates} from './finance.ts';
import {confirmedOccurrence} from './bill-control.ts';
import {isDirectAccountExpense} from './direct-bills.ts';
type ExpenseMode='Todas'|Mode;
export type CalendarMode=ExpenseMode|'Cartões'|'Contas';
export type CalendarDirection='expense'|'income';
export function calendarMatches(charge:Charge, mode:ExpenseMode, direction:CalendarDirection='expense'){
 return charge.entry.kind===direction&&(mode==='Todas'||charge.entry.values.mode===mode);
}
export function calendarPayments(profile:Profile,rows:Charge[],mode:CalendarMode,month=profile.month){
 return rows.filter(row=>{
  if(row.entry.kind!=='expense'||confirmedOccurrence(profile,row,'paidAt',month))return false;
  if(mode==='Cartões')return profile.cards.some(card=>card.kind==='Crédito'&&card.id===row.entry.values.cardId);
  if(mode==='Contas')return isDirectAccountExpense(profile,row.entry);
  return calendarMatches(row,mode);
 });
}

export interface CalendarDay{day:number;charges:Charge[];totals:Record<Currency,number>;euro:number|null}
export function paymentCalendar(charges:Charge[],month:string,mode:ExpenseMode='Todas',rates:Rates|null=null,direction:CalendarDirection='expense'){
 const index=monthIndex(month);if(index===null||!/^\d{4}-\d{2}$/.test(month))throw new Error('Mês inválido.');
 const year=Math.floor(index/12),m=index%12,first=new Date(Date.UTC(year,m,1)),length=new Date(Date.UTC(year,m+1,0)).getUTCDate();
 const offset=(first.getUTCDay()+6)%7,rows=Math.ceil((offset+length)/7);
 const payments=charges.filter(c=>calendarMatches(c,mode,direction));
 const euro=(totals:Record<Currency,number>)=>{let amount=0;for(const c of CURRENCIES){if(totals[c]===0)continue;const value=convert(totals[c],c,'EUR',rates);if(value===null)return null;amount+=value;}return amount;};
 const days:CalendarDay[]=Array.from({length},(_,i)=>{const day=i+1,due=payments.filter(c=>c.day===day),totals=sumCurrency(due);return{day,charges:due,totals,euro:euro(totals)};});
 const cells:(CalendarDay|null)[]=[...Array.from({length:offset},()=>null),...days];while(cells.length<rows*7)cells.push(null);
 // Sum daily converted amounts so the month total agrees with its displayed days.
 const totalEuro=days.some(d=>d.euro===null)?null:days.reduce((sum,d)=>sum+(d.euro??0),0);
 return{label:`${MONTHS[m]} de ${year}`,offset,rows,days,cells,totals:sumCurrency(payments),euro:totalEuro,converted:payments.some(c=>c.currency!=='EUR')};
}
