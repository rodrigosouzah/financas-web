import {money} from '../lib/finance';
import type {PaymentShare} from '../lib/shared-expenses';

export function PaymentShares({shares,compact=false}:{shares:PaymentShare[];compact?:boolean}){
 if(!shares.length)return null;
 return <span className={'payment-shares'+(compact?' compact':'')}>{shares.map(share=>{
  const amount=money(share.amount,share.currency,share.receives?'income':'neutral');
  return <span key={share.id} style={{color:share.color}} title={share.name+' · '+amount}>
   <span className="sr-only">{share.name}: </span><strong>{amount}</strong>
  </span>;
 })}</span>;
}
