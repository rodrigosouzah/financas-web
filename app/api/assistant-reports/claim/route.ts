import {env} from 'cloudflare:workers';
import {initializeReports,ticketHash} from '../../../../lib/assistant-reports';
export const dynamic='force-dynamic';
export async function POST(request:Request){
 const respond=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
 if(!env.DB)return respond({error:'Indisponível.'},503);
 try{
  const raw=await request.text();if(raw.length>200)throw Error();const {ticket}=JSON.parse(raw);
  if(typeof ticket!=='string'||!/^[a-f0-9-]{72}$/.test(ticket))throw Error();
  await initializeReports(env.DB);
  const row=await env.DB.prepare(`UPDATE finance_assistant_dispatch SET state='claimed' WHERE token_hash=? AND state='pending' AND expires_at>? AND user_id IN (SELECT user_id FROM finance_roles WHERE bootstrap_key='initial-owner' AND role='superuser') RETURNING packet`).bind(await ticketHash(ticket),Date.now()).first<{packet:string}>();
  if(!row)return respond({error:'Pedido expirado ou já recebido.'},409);
  return respond({reports:JSON.parse(row.packet)});
 }catch{return respond({error:'Pedido inválido.'},400);}
}
