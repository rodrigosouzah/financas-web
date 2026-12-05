'use client';
import {useState,type CSSProperties,type ReactNode} from 'react';
import {ArrowRight,Plus,Pencil,Trash2,TriangleAlert} from 'lucide-react';
import {MONTHS,displayDate,money,type BankAccount,type Profile,type Currency} from '../lib/finance';
import {accountMonthFlow} from '../lib/direct-bills';
import {confirmedOccurrence} from '../lib/bill-control';
import {paymentShares,type SharedBill} from '../lib/shared-expenses';
import {PaymentShares} from './payment-shares';
import {findBank,bankPaymentColor,type BankBrand} from '../lib/banks';
export function BankAccountCards({profile:p,sharedBills,banks,logo,flag,onOpen,onAdd,onEdit,onDelete}:{profile:Profile;sharedBills:SharedBill[];banks:BankBrand[];logo:(bank:string)=>ReactNode;flag:(currency:Currency)=>ReactNode;onOpen:(id:string)=>void;onAdd:()=>void;onEdit:(id:string)=>void;onDelete:(id:string)=>void}){
 return <div className="bank-grid">{p.accounts.map(account=>{const summary=accountMonthFlow(p,account,sharedBills),brand=findBank(banks,account.name),accent=bankPaymentColor(banks,account.name,'debit');return <article className="bank-card" key={account.id} style={accent?{'--bank-payment-accent':'#'+accent} as CSSProperties:undefined}><div className="bank-card-header"><h2 style={{color:brand?'#'+brand.color:undefined}}>{account.name}{flag(account.currency)}</h2>{logo(account.name)}</div><p className="card-number">IBAN •••• {account.lastFour||'—'}</p><small>Em aberto em {MONTHS[Number(p.month.slice(5))-1].toLowerCase()} de {p.month.slice(0,4)}</small><span className={'money large '+(summary.openDebits?'negative':'')}>{money(summary.openDebits,account.currency,'expense')}</span><PaymentShares shares={paymentShares(p,sharedBills,summary.openRows)}/><div className="account-flow-lines"><span>Débitos previstos no mês<strong>{money(summary.amount,account.currency,'expense')}</strong></span><span>Entradas vinculadas<strong className={summary.income?'positive':''}>{money(summary.income,account.currency,'income')}</strong></span><span>Reembolsos a receber<strong className={summary.refunds-summary.received?'positive':''}>{money(summary.refunds-summary.received,account.currency,'income')}</strong></span><span>Reembolsos confirmados<strong>{money(summary.received,account.currency,'income')}</strong></span><span title="Débitos do mês menos entradas e reembolsos do mês">Falta cobrir no mês<strong className={summary.net<0?'negative':''}>{money(Math.max(0,-summary.net),account.currency,summary.net<0?'expense':'neutral')}</strong></span></div>{summary.refundRows.length>0&&<PaymentShares shares={summary.refundRows.map(row=>({id:row.id,name:row.person+(row.received?' · recebido':''),color:row.color,currency:row.currency,amount:row.amount,receives:true}))}/>}
{summary.foreign.length>0&&<p className="bill-warning negative"><TriangleAlert size={12}/>Revise os vínculos em outra moeda.</p>}<div className="card-actions"><button className="text-button" onClick={()=>onOpen(account.id)}>Ver extrato<ArrowRight size={13}/></button><span/><button className="icon delete" aria-label={'Excluir '+account.name} onClick={()=>onDelete(account.id)}><Trash2 size={15}/></button><button className="icon" aria-label={'Editar '+account.name} onClick={()=>onEdit(account.id)}><Pencil size={15}/></button></div></article>;})}<button className="add-bank-card" onClick={onAdd}><Plus size={25}/><span>Adicionar conta</span></button></div>;
}

export function BankAccountStatement({profile,account,sharedBills,onOpenExpense}:{
 profile:Profile;account:BankAccount;sharedBills:SharedBill[];onOpenExpense:(entryId:string)=>void;
}){
 const [openOnly,setOpenOnly]=useState(true);
 const flow=accountMonthFlow(profile,account,sharedBills);
 const month=MONTHS[Number(profile.month.slice(5))-1].toLowerCase()+' de '+profile.month.slice(0,4);
 const rows=[...(openOnly?flow.openRows:flow.rows)].sort((a,b)=>a.day-b.day||a.entry.values.description.localeCompare(b.entry.values.description,'pt-BR'));
 return <section className="surface account-statement" aria-label={'Extrato previsto · '+account.name}>
  <header className="account-statement-header">
   <div><h2>{account.name}{account.lastFour?' · '+account.lastFour:''}</h2><p>{month}</p></div>
   <div className="account-statement-total">
    <small>{openOnly?'Total em aberto':'Total de débitos previstos'}</small>
    <strong className="money negative">{money(openOnly?flow.openDebits:flow.amount,account.currency,'expense')}</strong>
   </div>
  </header>
  <div className="section-tabs inline">
   <button type="button" className={openOnly?'selected':''} aria-pressed={openOnly} onClick={()=>setOpenOnly(true)}>Em aberto</button>
   <button type="button" className={!openOnly?'selected':''} aria-pressed={!openOnly} onClick={()=>setOpenOnly(false)}>Todos os débitos</button>
  </div>
  <p className="table-note">Cada lançamento mostra o valor cobrado no mês selecionado.</p>
  {rows.length?<div className="table-scroll">
   <table>
    <thead><tr><th scope="col">Vencimento</th><th scope="col">Despesa</th><th scope="col">Origem</th><th scope="col">Status</th><th scope="col">Valor no mês</th></tr></thead>
    <tbody>{rows.map(row=>{
     const card=profile.cards.find(item=>item.id===row.entry.values.cardId);
     const due=profile.month+'-'+String(row.day).padStart(2,'0');
     return <tr key={row.entry.id}>
      <td><time dateTime={due}>{displayDate(due).slice(0,5)}</time></td>
      <td><button className="text-button" type="button" onClick={()=>onOpenExpense(row.entry.id)}>{row.entry.values.description||'Despesa sem descrição'}</button>
       {row.entry.values.mode==='Parcelada'&&<small>Parcela do mês</small>}</td>
      <td>{card?card.name+' · '+card.lastFour:'Débito em conta'}</td>
      <td>{confirmedOccurrence(profile,row,'paidAt')?'Pago':'Em aberto'}</td>
      <td className="money negative">{money(row.amount,row.currency,'expense')}<PaymentShares shares={paymentShares(profile,sharedBills,[row])}/></td>
     </tr>;
    })}</tbody>
    <tfoot><tr><th colSpan={4} scope="row">Total</th><td className="money negative">{money(openOnly?flow.openDebits:flow.amount,account.currency,'expense')}</td></tr></tfoot>
   </table>
  </div>:<p className="muted small">{openOnly?'Nenhum débito em aberto.':'Nenhum débito previsto neste mês.'}</p>}
 </section>;
}
