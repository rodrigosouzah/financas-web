'use client';
import {useState} from 'react';
import type {AssistantReport} from '../lib/assistant-reports';
const macHandoffUrl='http://127.0.0.1:8795/handoff';
export function openReportHandoff() {
 // Open within the click gesture so Safari permits the tab after the ticket request.
 const handoff=window.open('','_blank');
 if(!handoff)throw Error('Permita pop-ups para abrir o envio ao Codex.');
 handoff.opener=null;
 handoff.document.title='Enviar ao Codex';
 handoff.document.body.textContent='Preparando o envio ao Codex…';
 return handoff;
}
export async function sendReportToMac(owner:string,ids:string[],handoff:Window) {
 try{
  const response=await fetch('/api/assistant-reports',{
   method:'POST',
   headers:{'Content-Type':'application/json','X-Financas-Owner':owner},
   body:JSON.stringify({action:'dispatch',ids})
  });
  const result=await response.json() as {error?:string;ticket?:string};
  if(!response.ok||!result.ticket)throw Error(result.error||'Não foi possível preparar o envio.');
  if(handoff.closed)throw Error('A janela de envio foi fechada.');
  // The ticket stays in the fragment until the Mac page submits it locally.
  // This navigation does not depend on cross-origin access to localhost.
  handoff.location.replace(macHandoffUrl+'#'+encodeURIComponent(result.ticket));
  return 'Envio iniciado. Veja o resultado na janela “Enviar ao Codex”.';
 }catch(error){
  if(!handoff.closed)handoff.close();
  throw error;
 }
}
export function AssistantReports({owner}:{owner:string}){
 const [reports,setReports]=useState<AssistantReport[]>([]),[selected,setSelected]=useState<string[]>([]),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[offset,setOffset]=useState(0),[more,setMore]=useState(false);
 async function load(next=0){setBusy(true);setMessage('');try{const r=await fetch('/api/assistant-reports?offset='+next,{cache:'no-store'}),d=await r.json() as {error?:string;reports:AssistantReport[];hasMore:boolean};if(!r.ok)throw Error(d.error);setReports(d.reports);setMore(d.hasMore);setOffset(next);setLoaded(true);setSelected([]);}catch(e){setMessage((e as Error).message);}finally{setBusy(false);}}
 async function action(kind:'dispatch'|'resolve'){setBusy(true);setMessage('');try{if(kind==='dispatch')setMessage(await sendReportToMac(owner,selected,openReportHandoff()));else{const r=await fetch('/api/assistant-reports',{method:'POST',headers:{'Content-Type':'application/json','X-Financas-Owner':owner},body:JSON.stringify({action:'resolve',ids:selected})});if(!r.ok)throw Error('Não foi possível resolver.');await load(offset);setMessage('Relatos marcados como resolvidos.');}}catch(e){setMessage((e as Error).message);}finally{setBusy(false);}}
 return <section className="chat-proposal"><h3>Relatos do assistente local</h3><p className="small muted">Somente relatos enviados pelo botão são registrados. Revise o texto antes de encaminhar ao Codex. Até 10 relatos por pedido.</p><div className="toolbar-actions"><button className="button" disabled={busy} onClick={()=>void load(offset)}>{loaded?'Atualizar log':'Abrir log'}</button><button className="button" disabled={busy||!selected.length} onClick={()=>void action('dispatch')}>Pedir correção no Codex</button><button className="button" disabled={busy||!selected.length} onClick={()=>void action('resolve')}>Marcar resolvidos</button></div>{message&&<p role="status">{message}</p>}{reports.map(r=><article className="chat-proposal" key={r.id}><label><input type="checkbox" checked={selected.includes(r.id)} disabled={busy||!selected.includes(r.id)&&selected.length>=10} onChange={e=>setSelected(old=>e.target.checked?[...old,r.id]:old.filter(id=>id!==r.id))}/> {r.createdAt.slice(0,16).replace('T',' ')} · {r.state==='resolved'?'Resolvido':'Em aberto'} · {r.version}</label><p><strong>Pergunta:</strong> {r.question}</p><p><strong>Resposta:</strong> {r.answer}</p></article>)}{loaded&&!reports.length&&<p>Nenhum relato.</p>}{loaded&&<div className="toolbar-actions"><button className="button" disabled={busy||offset===0} onClick={()=>void load(Math.max(0,offset-50))}>Anterior</button><button className="button" disabled={busy||!more} onClick={()=>void load(offset+50)}>Próximos</button></div>}</section>;
}
