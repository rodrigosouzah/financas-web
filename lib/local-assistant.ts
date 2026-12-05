import {answerFAQ} from './assistant-faq.ts';
import {assistantRead} from './assistant-read.ts';
import {prepareAssistant,type AssistantAction} from './assistant.ts';
import {normalize,isoDate,monthIndex,monthString,money,type Profile,type Currency} from './finance.ts';
import {CREATE_FIELDS,type PlanCommand} from './assistant-plan.ts';

export interface LocalDraft {entity:AssistantAction;fields:Record<string,string>;waiting:string}
export interface LocalReply {reply:string;commands?:PlanCommand[];backup?:boolean;draft?:LocalDraft;proposalDraft?:LocalDraft;unanswered?:boolean;source:'local'}
const clean=(s:string)=>s.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/\s+/g,' ').trim();
const ACTIONS:AssistantAction[]=['expense','income','card','account','person','goal','saving'];
const allowed=new Set(['description','type','mode','amount','amountBasis','currency','category','personId','share','date','finalDate','installmentCount','cardId','accountId','name','lastFour','cardKind','limit','day','target','deadline','goalId','timing']);
const reply=(text:string,extra:Partial<LocalReply>={}):LocalReply=>({reply:text,source:'local',...extra});
export function validLocalDraft(raw:unknown):LocalDraft|undefined {
 if(!raw||typeof raw!=='object')return;
 const d=raw as LocalDraft;
 if(!ACTIONS.includes(d.entity)||!allowed.has(d.waiting)||!d.fields||typeof d.fields!=='object'||Array.isArray(d.fields))return;
 if(Object.entries(d.fields).some(([k,v])=>!allowed.has(k)||typeof v!=='string'||v.length>250))return;
 return {entity:d.entity,waiting:d.waiting,fields:{...d.fields}};
}
const command=(entity:AssistantAction,fields:Record<string,string>):PlanCommand=>({operation:'create',entity,targetId:'',reference:'',fields:Object.entries(fields).map(([field,value])=>({field,value}))});
function dateIn(s:string,today:string){
 const explicit=s.match(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{4}\b/);
 if(explicit)return isoDate(explicit[0])||'invalid';
 const n=clean(s),offset=/\banteontem\b/.test(n)?-2:/\bontem\b/.test(n)?-1:/\bamanha\b/.test(n)?1:/\bhoje\b/.test(n)?0:null;
 if(offset!==null){const d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);}
 return '';
}
function currencyIn(s:string){const n=clean(s);return /\b(eur|euros?)\b|€/.test(n)?'EUR':/\b(brl|reais|real)\b|r\s*\$/.test(n)?'BRL':/\b(usd|dolares?|dolar)\b|us\s*\$/.test(n)?'USD':'';}
function amountIn(s:string){
 const without=s.replace(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{4}\b/g,' ');
 const n=clean(without),number='([0-9]+(?:[.,][0-9]+)*)';
 const patterns=[new RegExp('(?:valor|total|limite|meta)\\s*(?:de|:|=)?\\s*(?:r\\$|us\\$|€|eur|brl|usd)?\\s*'+number),new RegExp('(?:r\\$|us\\$|€|eur|brl|usd)\\s*'+number),new RegExp(number+'\\s*(?:euros?|reais|real|dolares?|dolar|eur|brl|usd|€)')];
 for(const pattern of patterns){const m=n.match(pattern);if(m)return m[1].includes(',')?m[1]:/^\d+\.\d{1,2}$/.test(m[1])?m[1].replace('.',','):m[1];}
 return '';
}
function matches<T extends {id:string;name:string}>(items:T[],text:string){
 const norm=normalize(text);
 return items.filter(item=>normalize(item.name)&&norm.includes(normalize(item.name)));
}

function paymentDestinations(p:Profile,text:string,accountsOnly=false){
 const n=clean(text);
 const requestedCard=/\b(?:carta(?:o|oes)|faturas?)\b/.test(n);
 const requestedAccount=/\b(?:conta bancaria|na conta|da conta|pela conta|para a conta|iban)\b|^conta\b/.test(n);
 const candidates=[
  ...(!accountsOnly&&!(requestedAccount&&!requestedCard)?p.cards.map(record=>({kind:'card' as const,record})):[]),
  ...(!(requestedCard&&!requestedAccount)?p.accounts.map(record=>({kind:'account' as const,record})):[])
 ];
 const explicit=[...n.matchAll(/\b(?:final|ultimos(?: quatro| 4)?(?: digitos)?|termina(?:do)? em|iban)\s*[:#-]?\s*(\d{4})\b/g)].map(match=>match[1]);
 const identifyingText=n.replace(/\b\d{4}-\d{2}(?:-\d{2})?\b|\b\d{1,2}\/\d{1,2}\/\d{4}\b/g,' ')
  .replace(/\b(?:de|ano)\s+(?:19|20|21|22)\d{2}\b/g,' ')
  .replace(/(?:r\$|us\$|€|\b(?:eur|brl|usd)\b)\s*\d+(?:[.,]\d+)*|\d+(?:[.,]\d+)*\s*(?:€|\b(?:euros?|reais|real|dolar|dolares|eur|brl|usd)\b)/g,' ');
 const suffixes=explicit.length?explicit:[...identifyingText.matchAll(/(?:^|[^\d.,])(\d{4})(?!\d|[.,]\d)/g)].map(match=>match[1]);
 const unique=[...new Set(suffixes)];
 const named=matches(candidates.map(candidate=>candidate.record),text);
 // An unlabelled number counts as an identifier when a bank/type is supplied,
 // it is the entire reply, or it matches a registered ending.
 const hasSuffix=unique.length>0&&(explicit.length>0||named.length>0||requestedCard||requestedAccount||
  /^\d{4}$/.test(n)||candidates.some(({record})=>record.lastFour&&unique.includes(record.lastFour)));
 const matching=hasSuffix
  ? candidates.filter(({record})=>record.lastFour&&unique.includes(record.lastFour))
  : candidates.filter(({record})=>named.includes(record));
 return {
  candidates:hasSuffix&&named.length?matching.filter(({record})=>named.includes(record)):matching,
  hasSuffix,
  multipleSuffixes:hasSuffix&&unique.length>1,
  requestedCard,requestedAccount,
 };
}

function destinationChoices(candidates:ReturnType<typeof paymentDestinations>['candidates']){
 return candidates.slice(0,6).map(({kind,record})=>
  (kind==='card'?'Cartão':'Conta')+' '+record.name+(record.lastFour?' final '+record.lastFour:'')
 ).join('; ');
}
const monthNames=['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
function period(s:string,p:Profile,today:string){
 const n=clean(s),ym=n.match(/\b(20\d{2})-(0[1-9]|1[0-2])\b/);
 if(ym)return ym[0];
 if(/\b(semana|trimestre|semestre|ano passado|este ano|neste ano|ano inteiro|anual|ultimos|ultimas)\b/.test(n))return '';
 if(/mes selecionado|mes do painel/.test(n))return p.month;
 if(/mes passado|mes anterior/.test(n))return monthString(monthIndex(today)!-1);
 if(/proximo mes|mes que vem/.test(n))return monthString(monthIndex(today)!+1);
 const month=monthNames.findIndex(name=>new RegExp('\\b'+name+'\\b').test(n));
 if(month>=0){const year=n.match(/\b20\d{2}\b/);return year?year[0]+'-'+String(month+1).padStart(2,'0'):'';}
 return today.slice(0,7);
}
function formatRead(raw:unknown,scope:string,period:string){
 const data=raw as {byMonth?:{month:string;total?:Record<string,string>;bills?:{name:string;total:Record<string,string>;openTotal?:Record<string,string>}[];count?:number;toCover?:string;debits?:string;income?:string;expectedReimbursements?:string}[];plans?:{description:string;amount:string;remaining:number}[];total?:Record<string,string>;goals?:{name:string;saved:string;target:string;left:string;monthly:string}[];meaning?:string};
 const totals=(x?:Record<string,string>)=>Object.values(x??{}).join(' + ')||'0';
 if(data.plans)return 'Parcelamentos a partir de hoje:\n'+(data.plans.map(x=>`${x.description}: ${x.remaining} parcelas por vencer · ${x.amount}`).join('\n')||'Nenhum parcelamento por vencer.')+'\nTotal: '+totals(data.total)+'\n'+data.meaning;
 if(data.goals)return data.goals.map(x=>`${x.name}: ${x.saved} de ${x.target}. Faltam ${x.left}; previsão mensal ${x.monthly}.`).join('\n')||'Nenhum objetivo cadastrado.';
 return (data.byMonth??[]).map(x=>{
  if(x.bills)return `${x.month} · Faturas/vencimentos:\n`+(x.bills.map(b=>`${b.name}: ${totals(b.total)} · em aberto ${totals(b.openTotal)}`).join('\n')||'Nenhuma cobrança neste período.');
  if(x.debits)return `${x.month} · Débitos: ${x.debits}; entradas: ${x.income}; reembolsos previstos: ${x.expectedReimbursements}; falta cobrir: ${x.toCover}.`;
  return `${x.month} · ${scope==='income'?'Entradas':scope==='reimbursements'?'Reembolsos previstos':scope==='brazil'?'Contas em reais':'Despesas'}: ${totals(x.total)} (${x.count??0} lançamentos).`;
 }).join('\n')+'\n'+(data.meaning??'Valores previstos; não confirmam pagamentos.');
}
function query(p:Profile,text:string,today:string):LocalReply|null {
 const n=clean(text);
 if(!/\b(quanto|quantos|quantas|quais|qual|mostr\w*|ver|veja|consult\w*|list\w*|total|resum\w*|preciso|tenho|falt\w*|devo|gastei|gastos|despesas|faturas|vencimentos)\b/.test(n))return null;
 const monetary=/\b(quanto|total|resum\w*|quais|quantos|quantas|mostr\w*|ver|veja|consult\w*|list\w*|preciso|tenho|falt\w*|devo)\b/.test(n);
 if(!monetary)return null;
 let scope=/brasil|\bbrl\b|em reais/.test(n)?'brazil':/reembols|receber.*pessoa|me deve|me devem/.test(n)?'reimbursements':/parcel/.test(n)?'installments':/objetiv|poupanca|guardado/.test(n)?'goals':/fatura|cartao|cartoes/.test(n)?'card':/conta bancaria|debito em conta|pagar.*conta|conta.*pagar/.test(n)?'account':/entrada|salario|renda|recebi|recebimento/.test(n)?'income':/vencimento|vence|vencem/.test(n)?'due':/gastei|gasto|despesa|pagar|devo/.test(n)?'expenses':'';
 const destination=paymentDestinations(p,text);
 const {candidates,hasSuffix,multipleSuffixes}=destination;
 const people=matches(p.people.filter(x=>x.active),text);
 if((!scope||scope==='expenses'||scope==='due')&&candidates.length===1)scope=candidates[0].kind;
 if(!scope&&hasSuffix)scope=destination.requestedAccount?'account':'card';
 if(!scope&&p.types.some(t=>n.includes(clean(t))))scope='expenses';
 if(!scope)return null;
 if(/\b(casal|individual|semana|pago|pagas|pagos|atrasad[oa]s?)\b/.test(n))return reply('Esse filtro ainda não está disponível na consulta local. Use os filtros de Despesas ou consulte o total previsto de um mês.',{unanswered:true});
 if(/\b(sem|exceto|excluindo)\b/.test(n)||/\b(despesas|gastos)\b/.test(n)&&/\b(entradas|salario)\b/.test(n)||monthNames.filter(name=>new RegExp('\\b'+name+'\\b').test(n)).length>1)return reply('Consulte um grupo e um mês de cada vez no modo local.',{unanswered:true});
 if(people.length&&scope!=='reimbursements')return reply('O filtro por pessoa ainda não está disponível nesta consulta local. Use Despesas → Compartilhadas.',{unanswered:true});
 if(people.length>1)return reply('Encontrei mais de uma pessoa. Informe um único nome.');
 let targetId='';
 if(['card','account','expenses','due'].includes(scope)){
  if(multipleSuffixes||candidates.length>1)return reply('Encontrei mais de um cadastro. Escolha um: '+destinationChoices(candidates)+'.');
  if(hasSuffix&&!candidates.length)return reply('Não encontrei esse '+(scope==='account'?'cadastro de conta':'cartão ou conta')+'. Confira o banco e os últimos 4 dígitos.');
  if(scope==='card'||scope==='account')targetId=candidates.find(item=>item.kind===scope)?.record.id??'';
  if(scope==='account'&&!targetId)return reply('Qual conta? Informe o banco e os últimos 4 dígitos do IBAN.');
 }
 if(scope==='reimbursements'&&people[0])targetId=people[0].id;
 if(scope==='installments'){const plans=p.entries.filter(e=>e.kind==='expense'&&e.values.mode==='Parcelada'&&e.values.description.length>2&&normalize(text).includes(normalize(e.values.description)));if(plans.length>1)return reply('Qual parcelamento? Informe a descrição completa de apenas um.');if(plans[0])targetId=plans[0].id;}
 const typeMatches=p.types.filter(type=>new RegExp('\\b'+clean(type).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\b').test(n));
 if(typeMatches.length>1)return reply('Consulte um Tipo de cada vez para eu separar os valores corretamente.');
 const selected=period(text,p,today);
 if(!selected)return reply('Informe um mês e ano, por exemplo dezembro de 2026. Posso consultar um mês de cada vez.');
 const future=scope==='installments'&&!/\bmes|janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|20\d{2}\b/.test(n);
 try{return reply(formatRead(assistantRead(p,'consultar_contas',{scope,month:future||scope==='goals'?'':selected,endMonth:'',targetId,type:typeMatches[0]??'',day:0},today),scope,selected));}
 catch(e){return reply(e instanceof Error?e.message:'Confira a conta e o período.');}
}
const labels:Record<string,string>={descricao:'description',nome:'name',valor:'amount',moeda:'currency',tipo:'type',categoria:'category',data:'date',parcelas:'installmentCount',modalidade:'mode',limite:'limit',vencimento:'day',final:'lastFour',prazo:'deadline',meta:'target',percentual:'share'};
function labeled(text:string){
 const fields:Record<string,string>={};
 for(const part of text.split(/[;\n]/)){
  const match=part.trim().match(/^(?:(?:a|o)\s+)?([\p{L} ]+?)\s*(?:[:=]|\s+[ée]\s+)\s*(.+)$/iu);
  if(!match)continue;
  const label=clean(match[1]);
  if(Object.hasOwn(labels,label))fields[labels[label]]=match[2].trim();
 }
 return fields;
}
const descriptionPrefix=/^(?:(?:o|a)\s+)?(?:nome|descri[cç][aã]o)(?:\s+d[aeo]\s+(?:despesa|compra|lan[cç]amento|entrada))?\s*(?:[:=]\s*|\s+(?:[ée]|de|pode ser|deve ser)\s+)|^chamad[oa]\s+/iu;
const descriptionCorrection=/^(?:(?:por favor\s*[,]?\s*)?(?:corrij[ao]|corrigir|mud[ae]|mudar|troc[ae]|trocar|alter[ae]|alterar|ajust[ae]|ajustar)\s+(?:(?:o|a)\s+)?(?:nome|descri[cç][aã]o)(?:\s+d[aeo]\s+(?:despesa|compra|lan[cç]amento|entrada))?\s+(?:para|por)\s+)/iu;
const descriptionDetails=/(?<![\p{L}\d])(?:(?:valor\s*(?:de|[:=])\s*)?\d+(?:[.,]\d+)*\s*(?:€|(?:euros?|reais|real|d[óo]lar(?:es)?|EUR|BRL|USD)\b)|(?:€|R\$|US\$|(?:EUR|BRL|USD)\b)\s*\d+|\d{1,2}\/\d{1,2}\/\d{4}\b|\d{4}-\d{2}-\d{2}\b|(?:primeir[oa]\s+(?:pagamento|parcela)|(?:na|pela|no|pelo)\s+(?:conta|cart[aã]o)|(?:categoria|tipo)\s*[:=]|(?:conta|cart[aã]o)\s+(?=[^;\n]*\b\d{4}\b)|(?:[Dd]ia|[Pp]ago)\s+(?:hoje|ontem|amanh[aã])\b))/iu;

function descriptionParts(text:string){
 const name=text.trim().replace(/^[éÉ]\s+/u,'');
 const quoted=name.match(/^(?:"([^"]+)"|“([^”]+)”|'([^']+)')/u);
 if(quoted)return {description:(quoted[1]??quoted[2]??quoted[3]).trim(),details:name.slice(quoted[0].length).trim()};
 const separator=name.search(/[;\n]/);
 const first=separator<0?name:name.slice(0,separator);
 const boundary=first.search(descriptionDetails);
 const end=boundary<0?first.length:boundary;
 const description=first.slice(0,end).replace(/[\s,;:–-]+$/u,'').replace(/\s+(?:e|em|no|na|de|dia)$/iu,'').trim();
 return {description,details:(first.slice(end)+(separator<0?'':name.slice(separator))).trim()};
}

function explicitDescription(text:string){
 const start=text.match(descriptionPrefix)||text.match(descriptionCorrection);
 if(start)return descriptionParts(text.slice(start[0].length));
 // Keep surrounding fields when the label appears on a separate line or after a semicolon.
 const segments=text.split(/([;\n])/u);
 for(let i=2;i<segments.length;i+=2){
  const prefix=segments[i].trimStart().match(descriptionPrefix);
  if(!prefix)continue;
  const {description,details}=descriptionParts(segments[i].trimStart().slice(prefix[0].length));
  segments[i]=details;
  return {description,details:segments.join('')};
 }
}

const freshRegistration=/^(?:(?:por favor|quero|preciso|pode|vamos)\s*,?\s+)*(?:(?:registr\w*|cadastr\w*|adicion\w*|anot\w*|lanc\w*|inclu\w*|cri\w*)\s+(?:(?:um|uma|outr[oa]|nov[oa])\s+)*|(?:outr[oa]|nov[oa])\s+)(?:despesa|gasto|entrada|cartao|conta bancaria|conta|pessoa|objetivo|meta)\b/;
const isPaymentEntry=(entity:AssistantAction|undefined)=>entity==='expense'||entity==='income';

function inlinePaymentDescription(text:string){
 const marker=/\bcom\s+(?:(?:o|a)\s+)?(?:nome|descri[cç][aã]o)\s*(?::|=|\s+de\b)\s*/iu.exec(text);
 if(!marker)return;
 const {description,details}=descriptionParts(text.slice(marker.index+marker[0].length));
 if(description)return {description,details:text.slice(0,marker.index)+details};
}
const askDescription='Qual nome você quer usar na descrição? Envie apenas o nome, por exemplo “Academia”.';
function entityOf(text:string):AssistantAction|undefined {
 const n=clean(text),create=/\b(adicion\w*|cadastr\w*|registr\w*|lanc\w*|inclu\w*|anot\w*|cri\w*|nov[oa]|compr[aeiou]\w*|gastei|paguei|recebi|guardei|deposit\w*|economizei|reservei|gasto (?:recorrente|fixo|mensal)|despesa)\b/.test(n);
 if(!create)return;
 if(/\b(despesa|compra|gastei|comprei|gasto (?:recorrente|fixo|mensal))\b/.test(n))return 'expense';
 if(/\b(entrada|renda|salario|recebi|recebimento)\b/.test(n))return 'income';
 if(/\bcartao\b/.test(n.split(/[;\n]/)[0]))return 'card';
 if(/\b(cartao|cartoes)\b/.test(n)&&/\b(novo cartao|cadastrar cartao|cadastre.*cartao|registrar cartao|registre.*cartao|criar cartao|crie.*cartao|adicion\w*.*cartao|incluir.*cartao)\b/.test(n))return 'card';
 if(/\b(conta bancaria|nova conta|cadastrar conta|cadastre.*conta|registrar conta|registre.*conta|criar conta|crie.*conta)\b/.test(n))return 'account';
 if(/\b(pessoa|pessoa compartilhada|contato)\b/.test(n))return 'person';
 if(/\b(objetivo|meta)\b/.test(n)&&!/\b(guardar|guardei|depositei|depositar)\b/.test(n))return 'goal';
 if(/\b(guardar|guardei|depositei|depositar|economizei|reservei|poupanca)\b/.test(n))return 'saving';
 if(/\b(entrada|renda|salario|recebi|recebimento)\b/.test(n))return 'income';
 return 'expense';
}
function create(p:Profile,text:string,today:string,draft?:LocalDraft):LocalReply|null {
 const explicit=explicitDescription(text);
 const newRegistration=freshRegistration.test(clean(explicit?.details??text));
 const answersDescription=isPaymentEntry(draft?.entity)&&draft?.waiting==='description'&&!newRegistration;
 const originalFields=labeled(text);
 const fieldReply=!/[;\n]/.test(text.trim())&&Object.keys(originalFields).length===1;
 const entity=answersDescription||draft&&(fieldReply||explicit&&!newRegistration&&isPaymentEntry(draft.entity))
  ?draft!.entity:entityOf(explicit?.details??text)??draft?.entity;
 if(!entity)return null;
 const descriptionAnswer=answersDescription?clean(text).replace(/[.!?]+$/u,''):'';
 const keepDescription=/^(?:sim|confirmo|confirmar|pode manter|pode usar|esta certo|isso|isso mesmo|ok)$/.test(descriptionAnswer);
 const rejectDescription=/^(?:nao|trocar|alterar|outro nome)$/.test(descriptionAnswer);
 const supplied=isPaymentEntry(entity)
  ?explicit??(!answersDescription?inlinePaymentDescription(text):undefined)??(answersDescription&&!fieldReply&&!keepDescription&&!rejectDescription?descriptionParts(text):undefined)
  :undefined;
 if(supplied)text=supplied.details;
 else if(keepDescription||rejectDescription)text='';
 const fields=labeled(text);
 const fieldOnly=!/[;\n]/.test(text.trim())&&Object.keys(fields).length===1;
 if(supplied?.description)fields.description=supplied.description;
 if(fieldOnly&&fields.name&&!isPaymentEntry(entity))text='';
 const continuing=draft?.entity===entity&&!newRegistration;
 const f={...(continuing?draft!.fields:{}),...fields},waiting=continuing?draft?.waiting:undefined;
 if(rejectDescription)delete f.description;
 if(/(?:^|[\s:])[-−]\s*\d/.test(text))return reply('Informe um valor positivo para o cadastro. Use Entradas para dinheiro recebido.',{unanswered:true});
 if(waiting&&Object.keys(fields).length===0){
  const scalar=text.trim();
  if(waiting==='name')f.name=scalar;
  if(['amount','limit','target','installmentCount','day','lastFour','share'].includes(waiting)&&/^\d+(?:[.,]\d+)?%?$/.test(scalar))f[waiting]=scalar.replace('%','').replace(/^(\d+)\.(\d{1,2})$/,'$1,$2');
  if(waiting==='amountBasis'&&/\b(total|compra inteira|valor da compra)\b/.test(clean(text)))f.amountBasis='total';
  if(waiting==='amountBasis'&&/\b(mensal|cada parcela|por parcela|parcela)\b/.test(clean(text)))f.amountBasis='monthly';
 }
 const n=clean(text);
 const ask=(key:string,question:string)=>reply(question,{draft:{entity,fields:f,waiting:key}});
 const date=dateIn(text,today),currency=currencyIn(text),amount=amountIn(text)||amountIn(fields.amount??'');
 if(date==='invalid')return ask('date','Essa data não é válida. Informe DD/MM/AAAA.');
 if(date)f[entity==='goal'?'deadline':'date']=date;
 if(currency)f.currency=currency;
 if(f.currency)f.currency=currencyIn(f.currency)||f.currency;
 if(amount)f[entity==='card'?'limit':entity==='goal'?'target':'amount']=amount;
 if(/\b(parcelad[oa]|parcelas|vezes|\d+\s*x)\b/.test(n)&&entity==='expense')f.mode='Parcelada';
 else if(/\b(recorrente|fix[oa]|mensal|mensalmente|por mes|a cada mes|todo mes|todos os meses)\b/.test(n))f.mode='Fixa';
 else if(!f.mode)f.mode='Avulsa';
 const count=n.match(/\b(?:em\s+)?(\d{1,3})\s*(?:parcelas|vezes|x)\b/);if(count)f.installmentCount=count[1];
 if(/\b(valor total|total da compra|total de|compra inteira)\b/.test(n))f.amountBasis='total';
 if(/\b(por parcela|cada parcela|parcelas de|valor mensal)\b/.test(n))f.amountBasis='monthly';
 if(entity==='expense'&&f.mode!=='Parcelada')f.amountBasis='total';
 const last=n.match(/\b(?:final|iban|terminado em)\s*(\d{4})\b/);if(last)f.lastFour=last[1];
 const day=n.match(/\b(?:vence|vencimento|paga(?:mento)?)\s*(?:no|todo|dia|:)?\s*(?:dia\s*)?(\d{1,2})\b/);if(day)f.day=day[1];
 if(/\bcredito\b/.test(n))f.cardKind='Crédito';if(/\bdebito\b/.test(n)&&entity==='card')f.cardKind='Débito';
 const people=matches(p.people.filter(x=>x.active),text),goals=matches(p.goals,text);
 if(entity==='expense'||entity==='income'){
  const {candidates,hasSuffix,multipleSuffixes,requestedCard,requestedAccount}=paymentDestinations(p,text,entity==='income');
  if(multipleSuffixes||candidates.length>1){
   const choices=destinationChoices(candidates);
   return ask('accountId',choices?'Encontrei mais de um destino. Escolha um: '+choices+'.':'Informe um único destino, com o banco e os últimos 4 dígitos.');
  }
  if(!candidates.length&&(hasSuffix||waiting==='accountId'&&(requestedCard||requestedAccount))){
   return ask('accountId','Não encontrei esse destino cadastrado. Confira o banco, se é cartão ou conta, e os últimos 4 dígitos.');
  }
  if(candidates.length===1){
   const {kind,record}=candidates[0];
   if(kind==='card'){f.cardId=record.id;delete f.accountId;}
   else {f.accountId=record.id;delete f.cardId;}
   f.currency ||= record.currency;
  }
 }
 if(goals.length===1&&entity==='saving'){f.goalId=goals[0].id;f.currency ||= goals[0].currency;}
 if(entity==='expense'){
  f.category ||= 'Individual';
  if(/\bcasal\b/.test(n)){f.category='Casal';f.share='50';}
  if(people.length===1){f.personId=people[0].id;if(f.category!=='Casal')f.category=people[0].name;}
  if(people.length>1)return ask('category','Qual pessoa participa desta despesa?');
  const share=n.match(/\b(\d{1,3}(?:[.,]\d{1,2})?)\s*%/);if(share)f.share=share[1];
  f.share ||= f.category==='Individual'?'0':f.category==='Casal'?'50':'100';
  if(f.category==='Casal'&&!f.personId){const active=p.people.filter(x=>x.active);if(active.length===1)f.personId=active[0].id;else return ask('category','Com qual pessoa cadastrada você divide essa compra?');}
  const types=p.types.filter(x=>new RegExp('\\b'+clean(x).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\b').test(n));
  if(types.length===1)f.type=types[0];
  if(waiting==='type'){const type=p.types.find(x=>normalize(x)===normalize(text));if(type)f.type=type;}
 }
 if(!f.description&&!supplied&&!fieldReply&&!continuing&&isPaymentEntry(entity)){
  const m=text.match(/(?:descri[cç][aã]o\s*[:=]\s*|(?:em|com|para)\s+)([^;\n]+)/i);
  if(m)f.description=m[1].split(/\s+(?:no cart[aã]o|na conta|pelo cart[aã]o|dia\s+\d|em\s+\d{1,2}\/|hoje\b|ontem\b|amanh[aã]\b|categoria\b|tipo\b)/i)[0].trim();
  else {const before=text.split(/\d|€|R\$/i)[0].replace(/^.*?\b(?:gasto recorrente|despesa|gastei|comprei|recebi|registrar|registre|cadastrar|cadastre|adicionar|adicione|anotar|anote|lancar|lance)\s*/i,'').replace(/^(?:uma? |nova? )+/i,'').trim();if(before.length>2&&!/^(?:salario|entrada|recebimento|gasto|despesa|compra|nova despesa|(?:despesa |gasto |compra )?(?:recorrente|fix[oa]|parcelad[oa]))$/i.test(before))f.description=before;}
  if(f.description){
   f.description=descriptionParts(f.description).description;
   const inferred=clean(f.description);
   const generic=/^(?:(?:um|uma|novo|nova)\s+)*(?:despesa|compra|gasto|entrada|recebimento)(?:\s+(?:mensal|fix[oa]|recorrente|parcelad[oa]|avuls[oa]))*$/;
   if(generic.test(inferred)||/^(?:(?:nov[oa]|outr[oa])\s+)?(?:gasto|despesa|compra)\s+(?:fix[oa]|mensal|parcelad[oa]|avuls[oa])\b/.test(inferred)||
      /^(?:e|de|mensal|no|na|pelo|pela|cartao|conta)(?:\s+(?:cartao|conta|bancaria))?$/.test(inferred))delete f.description;
  }
  if(!f.description&&/salario/.test(n))f.description='Salário';
 }
 if(!f.name&&['card','account','person','goal'].includes(entity)){
  const m=text.match(/(?:nome\s*[:=]|chamad[oa]|(?:cart[aã]o|conta(?: banc[aá]ria)?|pessoa|objetivo|meta)\s*(?:de|do|da)?\s+)([^;\n]+)/i);
  if(m)f.name=m[1].split(/\s+(?:final|iban|em|com|limite|vence|vencimento|de cr[eé]dito|cr[eé]dito|d[eé]bito|prazo|meta|valor|eur|brl|usd)\b|\d/iu)[0].trim();
 }
 if(isPaymentEntry(entity)){
  if(f.description?.length>250)delete f.description;
  if(!f.amount)return ask('amount','Qual é o valor? Ex.: 95,00 euros.');
  if(!f.date)return ask('date','Qual é a data do primeiro pagamento? Informe DD/MM/AAAA ou hoje.');
  if(!f.cardId&&!f.accountId)return ask('accountId',entity==='income'?'Em qual conta cadastrada o dinheiro entra? Informe banco e final.':'Qual cartão ou conta paga? Informe banco e final.');
  if(!f.currency)return ask('currency','A moeda é EUR, BRL ou USD?');
  if(entity==='expense'&&!f.type)return ask('type','Qual Tipo? '+p.types.slice(0,20).join(', ')+'.');
  if(f.mode==='Parcelada'&&!f.installmentCount)return ask('installmentCount','São quantas parcelas, incluindo a primeira?');
  if(f.mode==='Parcelada'&&!f.amountBasis)return ask('amountBasis','Esse valor é o total da compra ou o valor de cada parcela?');
 }
 if(['card','account','person','goal'].includes(entity)&&!f.name)return ask('name','Qual é o nome?');
 if(['card','account'].includes(entity)&&!/^\d{4}$/.test(f.lastFour??''))return ask('lastFour','Quais são os últimos 4 dígitos? Não envie o número completo.');
 if(['card','account','goal','saving'].includes(entity)&&!f.currency)return ask('currency','Qual moeda: EUR, BRL ou USD?');
 if(entity==='card'){
  if(!f.cardKind)return ask('cardKind','É um cartão de crédito ou débito?');
  if(!f.day)return ask('day','Qual é o dia de vencimento, de 1 a 31?');
  if(f.cardKind==='Crédito'&&!f.limit)return ask('limit','Qual é o limite de crédito?');
 }
 if(entity==='goal'&&!f.target)return ask('target','Qual é o valor da meta?');
 if(entity==='goal'&&!f.deadline)return ask('deadline','Qual é o prazo? Informe DD/MM/AAAA.');
 if(entity==='saving'&&!f.amount)return ask('amount','Quanto deseja registrar como guardado?');
 if(entity==='saving'&&!f.date)return ask('date','Em qual data guardou o dinheiro?');
 // Validate the payment details before asking for the final description.
 const prepared=prepareAssistant(p,entity,{
  ...f,...(isPaymentEntry(entity)&&!f.description?{description:'Prévia'}:{}),
  installmentCount:f.installmentCount?Number(f.installmentCount):undefined,
 });
 if(prepared?.issues.length)return reply('Ainda preciso conferir: '+prepared.issues.join(' '),{draft:{entity,fields:f,waiting:waiting??(isPaymentEntry(entity)?'amount':'description')}});
 if(isPaymentEntry(entity)){
  if(!f.description)return ask('description',supplied&&supplied.description.length>250?'Use até 250 caracteres na descrição. Os outros dados foram mantidos.':askDescription);
  if(!answersDescription||!keepDescription&&!supplied?.description){
   return ask('description','Confirma “'+f.description+'” como descrição? Responda “Sim” ou envie o nome que deseja usar.');
  }
 }
 const proposalFields=Object.fromEntries(Object.entries(f).filter(([key])=>CREATE_FIELDS[entity].includes(key)));
 if(entity!=='expense'){delete proposalFields.amountBasis;delete proposalFields.installmentCount;delete proposalFields.mode;if(entity==='income')proposalFields.mode=f.mode==='Fixa'?'Fixa':'Avulsa';}
 if(entity==='expense'){delete proposalFields.name;delete proposalFields.lastFour;delete proposalFields.day;delete proposalFields.cardKind;}
 return reply('Preparei o cadastro localmente, sem usar IA externa. Confira os dados e clique em Confirmar e salvar.',{commands:[command(entity,proposalFields)],...(isPaymentEntry(entity)?{proposalDraft:{entity,fields:f,waiting:'description'}}:{})});
}
/** Deterministic grammar, not a language model. Unknown or ambiguous requests never fall through to an API. */
export function localAssistant(p:Profile,text:string,today:string,rawDraft?:unknown,rawProposalDraft?:unknown):LocalReply {
 if(text.length>5000||!isoDate(today))return reply('Use uma mensagem de até 5.000 caracteres e uma data válida.',{unanswered:true});
 const n=clean(text),draft=validLocalDraft(rawDraft)??(explicitDescription(text)?validLocalDraft(rawProposalDraft):undefined);
 if(/^(cancelar|cancela|esqueca|esquece|nova conversa|recomecar)[.! ]*$/.test(n))return reply('Rascunho cancelado. O que deseja fazer agora?');
 const result=localRequest(p,text,today,n,draft);
 return draft&&!result.commands&&!result.draft?{...result,draft}:result;
}

function localRequest(p:Profile,text:string,today:string,n:string,draft?:LocalDraft):LocalReply {
 const explicit=explicitDescription(text);
 if(explicit&&(!entityOf(explicit.details)||isPaymentEntry(draft?.entity))){
  return draft?create(p,text,today,draft)!:reply('Entendi o campo. Inicie o cadastro informando o que deseja registrar, por exemplo “Registrar despesa”, e depois envie a descrição.');
 }
 const fields=labeled(text);
 if(!/[;\n]/.test(text.trim())&&Object.keys(fields).length===1&&fields.name&&draft)return create(p,text,today,draft)!;
 if(/\b(backup|copia de seguranca)\b/.test(n)&&!/\b(restaur|import|apag|exclu)/.test(n))return reply('Posso gerar uma cópia JSON. Clique em Baixar backup JSON.',{backup:true});
 const faq=answerFAQ(text);if(faq)return reply(faq.id==='capabilities'?'No modo local posso consultar totais e preparar novos cadastros de despesas, entradas, cartões, contas, pessoas, objetivos e poupança. Peço os dados faltantes e você revisa antes de salvar. Não edito nem excluo registros existentes por conversa. Não uso API externa.':faq.answer);
 if(/^(oi|ola|bom dia|boa tarde|boa noite|e ai|ajuda)[!. ]*$/.test(n))return reply('Olá! Posso consultar totais, cadastrar despesas, entradas, cartões, contas e objetivos sem API. Ex.: “Quanto gastei neste mês?” ou “Gastei 95 euros em Crossfit hoje na conta BBVA final 1234, tipo Saúde”.');
 if(/\b(apag\w*|exclu\w*|delet\w*|limpar|alter\w*|edit\w*|corrig\w*|marcar|confirmar pagamento|esta pago|ja paguei)\b/.test(n))return reply('Para essa alteração, abra o registro na seção correspondente. O modo local ainda não edita, exclui ou confirma pagamentos por conversa.',{unanswered:true});
 if(/\b(?:e tambem|alem disso)\b/.test(n)||/\n.*\b(?:registre|cadastre|adicione|crie)\b/.test(n))return reply('No modo local, envie um cadastro ou consulta por vez.',{unanswered:true});
 if(draft?.waiting==='description'&&isPaymentEntry(draft.entity)&&!freshRegistration.test(n)){
  const read=query(p,text,today);if(read)return read;
  return create(p,text,today,draft)!;
 }
 if(/\b(registr\w*|cadastr\w*|adicion\w*|anot\w*|lanc\w*|inclu\w*|gasto recorrente|nova despesa)\b/.test(n)){const creation=create(p,text,today,draft);if(creation)return creation;}
 const read=query(p,text,today);if(read)return read;
 const result=create(p,text,today,draft);if(result)return result;
 return reply('Ainda não entendi esse pedido no modo local. Tente “Quanto gastei neste mês?” ou “Registrar despesa”. Use Reportar Problema para incluir essa forma de perguntar no log. Nenhum dado foi alterado.',{unanswered:true});
}
