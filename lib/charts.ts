import {CURRENCIES,MONTHS,charges,convert,monthString,normalize,type Profile,type Rates,type Mode,type Currency} from './finance.ts';
export type AnnualMode='Todas'|Mode;
function euro(totals:Record<Currency,number>,rates:Rates|null){let amount=0;const missing:Currency[]=[];for(const c of CURRENCIES){if(!totals[c])continue;const value=convert(totals[c],c,'EUR',rates);if(value===null)missing.push(c);else amount+=value;}return{amount,missing};}
export function spendingByType(p:Profile,rates:Rates|null){const groups=new Map<string,{name:string;totals:Record<Currency,number>}>();let converted=false;for(const c of charges(p).filter(c=>c.entry.kind==='expense')){const name=c.entry.values.type||'Sem tipo',key=normalize(name),g=groups.get(key)??{name,totals:{EUR:0,BRL:0,USD:0}};g.totals[c.currency]+=c.amount;groups.set(key,g);converted ||= c.currency!=='EUR';}const missing=new Set<Currency>();const data=[...groups.values()].map(g=>{const value=euro(g.totals,rates);value.missing.forEach(c=>missing.add(c));return{name:g.name,amount:value.amount};}).filter(g=>g.amount>0).sort((a,b)=>b.amount-a.amount);return{data,total:data.reduce((s,g)=>s+g.amount,0),missing:[...missing],converted};}
export function annualExpenses(p:Profile,rates:Rates|null,mode:AnnualMode='Todas'){
 const year=Number(p.month.slice(0,4)),missing=new Set<Currency>();
 let converted=false;
 const months=MONTHS.map((name,i)=>{
  const month=monthString(year*12+i);
  const totals:Record<Currency,number>={EUR:0,BRL:0,USD:0};
  const items=charges(p,month).filter(charge=>charge.entry.kind==='expense'&&(mode==='Todas'||charge.entry.values.mode===mode));
  for(const charge of items){
   totals[charge.currency]+=charge.amount;
   converted ||= charge.currency!=='EUR';
  }
  const value=euro(totals,rates);
  value.missing.forEach(currency=>missing.add(currency));
  items.sort((a,b)=>a.day-b.day||a.entry.values.description.localeCompare(b.entry.values.description,'pt-BR'));
  return {name,month,items,amount:value.amount,count:items.length,missing:value.missing};
 });
 return {year,months,total:months.reduce((sum,month)=>sum+month.amount,0),missing:[...missing],converted};
}
export function pieSegments(data:{name:string;amount:number}[]){const total=data.reduce((sum,d)=>sum+d.amount,0);let angle=-Math.PI/2;return data.map(d=>{const start=angle,end=start+(total?d.amount/total:0)*2*Math.PI;angle=end;const x1=100+90*Math.cos(start),y1=100+90*Math.sin(start),x2=100+90*Math.cos(end),y2=100+90*Math.sin(end);return{...d,share:total?d.amount/total:0,whole:d.amount===total,path:`M100 100 L${x1} ${y1} A90 90 0 ${end-start>Math.PI?1:0} 1 ${x2} ${y2} Z`};});}
