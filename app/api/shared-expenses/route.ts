import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../chatgpt-auth';
import {approvalDenied} from '../../account-access';
import {confirmationOrigin} from '../../../lib/email-confirmation';
import {initializeShared,readShared,writeShared} from '../../../lib/shared-store';

export const dynamic='force-dynamic';
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}});

export async function GET(request:Request){
 const db=env.DB;
 if(!db)return json({error:'Serviço indisponível.'},503);
 const user=await getChatGPTUser();
 if(!user)return json({error:'Entre na sua conta.'},401);
 const denied=await approvalDenied(user);
 if(denied)return denied;
 try{
  await initializeShared(db);
  return json({userId:user.userId,...await readShared(db,user,{month:new URL(request.url).searchParams.get('month')??undefined})});
 }catch{
  return json({error:'Não foi possível carregar as despesas compartilhadas.'},503);
 }
}
export async function POST(request:Request){
 const db=env.DB;
 if(!db)return json({error:'Serviço indisponível.'},503);
 const user=await getChatGPTUser();
 if(!user)return json({error:'Entre na sua conta.'},401);
 const denied=await approvalDenied(user);
 if(denied)return denied;
 if(request.headers.get('Origin')!==confirmationOrigin(request.url)||request.headers.get('X-Financas-Owner')!==user.userId)
  return json({error:'Sessão ou origem inválida.'},403);
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'Formato inválido.'},415);
 try{
  const raw=await request.text();
  if(raw.length>4000)throw Error('Pedido muito grande.');
  const value=JSON.parse(raw);
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Pedido inválido.');
  await initializeShared(db);
  await writeShared(db,user,value);
  return json({userId:user.userId,...await readShared(db,user,{month:typeof value.viewMonth==='string'?value.viewMonth:undefined})});
 }catch(error){
  const message=error instanceof Error?error.message:'Não foi possível salvar.';
  return json({error:/D1|SQLITE|SQL error/i.test(message)?'Não foi possível salvar as despesas compartilhadas.':message},400);
 }
}
