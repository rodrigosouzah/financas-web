'use client';
import {useState,type FormEvent,type Ref} from 'react';
import {Check,ChevronDown,ChevronUp,Link2,Pencil} from 'lucide-react';
import {DateInput} from './date-input';
import {displayDate,isoDate,inputMoney,money,sumCurrency,monthIndex,monthString,CURRENCIES,type Entry,type Profile} from '../lib/finance';
import {buildSharedSchedule,openSharedTransfers,parseSharedSplit,sharedPaymentVersion,type ConnectionPayer,type SharedBill,type SharedData,type SplitMode} from '../lib/shared-expenses';

type Action=(input:Record<string,unknown>)=>Promise<void>;
function Totals({totals}:{totals:ReturnType<typeof sumCurrency>}){
 const currencies=CURRENCIES.filter(cc=>totals[cc]);
 return currencies.length?<strong>{currencies.map(cc=>money(totals[cc],cc)).join(' · ')}</strong>:<strong>—</strong>;
}
export function SharedSummary({bills,invites,profile,onOpen,onChangeVisibility}:{
 bills:SharedBill[]; invites:number; profile:Profile; onOpen:()=>void; onChangeVisibility:(hidden:boolean)=>void;
}){
 const {outgoing,incoming}=openSharedTransfers(bills,profile.month,profile.id);
 const pending=bills.filter(bill=>bill.owes&&bill.state==='pending').length;
 if(!outgoing.length&&!incoming.length&&!pending&&!invites)return null;
 const hidden=profile.sharedSummaryHidden===true;
 return <section className={hidden?'shared-summary collapsed':'surface shared-summary'} aria-label="Transferências compartilhadas">
  {!hidden&&<>
   <div><h2>Compartilhadas</h2>{pending>0&&<small>{pending} proposta(s) para revisar</small>}{invites>0&&<small>{invites} convite(s) para responder</small>}</div>
   <div><small>A enviar</small><Totals totals={sumCurrency(outgoing.map(line=>({amount:line.share,currency:line.currency})))}/></div>
   <div><small>A receber</small><Totals totals={sumCurrency(incoming.map(line=>({amount:line.share,currency:line.currency})))}/></div>
  </>}
  <div className="shared-summary-actions">
   {!hidden&&<button type="button" className="button" onClick={onOpen}>Ver compartilhamentos</button>}
   <button type="button" className="text-button" aria-expanded={!hidden}
    aria-label={hidden?'Mostrar resumo de compartilhadas':'Ocultar resumo de compartilhadas'}
    onClick={()=>onChangeVisibility(!hidden)}>
    {hidden?<ChevronDown size={16}/>:<ChevronUp size={16}/>}
    {hidden?'Mostrar compartilhadas':'Ocultar'}
   </button>
  </div>
 </section>;
}

export function SharedExpenses({data,submit,error:loadError,flush,inviteInput}:{inviteInput:Ref<HTMLInputElement>;data:SharedData;submit:Action;error:string;flush:()=>Promise<unknown>}){
 const [email,setEmail]=useState('');
 const [alias,setAlias]=useState('');
 const [color,setColor]=useState('');
 const [editing,setEditing]=useState<{id:string;alias:string;color:string}|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const options=data.connections.filter(connection=>connection.state==='accepted');
 const invitePending=data.connections.filter(connection=>connection.state==='pending');
 const pendingInviteCount=invitePending.filter(connection=>connection.incoming).length;
 async function run(input:Record<string,unknown>,success:string,after?:()=>void){
  if(busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   if(input.action==='share'||input.action==='deleteConnection')await flush();
   await submit(input);
   setNotice(success);after?.();
  }catch(error){setError((error as Error).message);}
  finally{setBusy(false);}
 }
 function invite(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  void run({action:'invite',email,alias,color},'Convite disponível na seção Compartilhadas da pessoa convidada.',()=>{setEmail('');setAlias('');setColor('');});
 }
 return <section className="shared-area" aria-label="Despesas compartilhadas">
  <section className="surface">
   <h2><Link2 size={17}/> Conexões{pendingInviteCount>0&&<small> · {pendingInviteCount} para responder</small>}</h2>
   <form onSubmit={invite} className="shared-invite">
    <label className="field"><span>E-mail que a pessoa usa no VR Finanças</span><input ref={inviteInput} type="email" required maxLength={254} value={email} onChange={event=>setEmail(event.target.value)} placeholder="nome@exemplo.com"/></label>
    <label className="field"><span>Como você quer chamar essa pessoa? (opcional)</span><input value={alias} maxLength={80} onChange={event=>setAlias(event.target.value)} placeholder="Ex.: Victoria"/></label>
    <ConnectionColor value={color} onChange={setColor}/>
    <button className="button primary" disabled={busy}>Convidar</button>
   </form>
   <p className="muted small">A pessoa aceita o convite no próprio app. Cada um escolhe quais despesas compartilhar.</p>
   <div className="shared-connections">
    {[...invitePending,...options].map(connection=><article key={connection.id}>
     <div><strong>{connection.color&&<i className="shared-color-dot" style={{background:connection.color}}/>}{connection.name}</strong><small>{connection.state==='accepted'?'Conexão ativa':connection.incoming?'Convite recebido':'Aguardando aceitação'}{connection.email!==connection.name?' · '+connection.email:''}</small></div>
     <div className="toolbar-actions">
      {(connection.state==='accepted'||!connection.incoming)&&<button className="button" disabled={busy} onClick={()=>setEditing({id:connection.id,alias:connection.alias,color:connection.color})}><Pencil size={14}/>Editar nome e cor</button>}
      {connection.state==='pending'&&connection.incoming?<><button className="button primary" disabled={busy} onClick={()=>void run({action:'acceptInvite',id:connection.id},'Convite aceito.')}>Aceitar convite</button><button className="button" disabled={busy} onClick={()=>void run({action:'declineInvite',id:connection.id},'Convite recusado.')}>Recusar</button></>:
       <button className={'button '+(connection.state==='accepted'?'danger':'')} disabled={busy} onClick={()=>{
        const pending=connection.state==='pending';
        const prompt=pending?'Cancelar este convite?':`Excluir ${connection.name}? Os compartilhamentos entre vocês, inclusive os pagos, sairão da lista dos dois. As suas despesas vinculadas exclusivamente a esta conexão também serão excluídas do seu perfil. Esta ação é permanente.`;
        if(window.confirm(prompt))void run({action:pending?'endConnection':'deleteConnection',id:connection.id},pending?'Convite cancelado.':'Pessoa e despesas vinculadas excluídas.',()=>{if(!pending)window.dispatchEvent(new Event('financas:refresh-workspace'));});
       }}>{connection.state==='pending'?'Cancelar convite':'Excluir pessoa'}</button>}
     </div>
     {editing?.id===connection.id&&<form className="shared-invite shared-appearance-editor" onSubmit={event=>{
      event.preventDefault();
      void run({action:'editConnection',...editing},'Nome e cor salvos para sua conta.',()=>setEditing(null));
     }}>
      <label className="field"><span>Nome na sua conta</span><input maxLength={80} value={editing.alias} onChange={event=>setEditing({...editing,alias:event.target.value})}/></label>
      <ConnectionColor value={editing.color} onChange={color=>setEditing({...editing,color})}/>
      <button type="button" className="button" onClick={()=>setEditing(null)}>Cancelar</button>
      <button className="button primary" disabled={busy}>Salvar</button>
     </form>}
    </article>)}
   </div>
  </section>
  {!!(error||loadError)&&<p role="alert" className="negative">{error||loadError}</p>}
  {notice&&<p role="status" className="positive">{notice}</p>}
 </section>;
}

function PayerField({payer,other,onChange}:{payer:ConnectionPayer;other:string;onChange:(payer:ConnectionPayer)=>void}){
 return <label className="field"><span>Quem paga a despesa original?</span><select value={payer} onChange={event=>onChange(event.target.value==='other'?'other':'owner')}>
  <option value="owner">Eu</option><option value="other">{other}</option>
 </select></label>;
}

function SplitFields({label,mode,portion,onMode,onPortion}:{
 label:string;mode:SplitMode;portion:string;onMode:(mode:SplitMode)=>void;onPortion:(portion:string)=>void;
}){
 return <>
  <label className="field"><span>{label}</span><select value={mode} onChange={event=>onMode(event.target.value as SplitMode)}>
   <option value="half">50% (meio a meio)</option><option value="full">100%</option><option value="percent">Outro percentual</option><option value="amount">Valor fixo</option>
  </select></label>
  {(mode==='percent'||mode==='amount')&&<label className="field"><span>{mode==='percent'?'Percentual (%)':'Valor de cada mês'}</span>
   <input required inputMode="decimal" maxLength={32} value={portion} onChange={event=>onPortion(event.target.value)}/>
  </label>}
 </>;
}

function ConnectionColor({value,onChange}:{value:string;onChange:(color:string)=>void}){
 return <div className="shared-color-input">
  <label className="field"><span>Cor (opcional)</span><input type="color" value={value||'#0071E3'} onChange={event=>onChange(event.target.value)}/></label>
  {value&&<button type="button" className="text-button" onClick={()=>onChange('')}>Limpar cor</button>}
 </div>;
}

export function SharedExpenseForm({entry,bill,lineMonth,profile,data,submit,flush,onClose,onSaved}:{
 entry?:Entry;bill?:SharedBill;lineMonth?:string;profile:Profile;data:SharedData;submit:Action;
 flush:()=>Promise<unknown>;onClose:()=>void;onSaved:(message:string)=>void;
}){
 const options=data.connections.filter(connection=>connection.state==='accepted');
 const owns=!!entry;
 const canManage=owns&&(!bill||bill.state==='accepted'&&options.some(connection=>connection.id===bill.connectionId));
 const canChangePayer=canManage&&(!bill||bill.lines.every(line=>!line.paidAt));
 const [previousPayer]=useState<ConnectionPayer>(bill?.connectionPayer??'owner');
 const [previousSplit]=useState(bill?.split);
 const [connectionId,setConnectionId]=useState(bill?.connectionId??(options.length===1?options[0].id:''));
 const [payer,setPayer]=useState<ConnectionPayer>(previousPayer);
 const [mode,setMode]=useState<SplitMode>(bill?.split?.mode??'half');
 const [portion,setPortion]=useState(bill?.split?.portion?inputMoney(bill.split.portion):'');
 const [leadDays,setLeadDays]=useState('0');
 const [recurs,setRecurs]=useState(true);
 const [period,setPeriod]=useState(()=>{
  const start=monthIndex(entry?.values.date??'')??monthIndex(profile.month)!;
  const end=monthIndex(entry?.values.finalDate??'');
  const first=entry?.values.mode==='Avulsa'?start:Math.min(Math.max(start,monthIndex(profile.month)??start),end??Infinity);
  const last=entry?.values.mode==='Parcelada'&&end!==null&&end-first<36?end:first;
  return {first:monthString(first),last:monthString(last)};
 });
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const matchingLine=bill?.lines.find(line=>line.month===profile.month||line.transferDate.slice(0,7)===profile.month);
 const [paymentMonth,setPaymentMonth]=useState(lineMonth??matchingLine?.sourceMonth??matchingLine?.month??'');
 const [monthlyEdit,setMonthlyEdit]=useState<{share:string;date:string;version:string}|null>(null);
 const line=bill?.lines.find(line=>(line.sourceMonth??line.month)===paymentMonth);
 const other=bill?.person??options.find(connection=>connection.id===connectionId)?.name??'A outra pessoa';
 const fixed=entry?.values.mode==='Fixa';
 const ongoing=fixed&&recurs;
 let estimate:ReturnType<typeof buildSharedSchedule>|null=null;
 let invalid='';
 let changed=false;
 if(canManage){
  try{
   if(bill){
    const split=parseSharedSplit(mode,portion);
    changed=split.mode!==previousSplit?.mode||split.portion!==(previousSplit?.portion??0)||payer!==previousPayer;
   }else if(entry){
    estimate=buildSharedSchedule(profile,entry.id,period.first,ongoing?period.first:period.last,mode,portion,leadDays===''?NaN:Number(leadDays));
   }
  }catch(error){invalid=(error as Error).message;}
 }
 async function run(input:Record<string,unknown>,message:string){
  if(busy)return;
  setBusy(true);setError('');
  try{
   if(input.action==='share')await flush();
   await submit(input);
   onSaved(message);
  }catch(error){setError((error as Error).message);}
  finally{setBusy(false);}
 }
 function save(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!canManage||invalid)return;
  if(bill&&changed)void run({action:'editSplit',id:bill.id,mode,portion,payer,previousPayer,
   previousMode:previousSplit?.mode??'',previousPortion:previousSplit?.portion??0},'Compartilhamento atualizado.');
  else if(entry&&estimate&&connectionId)void run({action:'share',connectionId,profileId:profile.id,entryId:entry.id,
   first:period.first,last:ongoing?period.first:period.last,mode,portion,leadDays,payer,recurs:!!ongoing},'Despesa compartilhada.');
 }
 return <>
  {canManage?<form onSubmit={save}>
   <div className="form-grid">
    {bill?<div className="field"><span>Pessoa</span><strong>{other}</strong></div>:
     <label className="field"><span>Pessoa</span><select required value={connectionId} onChange={event=>setConnectionId(event.target.value)}><option value="">Selecione</option>{options.map(connection=><option key={connection.id} value={connection.id}>{connection.name}</option>)}</select></label>}
    {canChangePayer?<PayerField payer={payer} other={other} onChange={setPayer}/>:<div className="field"><span>Quem paga a despesa original?</span><strong>{previousPayer==='owner'?'Eu':other}</strong></div>}
    <SplitFields label={payer==='owner'?'Parte a receber':'Parte a enviar'} mode={mode} portion={portion} onMode={mode=>{setMode(mode);setPortion('');}} onPortion={setPortion}/>
    {!bill&&<>
     <label className="field"><span>Primeiro mês</span><input required type="month" value={period.first} onChange={event=>setPeriod({first:event.target.value,last:event.target.value>period.last?event.target.value:period.last})}/></label>
     {!ongoing&&<label className="field"><span>Último mês</span><input required type="month" min={period.first} value={period.last} onChange={event=>setPeriod({...period,last:event.target.value})}/></label>}
     {fixed&&<label><input type="checkbox" checked={recurs} onChange={event=>setRecurs(event.target.checked)}/> Repetir enquanto a despesa estiver ativa</label>}
     <label className="field"><span>Dias antes do vencimento para enviar</span><input type="number" required min={0} max={30} value={leadDays} onChange={event=>setLeadDays(event.target.value)}/></label>
    </>}
   </div>
   {bill&&<p className="muted small">A divisão vale para os meses em aberto sem ajuste individual.</p>}
   {estimate&&<p className="form-note">{ongoing?'Todo mês':estimate.lines.length+' pagamento(s)'} · {payer==='owner'?'A receber de '+other:'A enviar para '+other}: <strong>{money(estimate.lines.reduce((sum,line)=>sum+line.share,0),estimate.currency)}</strong></p>}
   {invalid&&<p className="negative small">{invalid}</p>}
   {!bill&&!options.length&&<p className="muted small">Convide uma pessoa em Compartilhadas para dividir esta despesa.</p>}
   <div className="modal-actions"><button type="button" className="button" onClick={onClose}>Cancelar</button><button className="button primary" disabled={busy||!!invalid||!(bill?changed:estimate&&connectionId)}>{bill?'Salvar para os dois':'Compartilhar'}</button></div>
  </form>:bill&&<p className="muted small">{owns?'Compartilhamento encerrado ou aguardando aceite.':'Compartilhada por '+bill.person+'. A divisão é definida por quem compartilhou.'}</p>}
  {bill?.state==='pending'&&<div className="toolbar-actions">
   {owns?<button type="button" className="button" disabled={busy} onClick={()=>void run({action:'cancelBill',id:bill.id},'Proposta cancelada.')}>Cancelar proposta</button>:<>
    <button type="button" className="button primary" disabled={busy||!bill.lines.length} onClick={()=>void run({action:'acceptBill',id:bill.id},'Despesa aceita.')}>Aceitar despesa</button>
    <button type="button" className="button" disabled={busy} onClick={()=>void run({action:'declineBill',id:bill.id},'Proposta recusada.')}>Recusar</button>
   </>}
  </div>}
  {bill&&bill.lines.length>0&&<section className="shared-form" aria-label="Pagamentos do compartilhamento">
   <label className="field"><span>Mês da despesa</span><select value={paymentMonth} onChange={event=>{setPaymentMonth(event.target.value);setMonthlyEdit(null);}}>
    <option value="">Selecione o mês</option>
    {bill.lines.map(item=><option key={item.sourceMonth??item.month} value={item.sourceMonth??item.month}>{item.month.slice(5)}/{item.month.slice(0,4)}</option>)}
   </select></label>
   {line&&<div className="shared-occurrence">
    <div><strong>{money(line.share,line.currency??bill.currency)}</strong><small>Enviar até {displayDate(line.transferDate)} · Total {money(line.total,line.currency??bill.currency)}</small></div>
    {line.paidAt?<span className="positive shared-paid"><Check size={15}/>Pago</span>:bill.state==='accepted'&&<div className="toolbar-actions">
     {canManage&&<button type="button" className="button" disabled={busy} onClick={()=>setMonthlyEdit({share:inputMoney(line.share),date:line.transferDate,version:sharedPaymentVersion(bill,line)})}>Editar este mês</button>}
     {bill.owes&&<button type="button" className="button" disabled={busy} onClick={()=>void run({action:'markPaid',id:bill.id,month:paymentMonth,version:sharedPaymentVersion(bill,line)},'Pagamento registrado.')}>Marcar como pago</button>}
    </div>}
   </div>}
   {monthlyEdit&&canManage&&<form className="shared-invite" onSubmit={event=>{
    event.preventDefault();
    void run({action:'editLine',id:bill.id,month:paymentMonth,...monthlyEdit,date:isoDate(monthlyEdit.date)},'Alteração salva.');
   }}>
    <label className="field"><span>Valor da parte</span><input required inputMode="decimal" value={monthlyEdit.share} onChange={event=>setMonthlyEdit({...monthlyEdit,share:event.target.value})}/></label>
    <label className="field"><span>Data de envio</span><DateInput required value={monthlyEdit.date} onValueChange={date=>setMonthlyEdit({...monthlyEdit,date})}/></label>
    <button type="button" className="button" onClick={()=>setMonthlyEdit(null)}>Cancelar</button>
    <button className="button primary" disabled={busy}>Salvar mês</button>
   </form>}
  </section>}
  {error&&<p role="alert" className="negative">{error}</p>}
 </>;
}
