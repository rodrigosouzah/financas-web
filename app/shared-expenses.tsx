'use client';
import {useEffect,useRef,useState,type FormEvent,type Ref} from 'react';
import {ArrowDownLeft,ArrowUpRight,Check,ChevronDown,ChevronUp,Link2,Pencil,Plus} from 'lucide-react';
import {DateInput} from './date-input';
import {displayDate,isoDate,inputMoney,money,sumCurrency,monthIndex,monthString,CURRENCIES,type Entry,type Profile} from '../lib/finance';
import {buildSharedSchedule,openSharedTransfers,expenseColorTint,sharedPaymentVersion,type ConnectionPayer,type SharedBill,type SharedData,type SplitMode} from '../lib/shared-expenses';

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

export function SharedExpenses({data,profile,submit,error:loadError,flush,inviteInput,initialExpense}:{initialExpense?:Entry;inviteInput:Ref<HTMLInputElement>;data:SharedData;profile:Profile;submit:Action;error:string;flush:()=>Promise<unknown>}){
 const [email,setEmail]=useState('');
 const [alias,setAlias]=useState('');
 const [color,setColor]=useState('');
 const [editing,setEditing]=useState<{id:string;alias:string;color:string}|null>(null);
 const [connectionId,setConnectionId]=useState('');
 const [entryId,setEntryId]=useState(initialExpense?.id??'');
 const [period,setPeriod]=useState<{first:string;last:string}|null>(()=>{
  if(!initialExpense)return null;
  const {mode,date,finalDate}=initialExpense.values;
  const start=monthIndex(date);
  if(start===null)return null;
  const selected=monthIndex(profile.month)??start;
  const end=monthIndex(finalDate);
  const first=mode==='Avulsa'?start:Math.min(Math.max(start,selected),end??Infinity);
  const last=mode==='Parcelada'&&end!==null&&end-first<36?end:first;
  return {first:monthString(first),last:monthString(last)};
 });
 const [recurs,setRecurs]=useState(true);
 const [mode,setMode]=useState<SplitMode>('half');
 const [payer,setPayer]=useState<ConnectionPayer>('owner');
 const [portion,setPortion]=useState('');
 const [leadDays,setLeadDays]=useState('0');
 const [composing,setComposing]=useState(!!initialExpense);
 const sharePersonInput=useRef<HTMLSelectElement>(null);
 useEffect(()=>{
  if(!initialExpense)return;
  sharePersonInput.current?.scrollIntoView({block:'center'});
  sharePersonInput.current?.focus({preventScroll:true});
 },[initialExpense]);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const first=period?.first??profile.month,last=period?.last??profile.month;
 const options=data.connections.filter(connection=>connection.state==='accepted');
 const other=options.find(connection=>connection.id===connectionId)?.name??'A outra pessoa';
 const expenseOptions=profile.entries.filter(entry=>entry.kind==='expense'&&entry.posted&&!entry.ignored);
 const fixed=expenseOptions.find(entry=>entry.id===entryId)?.values.mode==='Fixa';
 const ongoing=fixed&&recurs;
 const ownerBills=data.bills.filter(bill=>(bill.ownProfileId===null||bill.ownProfileId===profile.id)&&(bill.state!=='cancelled'||bill.lines.some(line=>line.paidAt)));
 const pendingInviteCount=data.connections.filter(connection=>connection.incoming&&connection.state==='pending').length;
 const invitePending=data.connections.filter(connection=>connection.state==='pending');
 let estimate:ReturnType<typeof buildSharedSchedule>|null=null;
 let estimateError='';
 if(composing&&entryId){
  try{estimate=buildSharedSchedule(profile,entryId,first,ongoing?first:last,mode,portion,leadDays===''?NaN:Number(leadDays));}
  catch(error){estimateError=(error as Error).message;}
 }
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
 function share(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!estimate)return;
  void run({action:'share',connectionId,profileId:profile.id,entryId,first,last:ongoing?first:last,mode,portion,leadDays,payer,recurs:ongoing},'Despesa compartilhada. Já está disponível para a outra pessoa.',()=>{setComposing(false);setEntryId('');setPayer('owner');setRecurs(true);});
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
  <section className="surface">
   <div className="shared-title"><h2>Contas entre vocês</h2><button className="button primary" disabled={busy||!options.length||!expenseOptions.length} onClick={()=>setComposing(value=>!value)} aria-expanded={composing}><Plus size={15}/>Compartilhar despesa</button></div>
   {options.length>0&&!expenseOptions.length&&<p className="muted small">Salve uma despesa neste perfil para compartilhá-la.</p>}
   {composing&&<form className="shared-form" onSubmit={share}>
    <div className="form-grid">
     <label className="field"><span>Pessoa</span><select ref={sharePersonInput} required value={connectionId} onChange={event=>setConnectionId(event.target.value)}><option value="">Selecione</option>{options.map(connection=><option key={connection.id} value={connection.id}>{connection.name}</option>)}</select></label>
     <label className="field"><span>Despesa salva neste perfil</span><select required value={entryId} onChange={event=>setEntryId(event.target.value)}><option value="">Selecione</option>{expenseOptions.map(entry=><option key={entry.id} value={entry.id}>{entry.values.description} · {displayDate(entry.values.date)}</option>)}</select></label>
     <label className="field"><span>Primeiro mês</span><input required type="month" value={first} onChange={event=>setPeriod({first:event.target.value,last:event.target.value>last?event.target.value:last})}/></label>
     {!ongoing&&<label className="field"><span>Último mês</span><input required type="month" min={first} value={last} onChange={event=>setPeriod({first,last:event.target.value})}/></label>}
     {fixed&&<label className="checkbox"><input type="checkbox" checked={recurs} onChange={event=>setRecurs(event.target.checked)}/>Repetir enquanto a despesa estiver ativa</label>}
     <PayerField payer={payer} other={other} onChange={setPayer}/>
     <label className="field"><span>{payer==='owner'?'Parte a receber':'Parte a enviar'}</span><select value={mode} onChange={event=>setMode(event.target.value as SplitMode)}><option value="half">50% (meio a meio)</option><option value="full">100%</option><option value="percent">Outro percentual</option><option value="amount">Valor por mês</option></select></label>
     {['percent','amount'].includes(mode)&&<label className="field"><span>{mode==='percent'?'Percentual (%)':'Valor de cada mês'}</span><input required inputMode="decimal" value={portion} onChange={event=>setPortion(event.target.value)}/></label>}
     <label className="field"><span>Dias antes do vencimento para enviar</span><input type="number" required min={0} max={30} value={leadDays} onChange={event=>setLeadDays(event.target.value)}/></label>
    </div>
    {estimate&&<p className="form-note">{ongoing?'Todo mês':estimate.lines.length+' pagamento(s)'} · {payer==='owner'?'A receber de '+other:'A enviar para '+other}: <strong>{money(estimate.lines.reduce((sum,line)=>sum+line.share,0),estimate.currency)}</strong></p>}
    {estimateError&&<p className="negative small">{estimateError}</p>}
    <div className="toolbar-actions"><button type="button" className="button" onClick={()=>setComposing(false)}>Cancelar</button><button className="button primary" disabled={busy||!estimate||!connectionId}>Compartilhar</button></div>
   </form>}
   <div className="shared-bills">
    {ownerBills.length?ownerBills.map(bill=><SharedBillRow key={bill.id} bill={bill} busy={busy} month={profile.month} canEdit={options.some(connection=>connection.id===bill.connectionId)} run={run}/>):<p className="muted small">As despesas que vocês compartilharem aparecerão aqui.</p>}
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

function ConnectionColor({value,onChange}:{value:string;onChange:(color:string)=>void}){
 return <div className="shared-color-input">
  <label className="field"><span>Cor (opcional)</span><input type="color" value={value||'#0071E3'} onChange={event=>onChange(event.target.value)}/></label>
  {value&&<button type="button" className="text-button" onClick={()=>onChange('')}>Limpar cor</button>}
 </div>;
}

function SharedBillRow({bill,busy,month,canEdit,run}:{bill:SharedBill;busy:boolean;month:string;canEdit:boolean;run:(input:Record<string,unknown>,success:string,after?:()=>void)=>Promise<void>}){
 const [all,setAll]=useState(false);
 const [payerEdit,setPayerEdit]=useState<ConnectionPayer|null>(null);
 const payer=bill.connectionPayer??'owner';
 const owns=bill.ownEntryId!==null;
 const canChangePayer=canEdit&&owns&&bill.state==='accepted'&&bill.lines.length>0&&bill.lines.every(line=>!line.paidAt);
 const [edit,setEdit]=useState<{month:string;version:string;share:string;date:string}|null>(null);
 const lines=all||bill.state==='pending'?bill.lines:bill.lines.filter(line=>line.month===month||line.transferDate.slice(0,7)===month);
 const statuses={pending:'Aguardando aceite',accepted:'Aceita',declined:'Recusada',cancelled:'Cancelada'};
 const tint=expenseColorTint(bill.color);
 return <article className={tint?'shared-bill-colored':undefined} style={tint?{backgroundColor:tint,borderInlineStartColor:bill.color}:undefined}>
  <div className="shared-title">
   <div><h3>{bill.color&&<i className="shared-color-dot" style={{background:bill.color}}/>}{bill.title}</h3><p className="muted small">{bill.owes?<ArrowUpRight size={14}/>:<ArrowDownLeft size={14}/>} {bill.owes?'Para enviar a':'Para receber de'} {bill.person} · {statuses[bill.state]}</p><small className="muted">Pagamento da despesa original: {bill.owes?bill.person:'você'}</small></div>
   {canChangePayer&&payerEdit===null&&<button type="button" className="button" disabled={busy} onClick={()=>setPayerEdit(payer)}><Pencil size={14}/>Alterar quem paga</button>}
   {bill.state==='pending'&&<div className="toolbar-actions">{!owns?<><button className="button primary" disabled={busy||!bill.lines.length} onClick={()=>void run({action:'acceptBill',id:bill.id},'Despesa aceita.')}>Aceitar despesa</button><button className="button" disabled={busy} onClick={()=>void run({action:'declineBill',id:bill.id},'Despesa recusada.')}>Recusar</button></>:<button className="button" disabled={busy} onClick={()=>void run({action:'cancelBill',id:bill.id},'Proposta cancelada.')}>Cancelar proposta</button>}</div>}
  </div>
  {canChangePayer&&payerEdit!==null&&<form className="shared-invite shared-appearance-editor" onSubmit={event=>{
   event.preventDefault();
   void run({action:'editPayer',id:bill.id,payer:payerEdit,previousPayer:payer},'Responsável pelo pagamento atualizado.',()=>setPayerEdit(null));
  }}>
   <PayerField payer={payerEdit} other={bill.person} onChange={setPayerEdit}/>
   <button type="button" className="button" onClick={()=>setPayerEdit(null)}>Cancelar</button>
   <button className="button primary" disabled={busy||payerEdit===payer}>Salvar para os dois</button>
  </form>}
  {lines.map(line=><div key={line.sourceMonth??line.month} className="shared-occurrence">
   <div><strong>{money(line.share,line.currency??bill.currency)}</strong><small>Enviar até {displayDate(line.transferDate)} · Despesa vence {displayDate(line.month+'-'+String(line.billDay).padStart(2,'0'))} · Total {money(line.total,line.currency??bill.currency)}</small></div>
   {line.paidAt?<span className="positive shared-paid"><Check size={15}/>{bill.owes?'Pago por você':'Pago por '+bill.person} · {displayDate(line.paidAt.slice(0,10))}</span>:
    bill.state==='accepted'&&<div className="toolbar-actions">
     {canEdit&&<button className="button" type="button" disabled={busy} onClick={()=>setEdit({
      month:line.sourceMonth??line.month,version:sharedPaymentVersion(bill,line),share:inputMoney(line.share),date:line.transferDate,
     })}><Pencil size={14}/>Editar parte</button>}
     {bill.owes?<button className="button" disabled={busy} onClick={()=>void run({action:'markPaid',id:bill.id,month:line.sourceMonth??line.month,version:sharedPaymentVersion(bill,line)},'Pagamento registrado e visível para '+bill.person+'.')}>Marcar como pago</button>:<span className="muted small">A receber</span>}
    </div>}
  </div>)}
  {edit&&canEdit&&<form className="shared-invite" onSubmit={event=>{
   event.preventDefault();
   void run({action:'editLine',id:bill.id,...edit,date:isoDate(edit.date)},'Alteração salva e visível para '+bill.person+'.',()=>setEdit(null));
  }}>
   <label className="field"><span>Valor da parte</span><input required inputMode="decimal" value={edit.share} onChange={event=>setEdit({...edit,share:event.target.value})}/></label>
   <label className="field"><span>Data de envio</span><DateInput required value={edit.date} onValueChange={date=>setEdit({...edit,date})}/></label>
   <button type="button" className="button" onClick={()=>setEdit(null)}>Cancelar</button>
   <button className="button primary" disabled={busy}>Salvar para os dois</button>
  </form>}
  {bill.state!=='pending'&&lines.length!==bill.lines.length&&<button className="text-button" onClick={()=>setAll(true)}>Ver todos os meses</button>}
  {all&&<button className="text-button" onClick={()=>setAll(false)}>Ver apenas o mês selecionado</button>}
 </article>;
}
