'use client';
import {sendReportToMac} from './assistant-reports';
import type {LocalDraft} from '../lib/local-assistant';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Check,ClipboardCheck,Plus,RotateCcw,Send} from 'lucide-react';
import {VERSION,displayDate,today,type Profile,type Workspace} from '../lib/finance';
import {download} from '../lib/browser-storage';
import {isPastedTable} from '../lib/assistant-queries';
import type {validateStatementTable} from '../lib/statement-image';
import type {PlanReceipt} from '../lib/assistant-receipt';
import type {PlanItem,ReviewedPlan} from '../lib/assistant-plan';
import type {ChatMessage} from '../lib/expense-chat';

interface Reply {
 reply:string; error?:string; review?:ReviewedPlan; receipt?:PlanReceipt; signature?:string;
 draft?:LocalDraft;source?:string;unanswered?:boolean;backup?:boolean; table?:ReturnType<typeof validateStatementTable>;
}
const ENTITY_NAMES={expense:'Despesas',income:'Entradas',card:'Cartões',account:'Contas',person:'Compartilhadas',goal:'Poupança Objetiva',saving:'Poupança Objetiva',settings:'Início',type:'Despesas'};
const VERBS={create:'Criar',update:'Alterar',delete:'Excluir',clear:'Apagar grupo',confirm:'Confirmar ocorrência',reopen:'Reabrir ocorrência'};
const SAMPLES=[
 {label:'Faturas deste mês',text:'Quais faturas tenho neste mês? Liste os cartões, valores e vencimentos.'},
 {label:'Parcelas que faltam',text:'Quais parcelamentos ainda têm vencimentos pela frente?'},
 {label:'Cadastrar por conversa',text:'Quero cadastrar uma despesa parcelada. Ajude-me a informar só o necessário.'}
];

export function AssistantChat({profile,owner,admin,superuser,flush,onManage,onOpen,onTable,onFile,onDraftState}:{
 profile:Profile;owner:string;admin:boolean;superuser:boolean;flush:()=>Promise<unknown>;
 onManage:(draft:unknown,confirmation:string)=>Promise<{backup?:Workspace;items?:PlanItem[]}>;
 onOpen:(item:PlanItem)=>void;onTable:(text:string)=>void;onFile:(file:File)=>Promise<void>;
 onDraftState:(protect:boolean)=>void;
}) {
 const [messages,setMessages]=useState<ChatMessage[]>([]);
 const [input,setInput]=useState('');
 const [localDraft,setLocalDraft]=useState<LocalDraft|undefined>();
 const [useAI,setUseAI]=useState(false);
 const [reportBusy,setReportBusy]=useState(false),[reportStatus,setReportStatus]=useState('');
 const reportIds=useRef<Record<string,string>>({});
 const [busy,setBusy]=useState<'thinking'|'saving'|null>(null);
 const [error,setError]=useState('');
 const [pending,setPending]=useState<Reply|null>(null);
 const [applied,setApplied]=useState<PlanItem[]>([]);
 const [confirmation,setConfirmation]=useState('');
 const [image,setImage]=useState<{data:string;name:string}|null>(null);
 const [dragging,setDragging]=useState(false);
 const [discardChat,setDiscardChat]=useState(false);
 const [sessionEnded,setSessionEnded]=useState(false);
 const list=useRef<HTMLDivElement>(null), attachment=useRef<HTMLInputElement>(null), editor=useRef<HTMLTextAreaElement>(null);
 const request=useRef<AbortController|null>(null), acting=useRef(false);
 const table=!!input.trim()&&!image&&isPastedTable(input);
 const review=pending?.review;
 const confirmsPayment=review?.items.some(item=>item.operation==='confirm'&&item.changes.some(change=>change.after==='Pago'));
 const confirmsReceipt=review?.items.some(item=>item.operation==='confirm'&&item.changes.some(change=>change.after==='Recebido'));
 const currentDraft=!!(input.trim()||pending||image||busy||localDraft);
 useEffect(()=>{onDraftState(currentDraft);},[currentDraft,onDraftState]);
 useEffect(()=>()=>{request.current?.abort();},[]);
 useEffect(()=>{list.current?.scrollTo({top:list.current.scrollHeight});},[messages,busy]);

 async function attach(file:File) {
  if(acting.current)return;
  setError('');
  if(pending?.review&& !file.type.startsWith('image/')) {
   setError('Confirme ou descarte a proposta antes de abrir outro arquivo.');
   return;
  }
  if(file.type.startsWith('image/')){
   if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>4*1024*1024){
    setError('Use PNG, JPEG ou WebP de até 4 MB.');
    return;
   }
   const reader=new FileReader();
   reader.onload=()=>setImage({data:String(reader.result),name:file.name});
   reader.onerror=()=>setError('Não foi possível ler a imagem.');
   reader.readAsDataURL(file);
   return;
  }
  if(!/\.(xlsx|xlsm|csv|tsv)$/i.test(file.name)) {
   setError('Use Excel, CSV, TSV ou imagem PNG, JPEG ou WebP.');
   return;
  }
  await onFile(file);
 }

 async function send(event:FormEvent) {
  event.preventDefault();
  if(acting.current||sessionEnded||!input.trim()&&!image)return;
  if(table){
   if(review){setError('Confirme ou descarte a proposta antes de revisar a tabela.');return;}
   onTable(input);
   return;
  }
  const content=input.trim()||(image?'Extraia as transações desta imagem para revisão.':'');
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
    body:JSON.stringify({profileId:profile.id,today:today(),useAI,localDraft:useAI?undefined:localDraft,messages:[...earlier,userMessage],
     ...(review?{previousPlan:{commands:review.commands}}:{}),...(image?{image:image.data}:{})}),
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
   setImage(null);
   setPending(result.review||result.table||result.backup?result:null);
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
  try{const response=await fetch('/api/assistant-reports',{method:'POST',headers:{'Content-Type':'application/json','X-Financas-Owner':owner},body:JSON.stringify({id,question,answer,version:VERSION})});const data=await response.json() as {error?:string};if(!response.ok)throw Error(data.error||'Não foi possível registrar.');setReportStatus(dispatch?await sendReportToMac(owner,[id]):'Problema registrado no log. Obrigado!');}catch(e){setReportStatus((e as Error).message);}finally{setReportBusy(false);}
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
  setMessages([]);setInput('');setError('');setPending(null);setApplied([]);setConfirmation('');setImage(null);
  setDiscardChat(false);setLocalDraft(undefined);setReportStatus('');reportIds.current={};
  editor.current?.focus();
 }

 return <div className="expense-chat assistant-bills">
  <div className="chat-intro">
   <div><strong>{profile.name}</strong><p className="muted small">{useAI?'IA externa · usa a API OpenAI.':'Assistente local · sem chamadas à API.'}</p></div>
   <button className="icon" title="Nova conversa" aria-label="Nova conversa" disabled={!!busy} onClick={()=>currentDraft?setDiscardChat(true):reset()}><RotateCcw size={17}/></button>
  </div>
  {discardChat&&<div className="chat-proposal">
   <p>Descartar o rascunho e iniciar outra conversa?</p>
   <div className="toolbar-actions"><button className="button" onClick={()=>setDiscardChat(false)}>Continuar aqui</button><button className="button" onClick={reset}>Descartar rascunho</button></div>
  </div>}
  <div className="chat-messages" ref={list} role="log" aria-live="polite" aria-label="Conversa com o Assistente VR">
   {!messages.length&&<p className="muted">O que você quer conferir ou cadastrar? No modo local, faça um pedido por vez.</p>}
   {messages.map((message,index)=><div className={'chat-message '+message.role} key={index}><small>{message.role==='user'?'Você':'Assistente VR'}</small><p>{message.content}</p></div>)}
   {busy&&<p role="status" className="muted">{busy==='thinking'?'Consultando e preparando a resposta…':'Salvando a proposta…'}</p>}
  </div>
  {!messages.length&&<div className="chat-faq-options">{SAMPLES.map(sample=><button type="button" className="button" key={sample.label} onClick={()=>{setInput(sample.text);editor.current?.focus();}}>{sample.label}</button>)}</div>}
  {review&&<section className="chat-proposal" aria-label="Proposta para revisar">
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
  {pending?.table&&<section className="chat-proposal">
   <h3>Extrato extraído · {pending.table.rows.length} transações</h3>
   {pending.table.warnings.map((w,i)=><p key={i} className="negative small">{w}</p>)}
   {!!pending.table.rows.length&&<><div className="assistant-statement"><table><thead><tr>{pending.table.headers.map((h,i)=><th key={i}>{h}</th>)}</tr></thead><tbody>{pending.table.rows.map((r,i)=><tr key={i}>{r.map((c,j)=><td key={j}>{c||'Revisar'}</td>)}</tr>)}</tbody></table></div>
   <button className="button primary" onClick={()=>{const result=pending.table!;onTable([result.headers,...result.rows].map(r=>r.map(c=>'"'+c.replaceAll('"','""')+'"').join('\t')).join('\n'));}}>Revisar colunas e lançamentos</button></>}
  </section>}
  <div className="toolbar-actions"><span className="small muted">Modo:</span><button type="button" className={'button '+(!useAI?'primary':'')} disabled={!!busy} onClick={()=>{setUseAI(false);setPending(null);}}>Local · sem API</button>{superuser&&<button type="button" className={'button '+(useAI?'primary':'')} disabled={!!busy} onClick={()=>{setUseAI(true);setLocalDraft(undefined);setPending(null);}}>Usar IA externa (API)</button>}</div>
  <form className={'chat-compose '+(dragging?'chat-drop-active':'')} onSubmit={send} onDragOver={e=>{if(!busy){e.preventDefault();setDragging(true);}}} onDragLeave={()=>setDragging(false)} onDrop={e=>{
   e.preventDefault();setDragging(false);const file=e.dataTransfer.files[0];if(file&&!busy)void attach(file);
  }}>
   {image&&<div className="chat-proposal"><img src={image.data} alt="Prévia do extrato" className="assistant-image"/><small>{image.name} · {useAI?'A imagem será enviada à OpenAI ao clicar em Enviar.':'No modo local, imagens não são enviadas à OpenAI. Use Excel/CSV ou escolha IA externa.'}</small><button type="button" className="button" disabled={!!busy} onClick={()=>setImage(null)}>Remover imagem</button></div>}
   <label className="field"><span>Sua mensagem</span><textarea ref={editor} value={input} onChange={e=>setInput(e.target.value)} rows={3} maxLength={200000} disabled={!!busy||sessionEnded}
    placeholder={review?'Peça uma correção à proposta…':'Ex.: Quanto vence no BBVA final 1973 em janeiro?'}
    onKeyDown={event=>{
     if(event.key!=='Enter'||event.shiftKey||event.nativeEvent.isComposing||event.keyCode===229)return;
     event.preventDefault();
     if(!event.repeat)event.currentTarget.form?.requestSubmit();
    }}
    onPaste={e=>{const file=Array.from(e.clipboardData.files).find(x=>x.type.startsWith('image/'));if(file){e.preventDefault();void attach(file);}}}/></label>
   <input ref={attachment} type="file" hidden accept=".xlsx,.xlsm,.csv,.tsv,image/png,image/jpeg,image/webp" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void attach(file);}}/>
   <div className="assistant-compose-controls"><button type="button" className="button" aria-label="Anexar planilha ou imagem" disabled={!!busy||sessionEnded} onClick={()=>attachment.current?.click()}><Plus size={16}/> Anexar</button>
    <button className="button primary" disabled={!!busy||sessionEnded||!input.trim()&&!image}><Send size={16}/>{table?'Revisar tabela':'Enviar'}</button>
   </div>
  </form>
  {error&&<p className="negative" role="alert">{error}</p>}
  {(messages.some(m=>m.role==='user')||error&&input.trim())&&<div className="chat-proposal"><p className="small muted">Ao reportar, a pergunta e a resposta serão compartilhadas com o administrador. Não envie senhas ou números completos de cartão.</p><div className="toolbar-actions"><button className="button" disabled={!!busy||reportBusy} onClick={()=>void report(false)}>Reportar Problema</button>{admin&&<button className="button" disabled={!!busy||reportBusy} onClick={()=>void report(true)}>Reportar e pedir correção</button>}</div>{reportStatus&&<p role="status">{reportStatus}</p>}</div>}
  <details className="assistant-data-note"><summary>Dados usados na conversa</summary><p>O modo local usa regras e cálculos do app; não chama a OpenAI. Os dados continuam na sua conta da nuvem. A IA externa só é usada quando você escolhe esse modo. Relatos só são salvos ao clicar em Reportar Problema. Evite senhas e números completos de cartão.</p></details>
 </div>;
}
