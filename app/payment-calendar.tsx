'use client';
import React,{useState} from 'react';
import {CURRENCIES,MONTHS,money,type Charge,type Currency,type Rates} from '../lib/finance';
import {paymentCalendar,type CalendarDirection,type CalendarMode} from '../lib/payment-calendar';
import {paymentShares,type SharedBill} from '../lib/shared-expenses';
import type {Profile} from '../lib/finance';
import {PaymentShares} from './payment-shares';
const YEARS=Array.from({length:301},(_,i)=>1900+i);
const WEEKDAYS=['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'];
const MODES:{value:CalendarMode;label:string}[]=[{value:'Todas',label:'Todas'},{value:'Avulsa',label:'Avulsas'},{value:'Fixa',label:'Fixas'},{value:'Parcelada',label:'Parceladas'}];
function NativeAmounts({totals,direction}:{totals:Record<Currency,number>;direction:CalendarDirection}){return <span className="calendar-native-amounts">{CURRENCIES.filter(c=>totals[c]!==0).map(c=><span key={c}>{money(totals[c],c,direction)}</span>)}</span>;}
export function PaymentPeriodSelect({month,onChange,disabled=false,inCalendar=false}:{
 month:string;onChange:(month:string)=>void;disabled?:boolean;inCalendar?:boolean;
}){
 const year=month.slice(0,4);
 const monthNumber=month.slice(5);
 return <>
  <select aria-label={inCalendar?'Mês do calendário':'Mês dos pagamentos'} disabled={disabled}
   value={monthNumber} onChange={event=>onChange(year+'-'+event.target.value)}>
   {MONTHS.map((name,index)=><option key={name} value={String(index+1).padStart(2,'0')}>{name}</option>)}
  </select>
  <select aria-label={inCalendar?'Ano do calendário':'Ano dos pagamentos'} disabled={disabled}
   value={year} onChange={event=>onChange(event.target.value+'-'+monthNumber)}>
   {YEARS.map(value=><option key={value} value={value}>{value}</option>)}
  </select>
 </>;
}
export function PaymentCalendar({profile,sharedBills,charges,month,rates,onDay,onPeriodChange,openOnly,onOpenOnly}:{profile:Profile;sharedBills:SharedBill[];charges:Charge[];month:string;rates:Rates|null;onDay:(day:number,mode:CalendarMode,direction:CalendarDirection)=>void;onPeriodChange:(month:string)=>void;openOnly:boolean;onOpenOnly:(value:boolean)=>void}){
 const [mode,setMode]=useState<CalendarMode>('Todas');
 const [direction,setDirection]=useState<CalendarDirection>('expense');
 const kind=direction==='income'?'entradas':'pagamentos';
 const noEntries='Sem '+kind;
 const calendar=paymentCalendar(charges,month,direction==='income'?'Todas':mode,rates,direction);
 const sharesByDay=new Map(calendar.days.map(day=>[day.day,paymentShares(profile,sharedBills,day.charges,month)]));
 const weekHeights=Array.from({length:calendar.rows},(_,week)=>{
  const days=calendar.cells.slice(week*7,week*7+7);
  const max=Math.max(0,...days.map(day=>day?(sharesByDay.get(day.day)?.length??0):0));
  return 32+max*12;
 });
 const totalShares=paymentShares(profile,sharedBills,calendar.days.flatMap(day=>day.charges),month);
 return <div className="payment-calendar"><div className="calendar-filters"><select aria-label="Mostrar no calendário" value={direction} onChange={e=>setDirection(e.target.value as CalendarDirection)}><option value="expense">Pagamentos</option><option value="income">Entradas</option></select>{direction==='expense'&&<><select aria-label="Status do pagamento" value={openOnly?'open':'all'} onChange={event=>onOpenOnly(event.target.value==='open')}><option value="open">Em aberto</option><option value="all">Todos</option></select><label className="payment-calendar-mode"><span className="sr-only">Modalidade do calendário</span><select aria-label="Modalidade do calendário" value={mode} onChange={e=>setMode(e.target.value as CalendarMode)}>{MODES.map(m=><option key={m.value} value={m.value}>{m.label}</option>)}</select></label></>}</div><div className="payment-calendar-toolbar"><div className="calendar-period" role="group" aria-label="Período do calendário"><PaymentPeriodSelect month={month} onChange={onPeriodChange} inCalendar/></div><div className="payment-calendar-total"><span className="sr-only">Total do mês</span>{calendar.euro!==null?<strong className={direction==='income'?'positive':'negative'}>{money(calendar.euro,'EUR',direction)}</strong>:<NativeAmounts direction={direction} totals={calendar.totals}/>}</div></div>{totalShares.length>0&&<div className="calendar-month-shares"><PaymentShares shares={totalShares}/></div>}<div className="payment-month-grid" style={{gridTemplateRows:'16px '+weekHeights.map(height=>`minmax(${height}px,1fr)`).join(' '),minHeight:16+weekHeights.reduce((sum,height)=>sum+height+4,0)}} aria-label={'Calendário de '+kind+' de '+calendar.label}>{WEEKDAYS.map(d=><span className="payment-weekday" key={d}>{d}</span>)}{calendar.cells.map((day,index)=>day?<button type="button" key={day.day} disabled={!day.charges.length} className={'payment-date '+(day.charges.length?'has-payments':'')} title={day.charges.length?`${day.day} · ${day.charges.length} lançamento(s): ${CURRENCIES.filter(c=>day.totals[c]!==0).map(c=>money(day.totals[c],c,direction)).join(' / ')}`:noEntries} aria-label={`Dia ${day.day}${day.charges.length?': '+CURRENCIES.filter(c=>day.totals[c]!==0).map(c=>money(day.totals[c],c,direction)).join(', '):': '+noEntries.toLowerCase()}`} onClick={()=>onDay(day.day,direction==='income'?'Todas':mode,direction)}><span className="payment-date-number">{day.day}</span>{day.charges.length?(day.euro!==null?<span className={'payment-date-value '+(direction==='income'?'positive':'negative')}>{money(day.euro,'EUR',direction)}</span>:<NativeAmounts direction={direction} totals={day.totals}/>):<span className="payment-date-value" aria-hidden="true">&nbsp;</span>}<PaymentShares compact shares={sharesByDay.get(day.day)??[]}/></button>:<span className="payment-date-spacer" aria-hidden="true" key={'empty-'+index}/>)}</div>{calendar.converted&&<small className="payment-calendar-note">{calendar.euro===null?'Sem cotação: valores nas moedas originais.':'Conversão de referência em EUR. Valores originais ao passar o mouse.'}</small>}</div>;
}
