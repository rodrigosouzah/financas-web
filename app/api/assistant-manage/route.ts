import {approvalDenied} from '../../account-access';
import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../chatgpt-auth';
import {isSuperuser} from '../../superuser';
import {confirmationOrigin} from '../../../lib/email-confirmation';
import {validateWorkspace} from '../../../lib/finance';
import {previewPlan} from '../../../lib/assistant-plan';
import {verifyReceipt,type PlanReceipt} from '../../../lib/assistant-receipt';
import {saveSharedWorkspace} from '../../../lib/shared-store';

export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store'};
const respond=(body:unknown,status=200)=>Response.json(body,{status,headers});

export async function POST(request:Request) {
 const user=await getChatGPTUser();
 if(!user)return respond({error:'Entre na sua conta.'},401);
 const denied=await approvalDenied(user);
 if(denied)return denied;
 if(request.headers.get('Origin')!==confirmationOrigin(request.url)||request.headers.get('X-Financas-Owner')!==user.userId)return respond({error:'Permissão de Superusuário necessária.'},403);
 if(!request.headers.get('Content-Type')?.includes('application/json'))return respond({error:'Formato inválido.'},415);
 const config=env as unknown as Record<string,string|undefined>;
 if(!env.DB)return respond({error:'Cloud indisponível.'},503);
 try {
  const raw=await request.text();
  if(raw.length>200000)throw Error('Proposta muito grande.');
  const body=JSON.parse(raw);
  const row=await env.DB.prepare('SELECT revision,payload FROM finance_workspaces WHERE user_id=?').bind(user.userId).first<{revision:number;payload:string}>();
  if(!row||row.revision!==body.revision)return respond({error:'Os dados mudaram. Sincronize e peça uma nova proposta.'},409);
  const state=validateWorkspace(JSON.parse(row.payload));
  const profile=state.profiles.find(p=>p.id===body.profileId);
  if(!profile)throw Error('Perfil não encontrado.');
  if(body.draft?.backup===true)return respond({backup:state,userId:user.userId});
  if(body.confirm!==true)throw Error('Confirme a proposta.');
  const receipt=body.draft?.receipt as PlanReceipt|undefined;
  const local=receipt?.source==='local'&&receipt.commands.every(cmd=>cmd.operation==='create');
  if(!local&&!await isSuperuser(user))return respond({error:'Use propostas do assistente local.'},403);
  const secret=receipt?.source==='local'?(config.ASSISTANT_SIGNING_SECRET||config.OPENAI_API_KEY):config.OPENAI_API_KEY;
  if(!secret||!receipt||receipt.userId!==user.userId||receipt.profileId!==profile.id||receipt.revision!==row.revision||
   !await verifyReceipt(secret,receipt,body.draft.signature)) {
   return respond({error:'Esta proposta expirou ou os dados mudaram. Peça uma nova revisão.'},409);
  }
  const {next,review}=previewPlan(profile,receipt.commands,row.revision,receipt.nonce,receipt.date);
  if(review.needsDeleteWord&&body.confirmation!=='APAGAR')throw Error('Digite APAGAR para confirmar a exclusão.');
  if(review.needsPaymentWord&&body.confirmation!=='PAGO')throw Error('Digite PAGO para registrar a confirmação.');
  const updated=validateWorkspace({...state,profiles:state.profiles.map(p=>p.id===profile.id?next:p)});
  const payload=JSON.stringify(updated);
  if(new TextEncoder().encode(payload).length>8*1024*1024)throw Error('O perfil excederia o limite de armazenamento.');
  const changed=await saveSharedWorkspace(env.DB,user.userId,row.revision,updated,new Date().toISOString());
  if(!changed)return respond({error:'Os dados mudaram. Nenhuma ação desta proposta foi aplicada.'},409);
  return respond({state:updated,revision:changed.revision,userId:user.userId,items:review.items});
 }catch(error) {
  return respond({error:error instanceof Error?error.message:'Não foi possível aplicar a proposta.'},400);
 }
}
