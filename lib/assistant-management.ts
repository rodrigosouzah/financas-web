import {accountMonthFlow} from './direct-bills.ts';
import {type Profile,type Workspace,COLS,CURRENCIES,HEADERS,inputMoney,parseMoney,dateParts,validateEntry,validateWorkspace,normalize,charges,financiallyValid,sumCurrency,cardSummary,deletePerson,expensesLinkedToPerson,registeredExpenseIds,removeExpenseEntries} from './finance.ts';
export const ENTITIES=['expense','income','card','account','person','goal','saving','settings'] as const;
export type Entity=typeof ENTITIES[number];
export interface ManagementDraft {operation:'update'|'delete'|'clear'|'backup'|'totals';entity:Entity;targetId:string;before:string;changes:{field:string;value:string}[];label:string;preview:{field:string;before:string;after:string}[];warnings:string[]}
export const managementProperties={operation:{type:'string',enum:['update','delete','clear','backup','totals']},entity:{type:'string',enum:ENTITIES},targetId:{type:'string'},changes:{type:'array',items:{type:'object',additionalProperties:false,properties:{field:{type:'string'},value:{type:'string'}},required:['field','value']}}};
export const managementSchema={type:'object',additionalProperties:false,properties:managementProperties,required:Object.keys(managementProperties)};
// Compact optimistic fingerprint; authorization and revision are checked separately on server.
function fingerprint(value:unknown){const text=JSON.stringify(value);let a=2166136261,b=5381;for(let i=0;i<text.length;i++){a=Math.imul(a^text.charCodeAt(i),16777619);b=Math.imul(b,33)^text.charCodeAt(i);}return (a>>>0).toString(16)+':'+(b>>>0).toString(16)+':'+text.length;}
const collections={expense:'entries',income:'entries',card:'cards',account:'accounts',person:'people',goal:'goals',saving:'savings'} as const;
const fields:Record<Entity,string[]>={expense:[...COLS,'monthlyInstallment','personId','timing','posted','ignored'],income:[...COLS,'timing','posted','ignored'],card:['name','lastFour','kind','currency','limit','day'],account:['name','lastFour','currency'],person:['name','active','receivingEUR','receivingBRL','receivingUSD'],goal:['name','currency','target','deadline'],saving:['amount','currency','date','goalId'],settings:['name','month','widgets','types','colors','widgetSizes','chartPreferences']};
const labels:Record<string,string>={...Object.fromEntries(COLS.map((k,i)=>[k,HEADERS[i]])),name:'Nome',lastFour:'Últimos 4 dígitos',kind:'Tipo',limit:'Limite',day:'Vencimento',balance:'Saldo',balanceDate:'Data do saldo',active:'Ativa',target:'Meta',deadline:'Prazo',goalId:'Objetivo',timing:'Recorrência',month:'Mês',widgets:'Widgets visíveis e ordem',types:'Tipos',colors:'Cores dos tipos',widgetSizes:'Tamanhos dos widgets',chartPreferences:'Gráficos'};
function record(p:Profile,entity:Entity,id:string):any {if(entity==='settings'){if(id!==p.id)throw Error('Perfil inválido.');return {id:p.id,...Object.fromEntries(fields.settings.map(k=>[k,(p as any)[k]]))};}const r=(p[collections[entity]] as any[]).find(x=>x.id===id&&(entity!=='expense'&&entity!=='income'||x.kind===entity));if(!r)throw Error('O registro não existe mais neste perfil.');return r;}
function display(r:any,e:Entity,k:string):string{const x=(e==='expense'||e==='income')&&(COLS.includes(k as any)||k==='monthlyInstallment')?r.values[k]:k.startsWith('receiving')?r.reimbursementAccounts?.[k.slice(9)]:r[k];return ['limit','balance','target'].includes(k)||e==='saving'&&k==='amount'?inputMoney(x):typeof x==='object'?JSON.stringify(x):String(x??'');}
export function managementContext(p:Profile,query:string,entityFilter?:string,onlyMatches=false){const words=query.split(/\s+/).map(normalize).filter(x=>x.length>1);return ENTITIES.filter(entity=>!entityFilter||entity===entityFilter).flatMap<{entity:Entity;id:string;fields:Record<string,unknown>}>(entity=>entity==='settings'?[{entity,id:p.id,fields:record(p,entity,p.id)}]:(p[collections[entity]] as any[]).filter(r=>entity!=='expense'&&entity!=='income'||r.kind===entity).map(r=>({entity,id:r.id,fields:Object.fromEntries(fields[entity].map(k=>[k,display(r,entity,k)]))}))).map((r,i)=>({r,i,score:words.reduce((n,w)=>n+(normalize(JSON.stringify(r.fields)).includes(w)?1:0),0)})).filter(x=>!onlyMatches||!words.length||x.score>0||x.r.id===query).sort((a,b)=>Number(b.r.id===query)-Number(a.r.id===query)||b.score-a.score||a.i-b.i).slice(0,60).map(x=>x.r);}
export function managementFields(p:Profile,entity:Entity,id:string){
 const reference=record(p,entity,id);
 return Object.fromEntries(fields[entity].map(key=>[key,{label:labels[key]??key,value:display(reference,entity,key)}]));
}
export function prepareManagement(p:Profile,input:unknown):ManagementDraft{
 if(!input||typeof input!=='object')throw Error('Proposta inválida.');const v=input as any;
 if(!['update','delete','clear','backup','totals'].includes(v.operation)||!ENTITIES.includes(v.entity)||typeof v.targetId!=='string'||!Array.isArray(v.changes)||v.changes.length>20)throw Error('Operação inválida.');
 const entity=v.entity as Entity;const broad=['clear','backup','totals'].includes(v.operation);const r=broad?{id:p.id,name:p.name}:record(p,entity,v.targetId);if(broad&&v.targetId!==p.id)throw Error('Perfil inválido.');if(entity==='settings'&&v.operation==='delete')throw Error('Não é possível excluir o perfil pelo assistente.');
 if(v.operation!=='update'&&v.changes.length)throw Error('Exclusão não pode incluir alterações.');if(v.operation==='update'&&!v.changes.length)throw Error('Informe o que deseja alterar.');
 const seen=new Set();for(const c of v.changes){if(!c||!fields[entity].includes(c.field)||typeof c.value!=='string'||c.value.length>12000||seen.has(c.field))throw Error('Campo inválido ou repetido.');seen.add(c.field);}
 const warnings:string[]=[];
 if(v.operation==='clear')warnings.push(entity==='expense'?'Excluir despesas individuais do perfil. Despesas vinculadas a pessoas serão mantidas.':'Apagar todos os registros deste grupo no perfil ativo. Esta ação é permanente.');
 if(v.operation==='delete')warnings.push(entity==='person'
  ? `Exclusão permanente da pessoa e de ${expensesLinkedToPerson(p,r).length} despesa(s) vinculada(s), incluindo suas parcelas e reembolsos.`
  : 'Exclusão permanente deste registro. Lançamentos vinculados não serão apagados; vínculos ausentes precisarão de correção.');
 if((entity==='expense'||entity==='income')&&r.legacy&&v.changes.some((c:any)=>['amount','currency','date','finalDate','mode'].includes(c.field)))warnings.push('Esta alteração substitui o cronograma histórico por um novo cálculo a partir dos campos revisados.');
 const label=(v.operation==='clear'?'TODOS · '+entity+' · ':'')+(r.name??r.values?.description??'Poupança');const draft:ManagementDraft={operation:v.operation,entity,targetId:r.id,before:fingerprint(broad?p:r),changes:v.changes.map((c:any)=>({field:c.field,value:c.value})),label,preview:v.changes.map((c:any)=>({field:labels[c.field]??c.field,before:display(r,entity,c.field),after:c.value})),warnings};
 applyManagement(p,draft);return draft;
}
export function applyManagement(p:Profile,d:ManagementDraft):Profile{
 if(['backup','totals'].includes(d.operation))return p;
 if(d.operation==='clear'){if(d.targetId!==p.id||fingerprint(p)!==d.before)throw Error('O perfil mudou. Revise uma nova proposta.');if(d.entity==='expense'){const protectedIds=registeredExpenseIds(p);return removeExpenseEntries(p,new Set(p.entries.filter(e=>e.kind==='expense'&&!protectedIds.has(e.id)).map(e=>e.id)));}const n=structuredClone(p);if(d.entity==='settings'){n.entries=[];n.cards=[];n.accounts=[];n.people=[];n.goals=[];n.savings=[];n.imports=[];}else if(d.entity==='income')n.entries=n.entries.filter(e=>e.kind!=='income');else{if(d.entity==='person'&&n.people.some(person=>expensesLinkedToPerson(n,person).length))throw Error('Existem despesas vinculadas a pessoas. Reatribua as despesas antes de excluir as pessoas.');if(d.entity==='goal'&&n.savings.some(s=>s.goalId))throw Error('Realocar os depósitos antes de excluir os objetivos.');(n as any)[collections[d.entity]]=[];}return n;}
 const r=record(p,d.entity,d.targetId);if(fingerprint(r)!==d.before)throw Error('O registro mudou. Peça uma nova proposta para revisar os valores atuais.');
 const next=structuredClone(p);if(d.operation==='delete'){if(d.entity==='person')return deletePerson(p,d.targetId);if(d.entity==='expense'&&registeredExpenseIds(p).has(d.targetId))throw Error('Para excluir esta despesa, exclua a pessoa vinculada.');const key=collections[d.entity as Exclude<Entity,'settings'>];if(!key)throw Error('Exclusão inválida.');if(d.entity==='goal'&&p.savings.some(s=>s.goalId===r.id))throw Error('Realocar os depósitos deste objetivo antes de excluí-lo.');(next as any)[key]=(next[key] as any[]).filter(x=>x.id!==r.id);return next;}
 if(r.legacy&&d.changes.some(c=>c.field==='monthlyInstallment')&&!d.changes.some(c=>['amount','currency','date','finalDate','mode'].includes(c.field)))throw Error('Esta parcela usa o cronograma do banco. Informe claramente a substituição completa para recalcular.');
 const target:any=d.entity==='settings'?next:record(next,d.entity,d.targetId);
 for(const {field,value} of d.changes){if(!fields[d.entity].includes(field))throw Error('Campo não permitido.');
 if((d.entity==='expense'||d.entity==='income')&&(COLS.includes(field as any)||field==='monthlyInstallment'))target.values[field]=value;
 else if(['limit','balance','target'].includes(field)||d.entity==='saving'&&field==='amount'){const amount=parseMoney(value);if(amount===null)throw Error('Valor monetário inválido.');target[field]=amount;}
 else if(field==='day'){if(!/^\d{1,2}$/.test(value))throw Error('Dia inválido.');target.day=+value;}
 else if(['active','posted','ignored'].includes(field)){if(!['true','false'].includes(value))throw Error('Use true ou false para ativo.');target[field]=value==='true';}
 else if(field.startsWith('receiving')){const currency=field.slice(9);if(value&&!p.accounts.some(a=>a.id===value&&a.currency===currency))throw Error('Conta de reembolso inválida.');target.reimbursementAccounts={...target.reimbursementAccounts,[currency]:value};}
 else if(d.entity==='settings'&&['widgets','types','colors','widgetSizes','chartPreferences'].includes(field))target[field]=JSON.parse(value);
 else target[field]=value;
 }
 if(d.entity==='expense'||d.entity==='income'){
  const changed = new Set(d.changes.map(c=>c.field));
  if(changed.has('category')&&!changed.has('share')) target.values.share=normalize(target.values.category)==='individual'?'0':normalize(target.values.category)==='casal'?'50':'100';
  if(changed.has('category')&&!changed.has('personId')){
   const category=normalize(target.values.category);
   const people=next.people.filter(x=>x.active&&(category==='casal'||normalize(x.name)===category));
   if(category!=='individual'&&people.length!==1)throw Error('Informe a pessoa que fará o reembolso.');
   target.personId=category==='individual'?undefined:people[0].id;
  }
  if(changed.has('personId')&&target.personId){
   const person=next.people.find(x=>x.active&&x.id===target.personId);
   if(!person)throw Error('Pessoa compartilhada inválida.');
   if(normalize(target.values.category)!=='casal')target.values.category=person.name;
   if(!changed.has('share')&&normalize(target.values.category)!=='casal')target.values.share='100';
  }
  if(target.values.mode!=='Parcelada')delete target.values.monthlyInstallment;
  if(changed.has('cardId')&&target.values.cardId&&!changed.has('accountId'))target.values.accountId='';
  if(changed.has('accountId')&&target.values.accountId&&!changed.has('cardId'))target.values.cardId='';
  if(target.values.cardId&&target.values.accountId&&(changed.has('cardId')||changed.has('accountId')))throw Error('Escolha um cartão ou uma conta.');
  if(changed.has('type')&&target.values.type&&!next.types.some(t=>normalize(t)===normalize(target.values.type)))throw Error('Escolha um tipo cadastrado.');
  if(r.legacy&&d.changes.some(c=>['amount','currency','date','finalDate','mode'].includes(c.field)))delete target.legacy;
  const problems=validateEntry(next,{...target,ignored:false});if(d.entity==='income'&&!next.accounts.some(a=>a.id===target.values.accountId))problems.push('Selecione a conta de destino.');if(problems.length)throw Error(problems.join(' '));
  if(d.entity==='income'&&target.values.mode==='Parcelada')throw Error('Entrada não pode ser parcelada.');
 }
 if(d.entity==='card'&&target.kind==='Crédito'&&target.limit<=0)throw Error('Informe um limite maior que zero.');
 if(d.entity==='card'&&target.kind==='Débito')target.limit=0;
 if(d.entity==='account'&&target.currency!==r.currency&&(next.entries.some(e=>e.values.accountId===r.id)||next.people.some(person=>Object.values(person.reimbursementAccounts??{}).includes(r.id))))throw Error('Remova os vínculos antes de trocar a moeda da conta.');
 if(d.entity==='card'&&target.currency!==r.currency&&next.entries.some(e=>e.values.cardId===r.id||e.legacy?.creditCardId===r.id))throw Error('Remova os vínculos antes de trocar a moeda do cartão.');
 if(d.entity==='account'&&next.accounts.some(a=>a.id!==r.id&&normalize(a.name)===normalize(target.name)&&a.currency===target.currency&&a.lastFour===target.lastFour))throw Error('Conta duplicada.');
 if(d.entity==='card'&&next.cards.some(c=>c.id!==r.id&&normalize(c.name)===normalize(target.name)&&c.lastFour===target.lastFour))throw Error('Cartão duplicado.');
 if(d.entity==='person'&&d.changes.some(c=>c.field==='name'))next.entries=next.entries.map(e=>normalize(e.values.category)===normalize(r.name)?{...e,values:{...e.values,category:target.name}}:e);
 if(d.entity==='person'&&(['individual','casal'].includes(normalize(target.name))||next.people.some(x=>x.id!==r.id&&normalize(x.name)===normalize(target.name))))throw Error('Nome de pessoa duplicado ou reservado.');
 validateWorkspace({schemaVersion:1,profiles:[next],activeId:next.id});return next;
}
export const managementInstructions=`MODO SUPERUSUÁRIO: além de novos cadastros, você pode PROPOR update ou delete de UM registro existente por mensagem. Use management e action:null,data:null. Apenas pedido explícito de alteração/exclusão, nunca pergunta/ajuda. Não diga que executou: usuário deve revisar e confirmar. Escolha entity e targetId EXATOS da lista; se ambíguo, pergunte sem proposta. Changes contém SOMENTE campos solicitados, valor texto; dinheiro em vírgula decimal, datas ISO yyyy-mm-dd. Não mude kind de expense/income. Valor do lançamento é total da compra, não mensalidade; esclareça ambiguidade. Não altere cronograma histórico sem explicar a substituição. Delete changes:[]; nunca exclua vários registros implicitamente. Settings permite name,month,widgets,types,colors,widgetSizes,chartPreferences; os últimos5 usam JSON válido conforme valores atuais. Não exponha ou altere senha, credenciais, proprietário, papel/permissões, código, dados de outros usuários ou registros não listados. Campos disponíveis são os da lista. Para apagar TODOS os registros de uma categoria, operation clear, entity a categoria, targetId id do perfil, changes:[]. Para limpar todos os dados financeiros do perfil, clear entity settings. Para gerar backup JSON do espaço próprio, backup entity settings,targetId perfil,changes:[]. Para pedir totais, operation totals,entity settings,targetId perfil,changes:[]; o app calcula números exatos, não some mentalmente. Listas de referências são parciais e ordenadas por busca: se registro não estiver listado, peça nome mais específico. Para ajuda, consulta ou novo cadastro, management:null. Não existem ações de pagamento/transferência bancária real.`;

export function managementTotals(p:Profile){
 const month=charges(p),expenses=month.filter(c=>c.entry.kind==='expense'),income=month.filter(c=>c.entry.kind==='income');
 return {month:p.month,byType:[...new Set([...p.types,...expenses.map(c=>c.entry.values.type).filter(Boolean)])].map(type=>({type,totals:sumCurrency(expenses.filter(c=>normalize(c.entry.values.type)===normalize(type)))})),installments:{monthly:sumCurrency(expenses.filter(c=>c.entry.values.mode==='Parcelada')),registeredDebt:sumCurrency(p.entries.filter(e=>e.kind==='expense'&&e.posted&&!e.ignored&&e.values.mode==='Parcelada'&&financiallyValid(e)).map(e=>({amount:e.legacy?.debt??parseMoney(e.values.amount)??0,currency:e.values.currency as any})))},expenses:sumCurrency(expenses),income:sumCurrency(income),reimbursements:sumCurrency(expenses.map(c=>({...c,amount:Math.round(c.amount*c.share/10000)}))),brazilBRL:expenses.filter(c=>c.currency==='BRL').reduce((s,c)=>s+c.amount,0),cards:p.cards.map(c=>({id:c.id,name:c.name,lastFour:c.lastFour,currency:c.currency,...cardSummary(p,c)})).map(({rows,...c})=>c),accounts:p.accounts.map(a=>({name:a.name,currency:a.currency,flow:accountMonthFlow(p,a)})).map(a=>({...a,flow:{income:a.flow.income,refunds:a.flow.refunds,expenses:a.flow.amount,net:a.flow.net}}))};
}
