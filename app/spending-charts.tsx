'use client';
import React,{useEffect,useState} from 'react';
import {ChartPie,ChartColumn} from 'lucide-react';
import {eurTotal,money,sumCurrency,typeColor,type Profile,type Rates,type ChartPreferences} from '../lib/finance';
import {spendingByType,annualExpenses,pieSegments,type AnnualMode} from '../lib/charts';
import {paymentShares,type SharedBill} from '../lib/shared-expenses';
import {PaymentShares} from './payment-shares';
interface Props{profile:Profile;rates:Rates|null;onChange:(prefs:Partial<ChartPreferences>)=>void}
function RateNote({missing,converted}:{missing:string[];converted:boolean}){return missing.length?<small className="warning-text chart-note">Sem cotação para {missing.join(', ')}: valores parciais.</small>:converted?<small className="chart-note">Conversão em EUR pela cotação de referência atual.</small>:null;}
export function SpendingTypeChart({profile:p,rates,onChange}:Props){const model=spendingByType(p,rates),view=p.chartPreferences?.typeChart??'bars',[focus,setFocus]=useState<string|null>(null);return <div className="spending-type-chart"><div className="chart-controls"><div className="section-tabs inline"><button className={view==='bars'?'selected':''} onClick={()=>onChange({typeChart:'bars'})}>Barras</button><button className={view==='pie'?'selected':''} onClick={()=>onChange({typeChart:'pie'})}>Pizza</button></div><strong className={model.total?'negative':''}>{money(model.total,'EUR','expense')}</strong></div>{!model.data.length?<div className="widget-empty"><ChartPie size={24}/><span>{model.missing.length?'Aguardando cotação para mostrar os gastos.':'Os gastos classificados em Tipo aparecerão aqui.'}</span></div>:view==='pie'?<div className="type-pie-layout"><svg viewBox="0 0 200 200" role="img" aria-label="Gráfico de pizza dos gastos por tipo">{pieSegments(model.data).map(slice=><g key={slice.name} tabIndex={0} role="button" aria-label={`${slice.name}: ${money(slice.amount,'EUR','expense')} · ${Math.round(slice.share*100)}%`} onMouseEnter={()=>setFocus(slice.name)} onFocus={()=>setFocus(slice.name)} onClick={()=>setFocus(slice.name)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setFocus(slice.name);}}} fill={'#'+(typeColor(p,slice.name)||'86868B')} fillOpacity={focus===slice.name?1:.72} stroke="#fff" strokeWidth={2}><title>{slice.name}: {money(slice.amount,'EUR','expense')} · {(slice.share*100).toFixed(1)}%</title>{slice.whole?<circle cx={100} cy={100} r={90}/>:<path d={slice.path}/>}</g>)}</svg><div className="type-chart-legend">{model.data.map(d=><button key={d.name} className={focus===d.name?'selected':''} onClick={()=>setFocus(d.name)}><i style={{background:'#'+(typeColor(p,d.name)||'86868B')}}/><span>{d.name}<small>{Math.round(d.amount/model.total*100)}%</small></span><strong className="negative">{money(d.amount,'EUR','expense')}</strong></button>)}</div></div>:<div className="type-chart-bars">{model.data.map(d=><div key={d.name}><div><span>{d.name}</span><strong className="negative">{money(d.amount,'EUR','expense')}</strong></div><div className="progress"><span style={{width:d.amount/model.total*100+'%',background:'#'+(typeColor(p,d.name)||'86868B'),opacity:.6}}/></div></div>)}</div>}<RateNote missing={model.missing} converted={model.converted}/></div>;}
const EXPENSE_CHART_FILTERS = [
 {mode:'Todas', label:'Todas as despesas'},
 {mode:'Parcelada', label:'Parceladas'},
 {mode:'Fixa', label:'Fixas'},
] as const satisfies readonly {mode:AnnualMode;label:string}[];

export function AnnualExpenseChart({profile:p,rates,onChange,onOpenExpense,sharedBills}:Props&{sharedBills:SharedBill[];onOpenExpense:(month:string,id:string)=>void}){
 const savedMode=p.chartPreferences?.annualMode;
 const filter=EXPENSE_CHART_FILTERS.find(option=>option.mode===savedMode)??EXPENSE_CHART_FILTERS[0];
 const model=annualExpenses(p,rates,filter.mode);
 const headerMonth=Number(p.month.slice(5))-1;
 const [active,setActive]=useState(headerMonth);
 useEffect(()=>setActive(headerMonth),[p.id,p.month,headerMonth]);

 const max=Math.max(100,...model.months.map(month=>month.amount));
 const magnitude=10**Math.floor(Math.log10(max));
 const ceiling=Math.ceil(max/magnitude)*magnitude;
 const plotHeight=200,baseline=230,x0=52,plotEnd=476,step=(plotEnd-x0)/12;
 const selected=model.months[active];
 const shares=paymentShares(p,sharedBills,selected.items,selected.month);
 const sharedTotal=eurTotal(sumCurrency(shares),rates);
 const net=selected.amount>0&&shares.length>0&&selected.missing.length===0&&sharedTotal.missing.length===0
  ?selected.amount-sharedTotal.amount
  :null;
 const tick=(n:number)=>new Intl.NumberFormat('pt-PT',{notation:'compact',maximumFractionDigits:1}).format(n/100)+' €';

 return <div className="annual-expense-chart">
  <div className="chart-controls annual-chart-controls">
   <span>{model.year} · Janeiro–Dezembro</span>
   <div className="annual-chart-filters" role="group" aria-label="Filtrar despesas no gráfico">
    {EXPENSE_CHART_FILTERS.map(option=><button type="button" key={option.mode}
     className={filter.mode===option.mode?'selected':''} aria-pressed={filter.mode===option.mode}
     onClick={()=>onChange({annualMode:option.mode})}>{option.label}</button>)}
   </div>
  </div>
  <div className="annual-chart-total" role="status">
   <div><span>{selected.name} de {model.year}</span><small>{selected.count} {selected.count===1?'cobrança':'cobranças'}{selected.missing.length?' · Valor parcial':''}</small></div>
   <div className="annual-chart-amount">
    <strong className={selected.amount?'negative':''}>{money(selected.amount,'EUR','expense')}</strong>
    {net!==null&&<strong className="annual-chart-net" title="Total do mês menos as partes compartilhadas">
     <span className="sr-only">Sua parte: </span>{money(-net,'EUR')}
    </strong>}
    <PaymentShares shares={shares}/>
   </div>
  </div>
  <div className="annual-chart-body">
   <svg className="annual-bars-svg" viewBox="0 0 486 260" role="group"
   aria-label={`Despesas mensais de ${model.year} · ${filter.label}`} preserveAspectRatio="xMinYMid meet">
   {[0,.25,.5,.75,1].map(r=><g key={r} aria-hidden="true">
    <line x1={x0} x2={plotEnd} y1={baseline-r*plotHeight} y2={baseline-r*plotHeight} stroke="#e8e8ed"/>
    <text x={x0-7} y={baseline-r*plotHeight+3} textAnchor="end" fill="#86868B" fontSize={10}>{tick(ceiling*r)}</text>
   </g>)}
   {model.months.map((month,i)=>{
    const height=Math.max(2,month.amount/ceiling*plotHeight);
    const x=x0+i*step;
    const isActive=active===i;
    return <g key={month.month} tabIndex={0} role="button" aria-pressed={isActive}
     aria-label={`${month.name}: ${money(month.amount,'EUR','expense')}${month.missing.length?' (parcial)':''}`}
     onClick={()=>setActive(i)} onKeyDown={event=>{
      if(event.key==='Enter'||event.key===' '){event.preventDefault();setActive(i);}
     }}>
     <title>{month.name}: {money(month.amount,'EUR','expense')} · {month.count} cobranças{month.missing.length?' · parcial':''}</title>
     <rect x={x} y={baseline-plotHeight} width={step} height={260-baseline+plotHeight} fill="transparent"/>
     <rect className="annual-month-bar" x={x+4} y={baseline-height} width={step-8} height={height} rx={4}
      fill={isActive?'#0071E3':month.amount?'#a8c6ee':'#e6e6eb'} opacity={month.missing.length?.45:1}/>
     <text x={x+step/2} y={250} textAnchor="middle" fontSize={11} fill={isActive?'#424245':'#86868B'}>{month.name.slice(0,3)}</text>
    </g>;
   })}
   </svg>
   <section className="annual-payments" aria-label={'Pagamentos de '+selected.name.toLowerCase()}>
    <h3>Pagamentos do mês</h3>
    {selected.items.length>0?<ul key={selected.month+':'+filter.mode} tabIndex={0} aria-label="Lista de pagamentos">
     {selected.items.map(charge=>{
      const day=String(charge.day).padStart(2,'0');
      return <li key={charge.entry.id}>
       <button type="button" className="annual-payment-row" onClick={()=>onOpenExpense(selected.month,charge.entry.id)}>
        <time dateTime={selected.month+'-'+day}>{day}/{selected.month.slice(5)}</time>
        <span>{charge.entry.values.description||'Despesa sem descrição'}</span>
        <strong className="negative">{money(charge.amount,charge.currency,'expense')}</strong>
       </button>
      </li>;
     })}
    </ul>:<p className="muted small">Nenhum pagamento neste mês.</p>}
   </section>
  </div>
 </div>;
}
