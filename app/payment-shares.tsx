import {Fragment} from 'react';
import {money} from '../lib/finance';
import {netBeforePaymentShares,type PaymentShare,type SharedExpenseGross} from '../lib/shared-expenses';

export function PaymentShares({shares,compact=false,gross}:{
 shares:PaymentShare[];compact?:boolean;gross?:SharedExpenseGross;
}){
 if(!shares.length)return null;
 const nets=netBeforePaymentShares(shares,gross);
 const shown=new Set<string>();
 const inline=Object.keys(nets).length>0;
 return <span className={'payment-shares'+(compact?' compact':'')+(inline?' with-net':'')}>{shares.map(share=>{
  const amount=money(share.amount,share.currency,share.receives?'income':'neutral');
  const currency=gross&&'euro' in gross?'EUR':share.currency;
  const balance=shown.has(currency)?undefined:nets[currency];
  shown.add(currency);
  return <Fragment key={share.id}>
   {balance!==undefined&&<span className="payment-share-net" title="Total menos as partes compartilhadas">
    <strong><span className="sr-only">Sua parte: </span>{money(-balance,currency)}</strong>
   </span>}
   <span style={{color:share.color}} title={share.name+' · '+amount}>
    <span className="sr-only">{share.name}: </span><strong>{amount}</strong>
   </span>
  </Fragment>;
 })}</span>;
}
