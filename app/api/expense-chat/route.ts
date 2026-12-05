import {localAssistant,validLocalDraft} from '../../../lib/local-assistant';
import {env} from 'cloudflare:workers';
import {approvalDenied,isAccessOwner} from '../../account-access';
import {getChatGPTUser} from '../../chatgpt-auth';
import {isSuperuser} from '../../superuser';
import {confirmationOrigin} from '../../../lib/email-confirmation';
import {isoDate,validateWorkspace} from '../../../lib/finance';
import {chatMessages} from '../../../lib/expense-chat';
import {answerFAQ,ASSISTANT_FAQ,SUPERUSER_HELP} from '../../../lib/assistant-faq';
import {statementSchema,statementInstructions,validateStatementImage,validateStatementTable} from '../../../lib/statement-image';
import {assistantPlanInstructions,planCommandSchema,previewPlan} from '../../../lib/assistant-plan';
import {assistantRead,READ_TOOLS} from '../../../lib/assistant-read';
import {signReceipt,type PlanReceipt} from '../../../lib/assistant-receipt';
import {requestAssistant} from '../../../lib/assistant-provider';

export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store'};
const respond=(body:unknown,status=200)=>Response.json(body,{status,headers});
const schema={type:'object',additionalProperties:false,properties:{
 reply:{type:'string'},commands:{type:'array',items:planCommandSchema}
},required:['reply','commands']};
type OutputItem={type:string;name?:string;call_id?:string;arguments?:string;content?:{type:string;text?:string}[]};

export async function POST(request:Request) {
 const user=await getChatGPTUser();
 if(!user)return respond({error:'Entre na sua conta.'},401);
 const denied=await approvalDenied(user);
 if(denied)return denied;
 if(request.headers.get('Origin')!==confirmationOrigin(request.url)||request.headers.get('X-Financas-Owner')!==user.userId) {
  return respond({error:'Origem da conversa inválida.'},403);
 }
 if(!request.headers.get('Content-Type')?.includes('application/json'))return respond({error:'Formato inválido.'},415);
 const config=env as unknown as Record<string,string|undefined>;
 if(!env.DB)return respond({error:'Cloud indisponível.'},503);
 let body, messages, image;
 try {
  const raw=await request.text();
  if(raw.length>5700000)throw Error();
  body=JSON.parse(raw);
  if(typeof body.profileId!=='string'||typeof body.today!=='string'||isoDate(body.today)!==body.today)throw Error();
  messages=chatMessages(body.messages,true);
  if(messages.at(-1)?.role!=='user')throw Error();
  image=body.image?validateStatementImage(body.image):null;
  if(!image&&raw.length>48000)throw Error();
 } catch {
  return respond({error:'Confira o formato da mensagem ou do anexo.'},400);
 }
 const row=await env.DB.prepare('SELECT revision,payload FROM finance_workspaces WHERE user_id=?').bind(user.userId).first<{revision:number;payload:string}>();
 const profile=row?validateWorkspace(JSON.parse(row.payload)).profiles.find(p=>p.id===body.profileId):null;
 if(!row||!profile)return respond({error:'Salve o perfil na nuvem antes de usar o assistente.'},409);
 const last=messages.at(-1)!.content;
 const help=!image&&answerFAQ(last);
 if(help&&body.useAI===true)return respond({reply:help.id==='capabilities'?SUPERUSER_HELP:help.answer,source:'faq'});
 if(!image&&/^(gere? (um )?|baixar |quero (um )?)?backup( json)?[.!]?$/i.test(last.trim()))return respond({reply:'Baixe uma cópia JSON do seu espaço financeiro.',backup:true,...(body.useAI!==true?{draft:validLocalDraft(body.localDraft)}:{})});
 if(body.useAI!==true){
  const local=image?{reply:'A leitura de imagens precisa de IA externa. Importe Excel/CSV sem API ou escolha explicitamente Usar IA externa.',source:'local',unanswered:true}:localAssistant(profile,last,body.today,body.localDraft,body.proposalDraft);
  if(!('commands' in local)||!local.commands?.length)return respond(local);
  const secret=config.ASSISTANT_SIGNING_SECRET||config.OPENAI_API_KEY;
  if(!secret)return respond({error:'A assinatura das propostas ainda não está configurada.'},503);
  try {
   const {review}=previewPlan(profile,local.commands,row.revision,crypto.randomUUID(),body.today);
   const receipt:PlanReceipt={source:'local',userId:user.userId,profileId:profile.id,revision:row.revision,nonce:review.nonce,date:review.date,expiresAt:Date.now()+15*60*1000,commands:review.commands};
   return respond({...local,commands:undefined,review,receipt,signature:await signReceipt(secret,receipt)});
  }catch(error){return respond({reply:'Confira os dados: '+(error instanceof Error?error.message:'Não foi possível preparar a proposta.'),source:'local',unanswered:true});}
 }
 if(!await isSuperuser(user))return respond({error:'A IA externa é exclusiva para Superusuários. Use o modo local.'},403);
 if(!config.OPENAI_API_KEY)return respond({error:'O serviço de IA ainda não está configurado neste ambiente.'},503);
 if(!await isAccessOwner(user)){
  const day=new Date().toISOString().slice(0,10);
  for(const [key,limit] of [[user.userId,20],['*global*',200]] as const) {
   const count=await env.DB.prepare('INSERT INTO finance_ai_usage (scope, day, count) VALUES (?, ?, 1) ON CONFLICT(scope, day) DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count').bind(key,day,limit).first();
   if(!count)return respond({error:'Limite diário do assistente atingido. Tente amanhã.'},429);
  }
 }

 const instructions=image?statementInstructions:assistantPlanInstructions+
  '\nAjuda oficial do app para dúvidas de uso: '+JSON.stringify(ASSISTANT_FAQ.map(({question,answer})=>({question,answer})))+'\nHoje (data local): '+body.today+'. Mês selecionado: '+profile.month+'. Utilize busca antes de alterar registros e consulte totais com a ferramenta.';
 const input:unknown[]=image?[{role:'user',content:[{type:'input_text',text:last},{type:'input_image',image_url:image,detail:'high'}]}]:[...messages];
 const pending=body.previousPlan;
 if(!image&&pending&&Array.isArray(pending.commands)) {
  try {
   const {review}=previewPlan(profile,pending.commands,row.revision,crypto.randomUUID(),body.today);
   input.splice(input.length-1,0,{role:'assistant',content:'Proposta anterior ainda não confirmada: '+JSON.stringify(review.commands)});
  } catch { /* An outdated draft must be reconstructed from the conversation. */ }
 }
 const signal=AbortSignal.timeout(85000);
 let calls=0;
 try {
  for(let turn=0;turn<5;turn++) {
   const {response,limit}=await requestAssistant({
    method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+config.OPENAI_API_KEY},
    body:JSON.stringify({model:config.VR_ASSISTANT_MODEL||'gpt-6-luna',store:false,instructions,input,
     ...(image?{}:{tools:READ_TOOLS,tool_choice:turn===4?'none':'auto',include:['reasoning.encrypted_content']}),
     text:{format:{type:'json_schema',name:image?'vr_statement_review':'vr_bill_assistant',strict:true,schema:image?statementSchema:schema}},
     max_output_tokens:image?7000:5200}),signal
   });
   if(!response.ok){
    if(limit==='quota')return respond({error:'A cota da API da OpenAI foi atingida. O responsável pela conta pode verificar o saldo e o limite de gastos na OpenAI.'},503);
    if(limit==='rate')return respond({error:'A OpenAI limitou temporariamente o volume de solicitações. Tente novamente em instantes.'},429);
    return respond({error:'O serviço de IA não respondeu. Nenhuma alteração foi feita.'},503);
   }
   const result=await response.json() as {status?:string;output?:OutputItem[]};
   if(result.status!=='completed'||!Array.isArray(result.output))throw Error();
   const requests=result.output.filter(x=>x.type==='function_call');
   if(requests.length) {
    calls+=requests.length;
    if(image||calls>10||turn===4)return respond({reply:'A consulta ficou ampla. Informe um período, cartão ou descrição para eu conferir.'});
    input.push(...result.output);
    for(const call of requests) {
     let value:unknown;
     try {value=assistantRead(profile,call.name??'',JSON.parse(call.arguments??''),body.today);}
     catch(error){value={error:error instanceof Error?error.message:'Consulta indisponível.'};}
     input.push({type:'function_call_output',call_id:call.call_id,output:JSON.stringify(value)});
    }
    continue;
   }
   const output=result.output.flatMap(x=>x.content??[]).filter(x=>x.type==='output_text').map(x=>x.text??'').join('');
   if(!output)return respond({reply:'Não consegui responder a esse pedido. Você pode reformular?'});
   const parsed=JSON.parse(output);
   if(image) {
    const table=validateStatementTable(parsed);
    return respond({reply:table.reply,table});
   }
   const reply=typeof parsed.reply==='string'?parsed.reply.slice(0,5000):'Confira a proposta.';
   if(!Array.isArray(parsed.commands)||!parsed.commands.length)return respond({reply});
   let reviewed;
   try {reviewed=previewPlan(profile,parsed.commands,row.revision,crypto.randomUUID(),body.today);}
   catch(error){return respond({reply:'Ainda preciso confirmar os dados antes de preparar a alteração. '+(error instanceof Error?error.message:'Confira os campos informados.')});}
   const review=reviewed.review;
   const receipt:PlanReceipt={userId:user.userId,profileId:profile.id,revision:row.revision,nonce:review.nonce,date:review.date,expiresAt:Date.now()+15*60*1000,commands:review.commands};
   const signature=await signReceipt(config.OPENAI_API_KEY,receipt);
   return respond({reply,review,receipt,signature});
  }
 } catch {
  return respond({error:'Não foi possível concluir a conversa agora. Nenhuma alteração foi feita.'},503);
 }
 return respond({error:'Não foi possível concluir a consulta.'},503);
}
