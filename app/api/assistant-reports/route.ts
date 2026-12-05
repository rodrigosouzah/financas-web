import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../chatgpt-auth';
import {approvalDenied,isAccessOwner} from '../../account-access';
import {confirmationOrigin} from '../../../lib/email-confirmation';
import {initializeReports,reportText,ticketHash,REPORT_LIMIT} from '../../../lib/assistant-reports';
export const dynamic='force-dynamic';
const respond=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
export async function GET(request:Request){
 const user=await getChatGPTUser();if(!user)return respond({error:'Entre na sua conta.'},401);
 if(await approvalDenied(user)||!await isAccessOwner(user))return respond({error:'Somente o administrador pode ler os relatos.'},403);
 if(!env.DB)return respond({error:'Log indisponível.'},503);
 await initializeReports(env.DB);
 const offset=Math.max(0,Math.min(100000,Number(new URL(request.url).searchParams.get('offset'))||0));
 const {results}=await env.DB.prepare('SELECT id,question,answer,version,created_at AS createdAt,state FROM finance_assistant_reports ORDER BY created_at DESC LIMIT 50 OFFSET ?').bind(Math.floor(offset)).all();
 return respond({reports:results,hasMore:results.length===50});
}
export async function POST(request:Request){
 const user=await getChatGPTUser();if(!user)return respond({error:'Entre na sua conta.'},401);
 const denied=await approvalDenied(user);if(denied)return denied;
 if(request.headers.get('Origin')!==confirmationOrigin(request.url)||request.headers.get('X-Financas-Owner')!==user.userId||!request.headers.get('Content-Type')?.includes('application/json'))return respond({error:'Pedido inválido.'},403);
 if(!env.DB)return respond({error:'Log indisponível.'},503);
 try{
  const raw=await request.text();if(raw.length>16000)throw Error('Relato muito longo.');const body=JSON.parse(raw);
  await initializeReports(env.DB);
  if(body.action==='dispatch'||body.action==='resolve'){
   if(!await isAccessOwner(user))return respond({error:'Somente o administrador pode enviar ou resolver relatos.'},403);
   if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>REPORT_LIMIT||body.ids.some((id:unknown)=>typeof id!=='string'||id.length>80))throw Error('Selecione de 1 a 10 relatos.');
   const ids=[...new Set(body.ids as string[])];
   if(body.action==='resolve'){
    await env.DB.prepare(`UPDATE finance_assistant_reports SET state='resolved' WHERE id IN (${ids.map(()=>'?').join(',')})`).bind(...ids).run();
    return respond({ok:true});
   }
   const {results}=await env.DB.prepare(`SELECT id,question,answer,version,created_at AS createdAt FROM finance_assistant_reports WHERE id IN (${ids.map(()=>'?').join(',')})`).bind(...ids).all();
   if(results.length!==ids.length)throw Error('Um relato não foi encontrado.');
   const ticket=crypto.randomUUID()+crypto.randomUUID();
   await env.DB.prepare('DELETE FROM finance_assistant_dispatch WHERE expires_at<?').bind(Date.now()).run();
   await env.DB.prepare('INSERT INTO finance_assistant_dispatch(token_hash,user_id,packet,expires_at) VALUES(?,?,?,?)').bind(await ticketHash(ticket),user.userId,JSON.stringify(results),Date.now()+120000).run();
   return respond({ticket});
  }
  const report=reportText(body),day=new Date().toISOString().slice(0,10);
  const existing=await env.DB.prepare('SELECT user_id FROM finance_assistant_reports WHERE id=?').bind(report.id).first<{user_id:string}>();
  if(existing){if(existing.user_id!==user.userId)throw Error('ID inválido.');return respond({ok:true,id:report.id});}
  const saved=await env.DB.prepare(`INSERT INTO finance_assistant_reports(id,user_id,question,answer,version,created_at) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM finance_assistant_reports WHERE user_id=? AND created_at>=?)<50 RETURNING id`).bind(report.id,user.userId,report.question,report.answer,report.version,new Date().toISOString(),user.userId,day).first();
  if(!saved)return respond({error:'Limite de 50 relatos por dia atingido.'},429);
  return respond({ok:true,id:report.id});
 }catch(error){return respond({error:error instanceof Error?error.message:'Não foi possível registrar.'},400);}
}
