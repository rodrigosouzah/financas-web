'use client';
import {openReportHandoff,sendReportToMac} from './assistant-reports';
import type {LocalDraft} from '../lib/local-assistant';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowUp,Check,ClipboardCheck,FileSpreadsheet,MessageSquarePlus,Paperclip} from 'lucide-react';
import {VERSION,displayDate,today,type Profile,type Workspace} from '../lib/finance';
import {download} from '../lib/browser-storage';
import {isPastedTable} from '../lib/assistant-queries';
import type {PlanReceipt} from '../lib/assistant-receipt';
import type {PlanItem,ReviewedPlan} from '../lib/assistant-plan';
import type {ChatMessage} from '../lib/expense-chat';

interface Reply {
 reply:string; error?:string; review?:ReviewedPlan; receipt?:PlanReceipt; signature?:string;
 draft?:LocalDraft;proposalDraft?:LocalDraft;source?:string;unanswered?:boolean;backup?:boolean;
}
const ENTITY_NAMES={expense:'Despesas',income:'Entradas',card:'Cartões',account:'Contas',person:'Compartilhadas',goal:'Poupança Objetiva',saving:'Poupança Objetiva',settings:'Início',type:'Despesas'};
const VERBS={create:'Criar',update:'Alterar',delete:'Excluir',clear:'Apagar grupo',confirm:'Confirmar ocorrência',reopen:'Reabrir ocorrência'};
const SAMPLES=[
 {label:'Faturas deste mês',text:'Quais faturas tenho neste mês? Liste os cartões, valores e vencimentos.'},
 {label:'Parcelas que faltam',text:'Quais parcelamentos ainda têm vencimentos pela frente?'},
 {label:'Cadastrar por conversa',text:'Quero cadastrar uma despesa parcelada. Ajude-me a informar só o necessário.'}
];

export function AssistantChat({profile,owner,admin,flush,onManage,onOpen,onTable,onFile,onDraftState}:{
 profile:Profile;owner:string;admin:boolean;flush:()=>Promise<unknown>;
 onManage:(draft:unknown,confirmation:string)=>Promise<{backup?:Workspace;items?:PlanItem[]}>;
 onOpen:(item:PlanItem)=>void;onTable:(text:string)=>void;onFile:(file:File)=>Promise<void>;
 onDraftState:(protect:boolean)=>void;
}) {
 const [messages,setMessages]=useState<ChatMessage[]>([]);
 const [input,setInput]=useState('');
 const [localDraft,setLocalDraft]=useState<LocalDraft|undefined>();
 const [reportBusy,setReportBusy]=useState(false),[reportStatus,setReportStatus]=useState('');
 const reportIds=useRef<Record<string,string>>({});
 const [busy,setBusy]=useState<'thinking'|'saving'|null>(null);
 const [error,setError]=useState('');
 const [pending,setPending]=useState<Reply|null>(null);
 const [applied,setApplied]=useState<PlanItem[]>([]);
 const [confirmation,setConfirmation]=useState('');
 const [dragging,setDragging]=useState(false);
 const [discardChat,setDiscardChat]=useState(false);
 const [sessionEnded,setSessionEnded]=useState(false);
 const list=useRef<HTMLDivElement>(null), attachment=useRef<HTMLInputElement>(null), editor=useRef<HTMLTextAreaElement>(null);
 const reviewPanel=useRef<HTMLElement>(null);
 const request=useRef<AbortController|null>(null), acting=useRef(false);
 const table=!!input.trim()&&isPastedTable(input);
 const review=pending?.review;
 const confirmsPayment=review?.items.some(item=>item.operation==='confirm'&&item.changes.some(change=>change.after==='Pago'));
 const confirmsReceipt=review?.items.some(item=>item.operation==='confirm'&&item.changes.some(change=>change.after==='Recebido'));
 const currentDraft=!!(input.trim()||pending||busy||localDraft);
 useEffect(()=>{onDraftState(currentDraft);},[currentDraft,onDraftState]);
 useEffect(()=>()=>{request.current?.abort();},[]);
 useEffect(()=>{
  if(!messages.length&&!busy)return;
  if(review&&reviewPanel.current)reviewPanel.current.scrollIntoView({block:'start'});
  else list.current?.scrollTo({top:list.current.scrollHeight});
 },[messages,busy,review]);
 useEffect(()=>{
  const textarea=editor.current;
  if(!textarea)return;
  textarea.style.height='auto';
  textarea.style.height=Math.min(textarea.scrollHeight,120)+'px';
 },[input]);

 async function attach(file:File) {
  if(acting.current)return;
  setError('');
  if(pending?.review){
   setError('Confirme ou descarte a proposta antes de abrir outro arquivo.');
   return;
  }
  if(!/\.(xlsx|xlsm|csv|tsv)$/i.test(file.name)) {
   setError('Anexe uma planilha Excel, CSV ou TSV.');
   return;
  }
  await onFile(file);
 }

 function send(event:FormEvent) {
  event.preventDefault();
  void sendMessage(input);
 }
 async function sendMessage(message:string) {
  if(acting.current||sessionEnded||!message.trim())return;
  if(isPastedTable(message)){
   if(review){setError('Confirme ou descarte a proposta antes de revisar a tabela.');return;}
   onTable(message);
   return;
  }
  const content=message.trim();
  if(content.length>5000){setError('Use até 5.000 caracteres ou importe uma tabela.');return;}
  const userMessage:ChatMessage={role:'user',content};
  const earlier:ChatMessage[]=[];
  let chars=content.length;
  for(let i=messages.length-1;i>=0&&earlier.length<22;i--){
   if(chars+messages[i].content.length>35000)break;
   chars+=messages[i].content.length;
   earlier.unshift(messages[i]);
  }
  if(earlier[0]?.role==='assistant')earlier.shift();
  acting.current=true;
  setError('');
  setBusy('thinking');
  const controller=new AbortController();
  request.current=controller;
  try {
   await flush();
   if(controller.signal.aborted)return;
   const response=await fetch('/api/expense-chat',{
    method:'POST',headers:{'Content-Type':'application/json','X-Financas-Owner':owner},
    body:JSON.stringify({profileId:profile.id,today:today(),localDraft,proposalDraft:pending?.review?pending.proposalDraft:undefined,messages:[...earlier,userMessage]}),
    signal:controller.signal
   });
   const result=await response.json() as Reply;
   if(!response.ok) {
    if(response.status===401||response.status===403){setSessionEnded(true);setPending(null);}
    throw Error(result.error||'Não foi possível conversar agora.');
   }
   setMessages(old=>[...old,userMessage,{role:'assistant',content:result.reply}]);
   setInput('');
   setLocalDraft(result.draft);
   setReportStatus('');
   setPending(previous=>result.review||result.backup?result:
    previous?.review&&previous.proposalDraft&&!result.draft&&!result.reply.startsWith('Rascunho cancelado.')?previous:null);
   setApplied([]);
   setConfirmation('');
  } catch(e) {
   if(e instanceof Error&&e.name!=='AbortError')setError(e.message);
  } finally {
   acting.current=false;
   request.current=null;
   setBusy(null);
  }
 }

 async function report(dispatch:boolean){
  const question=error&&input.trim()?input.trim():[...messages].reverse().find(m=>m.role==='user')?.content;
  const answer=error&&input.trim()?error:[...messages].reverse().find(m=>m.role==='assistant')?.content;
  if(!question||!answer||reportBusy)return;
  const pair=question+'\n'+answer,id=reportIds.current[pair]??crypto.randomUUID();reportIds.current[pair]=id;
  setReportBusy(true);setReportStatus('');
  let handoff:Window|undefined,launchError:unknown;
  if(dispatch){try{handoff=openReportHandoff();}catch(error){launchError=error;}}
  try{
   const response=await fetch('/api/assistant-reports',{
    method:'POST',
    headers:{'Content-Type':'application/json','X-Financas-Owner':owner},
    body:JSON.stringify({id,question,answer,version:VERSION})
   });
   const result=await response.json() as {error?:string};
   if(!response.ok)throw Error(result.error||'Não foi possível registrar.');
   if(launchError instanceof Error)throw Error('Relato salvo. '+launchError.message);
   setReportStatus(handoff?await sendReportToMac(owner,[id],handoff):'Problema registrado no log. Obrigado!');
  }catch(error){
   if(handoff&&!handoff.closed)handoff.close();
   setReportStatus(error instanceof Error?error.message:'Não foi possível encaminhar o relato.');
  }finally{setReportBusy(false);}
 }

 async function apply() {
  if(!pending||acting.current||sessionEnded)return;
  if(review?.needsDeleteWord&&confirmation!=='APAGAR'||review?.needsPaymentWord&&confirmation!=='PAGO')return;
  acting.current=true;
  setBusy('saving');
  setError('');
  try {
   const result=await onManage(pending.backup?{backup:true}:{receipt:pending.receipt,signature:pending.signature},confirmation);
   if(result.backup) download('VR-Financas-backup-'+today()+'.json',JSON.stringify(result.backup,null,2));
   const summary=result.backup?'Backup baixado.':review?.affected===1?'1 registro atualizado na nuvem.':(review?.affected??0)+' registros atualizados na nuvem.';
   setMessages(old=>[...old,{role:'assistant',content:summary}]);
   setApplied((result.items??[]).filter(item=>!['delete','clear'].includes(item.operation)));
   setPending(null);
   setConfirmation('');
  } catch(e) {
   setError(e instanceof Error?e.message:'Confira a sincronização antes de tentar novamente.');
  } finally {
   acting.current=false;
   setBusy(null);
  }
 }

 function reset() {
  setMessages([]);setInput('');setError('');setPending(null);setApplied([]);setConfirmation('');
  setDiscardChat(false);setLocalDraft(undefined);setReportStatus('');reportIds.current={};
  editor.current?.focus();
 }

 return <div className="expense-chat assistant-bills vr-conversation">
  <div className="vr-chat-scroll" ref={list} tabIndex={0} aria-label="Conversa e propostas">
   <div className={'vr-chat-content '+(!messages.length&&!busy?'vr-chat-content-empty':'')}>
    {!messages.length&&!busy&&<section className="vr-chat-welcome">
     <img src="/vr-mark.svg" width={42} height={42} alt=""/>
     <h3>Como posso ajudar?</h3>
     <div className="chat-faq-options">
      {SAMPLES.map(sample=><button type="button" className="button" key={sample.label} onClick={()=>{
       setInput(sample.text);
       editor.current?.focus();
      }}>{sample.label}</button>)}
     </div>
    </section>}
    <div className="vr-chat-log" role="log" aria-live="polite" aria-label="Mensagens">
     {messages.map((message,index)=><div className={'chat-message '+message.role} key={index}>
      <small className="vr-sr-only">{message.role==='user'?'Você':'Assistente VR'}</small>
      <p>{message.content}</p>
     </div>)}
     {busy&&<p role="status" className="muted vr-chat-status">{busy==='thinking'?'Preparando a resposta…':'Salvando a proposta…'}</p>}
    </div>
    {review&&<section ref={reviewPanel} className="chat-proposal" aria-label="Proposta para revisar">
     <h3><ClipboardCheck size={17}/> {review.items.length} {review.items.length===1?'ação':'ações'} para revisar</h3>
     <p className="small muted">Perfil {profile.name} · Proposta de {displayDate(review.date)}. As mudanças serão salvas juntas.</p>
     <ol className="assistant-review-list">{review.items.map((item,index)=><li key={index}>
      <h4>{VERBS[item.operation]} · {item.title}</h4>
      <small className="muted">{ENTITY_NAMES[item.entity]}</small>
      {item.changes.length>0&&<dl>{item.changes.map(c=><div key={c.field}><dt>{c.field}</dt><dd>{c.before&&<><del>{c.before}</del> → </>}<strong>{c.after||'—'}</strong></dd></div>)}</dl>}
      {item.warnings.map(w=><p className="negative small" key={w}>{w}</p>)}
     </li>)}</ol>
     {review.needsDeleteWord&&<label className="field"><span>Digite APAGAR para confirmar</span><input value={confirmation} disabled={!!busy} onChange={e=>setConfirmation(e.target.value)} autoComplete="off"/></label>}
     {review.needsPaymentWord&&<label className="field"><span>Digite PAGO se o dinheiro já saiu ou o reembolso já chegou</span><input value={confirmation} disabled={!!busy} onChange={e=>setConfirmation(e.target.value)} autoComplete="off"/></label>}
     <div className="toolbar-actions">
      <button className="button" disabled={!!busy} onClick={()=>{setPending(null);setConfirmation('');setMessages(old=>[...old,{role:'assistant',content:'Proposta descartada.'}]);}}>Descartar</button>
      <button className={'button '+(review.items.some(i=>i.operation==='delete'||i.operation==='clear')?'danger':'primary')} disabled={!!busy||review.needsDeleteWord&&confirmation!=='APAGAR'||review.needsPaymentWord&&confirmation!=='PAGO'} onClick={()=>void apply()}><Check size={16}/> {confirmsPayment?'Confirmar pagamento':confirmsReceipt?'Confirmar recebimento':'Confirmar e salvar'}</button>
     </div>
    </section>}
    {pending?.backup&&<button className="button" disabled={!!busy} onClick={()=>void apply()}>Baixar backup JSON</button>}
    {!!applied.length&&<div className="toolbar-actions" aria-label="Abrir registros salvos">{applied.map((item,i)=><button className="text-button" key={i} onClick={()=>onOpen(item)}>Ver {item.title}</button>)}</div>}
   </div>
  </div>
  <div className="vr-chat-bottom">
   {discardChat&&<div className="vr-chat-confirm" role="group" aria-label="Iniciar nova conversa">
    <p>Descartar o rascunho e iniciar outra conversa?</p>
    <div className="toolbar-actions">
     <button type="button" className="button" onClick={()=>setDiscardChat(false)}>Continuar aqui</button>
     <button type="button" className="button" onClick={reset}>Descartar rascunho</button>
    </div>
   </div>}
   {error&&<p className="negative vr-chat-feedback" role="alert">{error}</p>}
   {localDraft?.waiting==='description'&&localDraft.fields.description&&
    (localDraft.entity==='expense'||localDraft.entity==='income')&&<div className="toolbar-actions vr-chat-confirm-buttons">
     <button type="button" className="button primary" disabled={!!busy||sessionEnded} onClick={()=>void sendMessage('Sim')}>Confirmar descrição</button>
     <button type="button" className="button" disabled={!!busy||sessionEnded} onClick={()=>{
      setInput(localDraft.fields.description);
      requestAnimationFrame(()=>{editor.current?.focus();editor.current?.select();});
     }}>Editar descrição</button>
    </div>}
   <form className={'vr-chat-compose '+(dragging?'chat-drop-active':'')} onSubmit={send} onDragOver={event=>{
    if(!busy&&event.dataTransfer.types.includes('Files')){event.preventDefault();setDragging(true);}
   }} onDragLeave={event=>{
    if(!(event.relatedTarget instanceof Node)||!event.currentTarget.contains(event.relatedTarget))setDragging(false);
   }} onDrop={event=>{
    if(!event.dataTransfer.files.length)return;
    event.preventDefault();
    setDragging(false);
    if(!busy)void attach(event.dataTransfer.files[0]);
   }}>
    <textarea ref={editor} aria-label="Sua mensagem" value={input} onChange={event=>setInput(event.target.value)} rows={1}
     maxLength={200000} disabled={!!busy||sessionEnded}
     placeholder={localDraft?.waiting==='description'?localDraft.fields.description?'Digite “Sim” ou um novo nome':'Digite o nome para a descrição':review?'Peça uma correção à proposta…':'Escreva sua mensagem'}
     onKeyDown={event=>{
      if(event.key!=='Enter'||event.shiftKey||event.nativeEvent.isComposing||event.keyCode===229)return;
      event.preventDefault();
      if(!event.repeat)event.currentTarget.form?.requestSubmit();
     }}
     onPaste={event=>{
      const file=event.clipboardData.files[0];
      if(file){event.preventDefault();void attach(file);}
     }}/>
    <div className="vr-chat-tools">
     <input ref={attachment} type="file" hidden accept=".xlsx,.xlsm,.csv,.tsv" onChange={event=>{
      const file=event.target.files?.[0];
      event.target.value='';
      if(file)void attach(file);
     }}/>
     <button type="button" className="vr-chat-icon" aria-label="Anexar planilha" title="Anexar planilha" disabled={!!busy||sessionEnded} onClick={()=>attachment.current?.click()}><Paperclip size={19}/></button>
     <button type="button" className="vr-chat-icon" aria-label="Nova conversa" title="Nova conversa" disabled={!!busy} onClick={()=>currentDraft?setDiscardChat(true):reset()}><MessageSquarePlus size={19}/></button>
     <button type="submit" className="vr-chat-send" aria-label={table?'Revisar tabela':'Enviar mensagem'} title={table?'Revisar tabela':'Enviar mensagem'} disabled={!!busy||sessionEnded||!input.trim()}>
      {table?<FileSpreadsheet size={19}/>:<ArrowUp size={21}/>}
     </button>
    </div>
   </form>
   <div className="vr-chat-footer">
    <details className="assistant-data-note"><summary>Dados da conversa</summary><p>O assistente usa regras e cálculos do app. Relatos compartilham a pergunta e a resposta com o administrador. Evite enviar senhas e números completos de cartão.</p></details>
    {(messages.some(message=>message.role==='user')||error&&input.trim())&&<div className="vr-chat-report-actions">
     <button type="button" className="text-button" disabled={!!busy||reportBusy} onClick={()=>void report(false)}>Reportar Problema</button>
     {admin&&<button type="button" className="text-button" disabled={!!busy||reportBusy} onClick={()=>void report(true)}>Reportar e pedir correção</button>}
    </div>}
   </div>
   {reportStatus&&<p className="vr-chat-feedback" role="status">{reportStatus}</p>}
  </div>
 </div>;
}
