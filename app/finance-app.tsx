'use client';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Link2,ShieldCheck,MessageCircle,House,CreditCard,ArrowDownLeft,ArrowUpRight,Target,Lightbulb,Bell,HelpCircle,Cloud,CloudOff,Check,Plus,Download,Upload,MoreHorizontal,Trash2,Pencil,X,ChevronDown,CalendarDays,RefreshCw,Settings2,GripVertical,EyeOff,Search,ArrowUpDown,Filter,Users,Landmark,Lock,CheckCircle,TriangleAlert,Wallet,Save,LogOut,Copy,ArrowRight,Archive,ChartPie,ChartColumn,Coins,Send,NotebookPen,CheckCheck} from 'lucide-react';
import {DateInput} from './date-input';
import {useSharedExpenses} from './use-shared-expenses';
import {SharedExpenseForm,SharedExpenses,SharedSummary} from './shared-expenses';
import {expenseColorTint,overdueSharedPayments,paymentShares,protectedExpenseIds,receivedExpenseAmount,receivedExpenseRows,reimbursementsToReceive,sharedExpenseDisplayIds,sharedPaymentsToSend,type ReceivedExpenseRow,type SharedBill} from '../lib/shared-expenses';
import {useWorkspace} from './use-workspace';
import {WidgetGrid} from './widget-grid';
import {PaymentShares} from './payment-shares';
import {PaymentCalendar} from './payment-calendar';
import {buildPaymentAccount} from '../lib/bank-account';
import {BankAccountCards} from './bank-account-cards';
import {DirectBillCards} from './direct-bills';
import {accountMonthDebits,accountMonthFlow} from '../lib/direct-bills';
import {AccessApprovals,ApprovalWaiting} from './access-approvals';
import {EntrySelect} from './entry-select';
import {MascotCompanion,MascotSettings} from './mascot';
import type {MascotReaction} from '../lib/mascot-context';
import {effectiveMascotPreferences} from '../lib/mascot';
import type {PlanItem} from '../lib/assistant-plan';
import {AssistantChat} from './expense-chat';
import {IncomePage} from './income-page';
import {CryptoPortfolio} from './crypto-portfolio';
import {CRYPTO_PURCHASE_LIMIT} from '../lib/crypto-portfolio';
import {createType,deleteType,typeChoices,expenseRows} from '../lib/expense-types';
import {SpendingTypeChart,AnnualExpenseChart} from './spending-charts';
import {dashboardWidgets,WIDGET_CATALOG_VERSION} from '../lib/widgets';
import {calendarMatches,type CalendarDirection,type CalendarMode} from '../lib/payment-calendar';
import {changeOccurrence,confirmedOccurrence,overdueBills,pruneOccurrenceHistory,upcomingBills} from '../lib/bill-control';
import {COLS,HEADERS,CURRENCIES,TYPES,MONTHS,VERSION,DEFAULT_WIDGETS,type Currency,type Column,type Profile,type Entry,type BankCard,type BankAccount,type Goal,type Workspace,type Rates,type Values,type ExpenseView,type ChartPreferences,newProfile,uid,today,currentMonth,isoDate,emptyValues,dateParts,monthIndex,monthString,displayDate,deletePerson,expensesLinkedToPerson,removeExpenseEntries,parseMoney,inputMoney,money,normalize,validateEntry,charges,installmentCount,installmentPlan,installmentOverview,installmentDetails,editInstallment,expenseTableAmounts,cardSummary,goalProgress,sumCurrency,eurTotal,convert,beneficiary,parseShare,financiallyValid,editValue,typeColor,rowBackground,renameType,validateWorkspace,pendingSummary,postPending} from '../lib/finance';
import {importDebit,readWorkbook,parseDelimited,detectMapping,mapImport,exportExcel,type WorkbookTable,type Mapping,type TableCell} from '../lib/excel';
import {readLocal,writeLocal,download,createPassword,verifyPassword} from '../lib/browser-storage';
import {findBank,paymentSourceColor,type BankBrand} from '../lib/banks';
const NAV=[['home','Início',House],['cards','Cartões',CreditCard],['accounts','Contas',Landmark],['expenses','Despesas',ArrowDownLeft],['income','Entradas',ArrowUpRight],['savings','Poupança Objetiva',Target]] as const;
type Page=typeof NAV[number][0];
type EntryDraft=Values & {installmentQuantity?:string;paymentMethod?:'accountId'|'cardId'};
type Dialog={shareMonth?:string;resumeValues?:EntryDraft;resumeDirectOnly?:boolean;seed?:Record<string,string>;values?:EntryDraft;kind:string;id?:string;entryKind?:'expense'|'income';type?:string;workbook?:WorkbookTable;name?:string;targetId?:string};
interface Notice{id:string;title:string;text:string;read:boolean;archived:boolean;resolved?:boolean}
const flags:Record<Currency,string>={EUR:'🇪🇺',BRL:'🇧🇷',USD:'🇺🇸'};
const currencyName=(c:string)=>c==='EUR'?'Euro':c==='BRL'?'Real brasileiro':'Dólar americano';
function Flag({currency}:{currency:Currency}){return <span className="flag" aria-label={currency}><img src={'/flags/'+currency.toLowerCase()+'.svg'} alt={currency}/></span>;}
function Money({amount,currency='EUR',role='neutral',large=false}:{amount:number;currency?:Currency;role?:'neutral'|'expense'|'income';large?:boolean}){return <span className={`money ${large?'large':''} ${amount===0?'':role==='expense'?'negative':role==='income'?'positive':amount<0?'negative':''}`}>{money(amount,currency,role)}</span>;}
function Progress({value}:{value:number}){return <div className="progress" role="progressbar" aria-valuenow={Math.round(Math.max(0,Math.min(1,value))*100)} aria-valuemin={0} aria-valuemax={100}><span style={{width:Math.max(0,Math.min(1,value))*100+'%'}}/></div>;}
function Logo({bank,banks}:{bank:string;banks:BankBrand[]}){const b=findBank(banks,bank);return b?.logo?<img className="bank-logo" src={'/banks/'+b.logo} alt={b.name}/>:<Landmark className="bank-logo fallback" aria-label="Banco"/>;}
function Modal({title,subtitle,children,onClose,wide=false,className='',dismissOutside=false}:{title:string;subtitle?:string;children:React.ReactNode;onClose:()=>void;wide?:boolean;className?:string;dismissOutside?:boolean}){const ref=useRef<HTMLDialogElement>(null);useEffect(()=>{ref.current?.showModal();return()=>{ref.current?.close();};},[]);return <dialog ref={ref} className={'modal '+(wide?'wide':'')+' '+className} onCancel={e=>{e.preventDefault();onClose();}} onClick={event=>{
 if(!dismissOutside||event.target!==event.currentTarget)return;
 const {left,right,top,bottom}=event.currentTarget.getBoundingClientRect();
 const {clientX,clientY}=event;
 if(clientX<left||clientX>right||clientY<top||clientY>bottom)onClose();
}} aria-label={title}><div className="modal-top"><div><h2>{title}</h2>{subtitle&&<p className="modal-subtitle">{subtitle}</p>}</div><button className="icon" aria-label="Fechar" onClick={onClose}><X size={19}/></button></div>{children}</dialog>;}
function DismissibleDetails({children}:{children:React.ReactNode}){
 const ref=useRef<HTMLDetailsElement>(null);
 useEffect(()=>{
  const outside=(event:PointerEvent)=>{const details=ref.current;if(details?.open&&event.target instanceof Node&&!details.contains(event.target))details.open=false;};
  const escape=(event:KeyboardEvent)=>{const details=ref.current;if(event.key==='Escape'&&details?.open){details.open=false;details.querySelector('summary')?.focus();}};
  document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escape);};
 },[]);
 return <details ref={ref} className="more-menu" onClick={e=>{if(e.target instanceof Element&&e.target.closest('.dropdown button'))e.currentTarget.open=false;}}>{children}</details>;
}
function Field({label,children}:{label:string;children:React.ReactNode}){return <label className="field"><span>{label}</span>{children}</label>;}
function Empty({icon:Icon=Wallet,title,text,action,onAction}:{icon?:typeof Wallet;title:string;text:string;action?:string;onAction?:()=>void}){return <div className="empty"><span className="empty-icon"><Icon size={26}/></span><h3>{title}</h3><p>{text}</p>{action&&<button className="button primary" onClick={onAction}>{action}<ArrowRight size={15}/></button>}</div>;}
function Confirm({title,text,accept,onClose,label='Excluir'}:{title:string;text:string;accept:()=>void;onClose:()=>void;label?:string}){return <Modal title={title} onClose={onClose}><p>{text}</p><div className="modal-actions"><button className="button" onClick={onClose}>Cancelar</button><button className={'button '+(label==='Excluir'?'danger':'primary')} onClick={()=>{accept();onClose();}}>{label}</button></div></Modal>;}
function MultiMoney({totals,role='neutral'}:{totals:Record<Currency,number>;role?:'neutral'|'expense'|'income'}){const visible=CURRENCIES.filter(c=>totals[c]!==0);return <div className="multi-money">{(visible.length?visible:['EUR' as Currency]).map(c=><div key={c}><Flag currency={c}/><Money amount={totals[c]} currency={c} role={role}/></div>)}</div>;}
export default function FinanceApp(){
 const [companionReaction,setCompanionReaction]=useState<MascotReaction|null>(null);
 const [assistantDraft,setAssistantDraft]=useState(false);
 const [asOf,setAsOf]=useState(today);
 useEffect(()=>{
  const refreshDate=()=>setAsOf(today());
  const timer=window.setInterval(refreshDate,30_000);
  window.addEventListener('focus',refreshDate);
  return()=>{window.clearInterval(timer);window.removeEventListener('focus',refreshDate);};
 },[]);
 const app=useWorkspace();const [page,setPage]=useState<Page>('home'),[dialog,setDialog]=useState<Dialog|null>(null),[banks,setBanks]=useState<BankBrand[]>([]),[rates,setRates]=useState<Rates|null>(null),[rateError,setRateError]=useState(''),[ratesBusy,setRatesBusy]=useState(false),[message,setMessage]=useState(''),[confirm,setConfirm]=useState<{title:string;text:string;accept:()=>void;label?:string}|null>(null);
 const [unlocked,setUnlocked]=useState<string|null>(null),[accountView,setAccountView]=useState<'accounts'|'bills'>('accounts'),[savingsView,setSavingsView]=useState<'goals'|'suggestions'|'crypto'>('goals'),[expenseTab,setExpenseTab]=useState('Todas'),[query,setQuery]=useState(''),[invoice,setInvoice]=useState<string|null>(null),[billFilter,setBillFilter]=useState<string|null>(null),[accountFilter,setAccountFilter]=useState<string|null>(null),[day,setDay]=useState<number|null>(null),[dayMode,setDayMode]=useState<CalendarMode>('Todas'),[organize,setOrganize]=useState(false),[notifications,setNotifications]=useState(false),[history,setHistory]=useState(false),[notices,setNotices]=useState<Notice[]>([]),[installPrompt,setInstallPrompt]=useState<Event|null>(null),[profileMenu,setProfileMenu]=useState(false);
 const excelInput=useRef<HTMLInputElement>(null),backupInput=useRef<HTMLInputElement>(null);
 const [calendarOpen,setCalendarOpen]=useState(true),[dayOpen,setDayOpen]=useState(false);
 const [dayDirection,setDayDirection]=useState<CalendarDirection>('expense');
 const profileControl=useRef<HTMLDivElement>(null);
 const notificationControl=useRef<HTMLButtonElement>(null);
 const notificationPanel=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(!notifications)return;
  const outside=(event:PointerEvent)=>{
   if(event.target instanceof Node&&!notificationPanel.current?.contains(event.target)&&!notificationControl.current?.contains(event.target))setNotifications(false);
  };
  const escape=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){setNotifications(false);notificationControl.current?.focus();}
  };
  document.addEventListener('pointerdown',outside,true);
  document.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escape);};
 },[notifications]);
 useEffect(()=>{
  if(!profileMenu)return;
  const outside=(event:PointerEvent)=>{if(event.target instanceof Node&&!profileControl.current?.contains(event.target))setProfileMenu(false);};
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){setProfileMenu(false);profileControl.current?.querySelector<HTMLButtonElement>('.profile-button')?.focus();}};
  document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escape);};
 },[profileMenu]);
 const profile=app.state.profiles.find(p=>p.id===app.state.activeId)??null;
 const active=profile&&(!profile.password||unlocked===profile.id)?profile:null;
 const sectionKey=app.identity&&profile?'financas:section:'+app.identity.userId+':'+profile.id:null;
 const [restoredSectionKey,setRestoredSectionKey]=useState<string|null>(null);
 useEffect(()=>{
  if(!sectionKey)return;
  try{
   const saved=JSON.parse(sessionStorage.getItem(sectionKey)??'null');
   setPage(NAV.some(([id])=>id===saved?.page)?saved.page:'home');
   setExpenseTab(['Todas','Avulsas','Fixas','Para revisar','Parceladas','Compartilhadas'].includes(saved?.expenseTab)?saved.expenseTab:'Todas');
   setAccountView(saved?.accountView==='bills'?'bills':'accounts');
   setSavingsView(saved?.savingsView==='suggestions'||saved?.savingsView==='crypto'?saved.savingsView:'goals');
  }catch{
   setPage('home');setExpenseTab('Todas');setAccountView('accounts');setSavingsView('goals');
  }
  setRestoredSectionKey(sectionKey);
 },[sectionKey]);
 useEffect(()=>{
  if(!sectionKey||sectionKey!==restoredSectionKey)return;
  try{sessionStorage.setItem(sectionKey,JSON.stringify({page,expenseTab,accountView,savingsView}));}
  catch{/* Browser storage is optional. */}
 },[sectionKey,restoredSectionKey,page,expenseTab,accountView,savingsView]);
 const sharedInviteInput=useRef<HTMLInputElement>(null);
 const shared=useSharedExpenses(app.approval==='approved'?app.identity?.userId:undefined,active?.month);
 const openShared=()=>{
  setPage('expenses');setExpenseTab('Compartilhadas');setInvoice(null);setDay(null);setBillFilter(null);setAccountFilter(null);setQuery('');
 };

 const updateProfile=(fn:(p:Profile)=>Profile)=>{if(!active)return;const id=active.id;app.change(s=>({...s,profiles:s.profiles.map(p=>p.id===id?pruneOccurrenceHistory(fn(structuredClone(p))):p)}));};
 const selectProfile=(id:string)=>{const p=app.state.profiles.find(x=>x.id===id);setProfileMenu(false);setNotices([]);setAssistantDraft(false);setCompanionReaction(null);setUnlocked(null);setPage('home');setInvoice(null);setDay(null);setBillFilter(null);setAccountFilter(null);setQuery('');app.change(s=>({...s,activeId:id}));if(p?.password)setDialog({kind:'unlock',targetId:id});};
 const tell=(value:string)=>{setMessage(value);};
 useEffect(()=>{fetch('/banks/catalog.json').then(async r=>await r.json() as {banks:BankBrand[]}).then(x=>setBanks(x.banks??[])).catch(()=>{});if('serviceWorker'in navigator)void navigator.serviceWorker.register('/sw.js').catch(()=>{});const listener=(e:Event)=>{e.preventDefault();setInstallPrompt(e);};window.addEventListener('beforeinstallprompt',listener);return()=>window.removeEventListener('beforeinstallprompt',listener);},[]);
 const refreshRates=async()=>{setRatesBusy(true);try{const r=await fetch('/api/rates');const value=await r.json() as Rates & {error?:string};if(!r.ok)throw new Error(value.error);setRates(value);await writeLocal('public-rates',value);setRateError('');}catch(e){setRateError(e instanceof Error?e.message:'Sem conexão.');}finally{setRatesBusy(false);}};
 useEffect(()=>{readLocal<Rates>('public-rates').then(x=>{if(x)setRates(x);}).catch(()=>{});void refreshRates();const t=setInterval(()=>void refreshRates(),3600000);return()=>clearInterval(t);},[]);
 useEffect(()=>{
  if(!active){setNotices([]);return;}
  const current:Notice[]=active.entries.flatMap(e=>{
   const errors=validateEntry(active,e);
   return errors.length?[{id:'entry:'+e.id,title:e.values.description||'Lançamento incompleto',text:errors.join(' '),read:false,archived:false}]:[];
  });
  const paid=shared.data.bills.flatMap(bill=>bill.owes||bill.state!=='accepted'||bill.ownProfileId!==null&&bill.ownProfileId!==active.id?[]:bill.lines.flatMap(line=>line.paidAt?[{
   id:'shared-payment:'+bill.id+':'+(line.sourceMonth??line.month),
   title:'Pagamento compartilhado registrado',
   text:bill.person+' marcou como pago '+bill.title+' · '+money(line.share,line.currency??bill.currency)+' · '+displayDate(line.paidAt.slice(0,10)),
   paidAt:line.paidAt,read:false,archived:false,
  }]:[])).sort((a,b)=>b.paidAt.localeCompare(a.paidAt));
  const sharedTitles={shared:'Nova despesa compartilhada',edited:'Despesa compartilhada atualizada',removed:'Despesa compartilhada excluída'};
  const changes=(shared.data.notices??[]).map(notice=>({
   id:'shared-notice:'+notice.id,title:sharedTitles[notice.kind],text:notice.title,read:false,archived:false,
  }));
  current.unshift(...changes,...paid);
  setNotices(old=>{
   const lookup=new Map(old.map(x=>[x.id,x]));
   const found=new Set(current.map(x=>x.id));
   return [...current.map(x=>({...x,read:lookup.get(x.id)?.read??false,archived:lookup.get(x.id)?.archived??false})),
    ...old.filter(x=>!found.has(x.id)).map(x=>({...x,resolved:true}))];
  });
 },[active?.entries,active?.cards,active?.accounts,active?.people,active?.id,shared.data.bills,shared.data.notices]);
 useEffect(()=>{if(!message)return;const t=setTimeout(()=>setMessage(''),7000);return()=>clearTimeout(t);},[message]);
 const openExcel=async(file:File)=>{try{const workbook=await readWorkbook(file);setDialog({kind:'import',workbook,name:file.name});}catch(e){tell(e instanceof Error?e.message:'Não foi possível ler o Excel.');}};
 const pasteTable=async()=>{try{const text=await navigator.clipboard.readText();const rows=parseDelimited(text);if(!rows.length)throw new Error('Copie uma tabela do Excel antes de colar.');setDialog({kind:'import',workbook:{sheets:[{name:'Colagem',rows}],missingFormulas:0},name:'Colagem do Excel'});}catch{setDialog({kind:'paste'});}};
 const savePending=(kind?:Entry['kind'])=>{if(!active)return;const count=pendingSummary(active,kind).ready;updateProfile(p=>postPending(p,kind));tell(`${count} lançamentos incluídos nos totais. Cards e calendário foram recalculados. As linhas vermelhas permanecem para correção.`);};
 const deletableExpenses=active&&shared.ready?ordinaryExpenseIds(active):[];
 function ordinaryExpenseIds(p:Profile,selection?:ReadonlySet<string>){
  const protectedIds=protectedExpenseIds(p,shared.data.bills);
  return p.entries.filter(e=>e.kind==='expense'&&!protectedIds.has(e.id)&&(!selection||selection.has(e.id))).map(e=>e.id);
 }
 const confirmDeleteExpenses=(ids?:string[])=>{
  if(!active)return;
  if(!shared.ready){tell('Aguarde a sincronização das despesas compartilhadas.');return;}
  const row=ids?.length===1?active.entries.find(entry=>entry.id===ids[0]&&entry.kind==='expense'):undefined;
  if(row&&protectedExpenseIds(active,shared.data.bills).has(row.id)){
   const profileId=active.id;
   setConfirm({
    title:'Excluir despesa compartilhada?',
    text:'O lançamento e as parcelas em aberto serão removidos. A pessoa, as demais despesas e o histórico de pagamentos compartilhados serão mantidos.',
    accept:()=>void (async()=>{
     try{
      await app.flushAssistant();
      await shared.submit({action:'deleteExpense',profileId,entryId:row.id});
      window.dispatchEvent(new Event('financas:refresh-workspace'));
      tell('Despesa compartilhada excluída.');
     }catch(error){tell(error instanceof Error?error.message:'Não foi possível excluir a despesa.');}
    })(),
   });
   return;
  }
  const selected=ids?new Set(ids):undefined;
  const removable=ordinaryExpenseIds(active,selected);
  if(!removable.length){tell('Use a lixeira da linha para excluir uma despesa compartilhada.');return;}
  const kept=active.entries.filter(e=>e.kind==='expense'&&(!selected||selected.has(e.id))).length-removable.length;
  const confirmedIds=new Set(removable);
  setConfirm({
   title:'Excluir '+removable.length+' despesa(s)?',
   text:'Esta ação é permanente. As despesas selecionadas e suas parcelas futuras serão excluídas em todos os meses.'
    +(kept?' '+kept+' despesa(s) compartilhada(s) serão mantidas. Para removê-las, use a lixeira de cada linha.':'')
    +(!ids?' Entradas, cartões, contas e metas serão mantidos.':''),
   accept:()=>updateProfile(p=>removeExpenseEntries(p,new Set(ordinaryExpenseIds(p,confirmedIds)))),
  });
 };
 const confirmDeletePerson=(id:string)=>{
  const person=active?.people.find(item=>item.id===id);
  if(!active||!person)return;
  if(!shared.ready){tell('Aguarde a sincronização das despesas compartilhadas.');return;}
  const linked=expensesLinkedToPerson(active,person);
  const connected=new Set(shared.data.bills.filter(bill=>bill.ownProfileId===active.id&&(bill.state==='accepted'||bill.state==='pending')).map(bill=>bill.ownEntryId));
  if(linked.some(entry=>connected.has(entry.id))){tell('Esta pessoa tem despesas ligadas a uma conexão. Exclua a conexão em Compartilhadas primeiro.');return;}
  setConfirm({
   title:'Excluir '+person.name+'?',
   text:linked.length?'A pessoa e '+linked.length+' despesa(s) vinculada(s), incluindo suas parcelas e reembolsos, serão excluídas em todos os meses. Esta ação é permanente.':'Esta pessoa será removida dos reembolsos do perfil.',
   accept:()=>updateProfile(p=>deletePerson(p,id)),
  });
 };
 const exportBackup=()=>download('Financas-backup-'+today()+'.json',JSON.stringify(app.state,null,2));
 const showInvoice=(id:string|null,selectedDay:number|null=null,mode:CalendarMode='Todas',direction:CalendarDirection='expense',openOnly=false)=>{setInvoice(id);setBillFilter(null);setAccountFilter(null);setDay(selectedDay);setDayMode(mode);setDayDirection(direction);setDayOpen(openOnly);setQuery('');setExpenseTab('Todas');setPage(direction==='income'?'income':'expenses');};
 const showBill=(id:string)=>{setInvoice(null);setDay(null);setBillFilter(id);setAccountFilter(null);setQuery('');setExpenseTab('Todas');setPage('expenses');};
 const showAccount=(id:string)=>{setInvoice(null);setDay(null);setBillFilter(null);setAccountFilter(id);setQuery('');setExpenseTab('Todas');setPage('expenses');};
 const currentCharges=active?charges(active):[];
 const statementAccount=accountFilter?active?.accounts.find(account=>account.id===accountFilter):undefined;
 const accountExpenseIds=accountFilter
  ?new Set(active&&statementAccount?accountMonthDebits(active,statementAccount).rows.map(row=>row.entry.id):[])
  :null;
 const invoiceOpen=currentCharges.filter(c=>c.entry.kind==='expense'&&c.entry.values.cardId===invoice&&!confirmedOccurrence(active!,c,'paidAt'));
 const markOccurrences=(ids:string[],field:'paidAt'|'receivedAt',checked:boolean)=>{
  if(!active)return;
  try{updateProfile(p=>changeOccurrence(p,ids,active.month,field,today(),checked));}
  catch(error){tell((error as Error).message);}
 };
 const incomeTotals=sumCurrency(currentCharges.filter(c=>c.entry.kind==='income'));
 const expenseTotals=sumCurrency(currentCharges.filter(c=>c.entry.kind==='expense'));
 const localRefunds=currentCharges.filter(c=>c.entry.kind==='expense'&&c.share>0)
  .map(c=>({...c,amount:Math.round(c.amount*c.share/10000)}));
 const reimbursements=active?reimbursementsToReceive(active,shared.data.bills,currentCharges):null;
 const expEUR=eurTotal(expenseTotals,rates),incEUR=eurTotal(incomeTotals,rates),refEUR=eurTotal(reimbursements?.total??sumCurrency([]),rates);
 const saveProfile=async(name:string,password:string,editing?:Profile)=>{const clean=name.trim();if(!clean||clean.length>80)throw new Error('Informe um nome de até 80 caracteres.');if(app.state.profiles.some(p=>p.id!==editing?.id&&normalize(p.name)===normalize(clean)))throw new Error('Já existe um perfil com este nome.');const p=editing?{...editing,name:clean}:newProfile(clean);if(password)p.password=await createPassword(password);app.change(s=>({...s,profiles:editing?s.profiles.map(x=>x.id===p.id?p:x):[...s.profiles,p],activeId:p.id}));setUnlocked(p.id);setDialog(null);};
 const outgoingSharedIds=useMemo(()=>active?sharedExpenseDisplayIds(active,shared.data.bills):new Set<string>(),[active,shared.data.bills]);
 const incomingRows=useMemo(()=>active&&!invoice&&day===null&&!billFilter&&!accountFilter
  ?receivedExpenseRows(shared.data.bills,expenseTab,query,active.entries,active.month):[],
  [active,shared.data.bills,expenseTab,query,invoice,day,billFilter,accountFilter]);
 const pending=active?pendingSummary(active):{total:0,ready:0,invalid:0};
 const expensePending=active?pendingSummary(active,'expense'):pending;
 const homeWidgets=active?dashboardWidgets(active):[];
 const unread=notices.filter(n=>!n.read&&!n.archived&&!n.resolved).length;
 const canUseAssistant=!!app.identity&&app.approval==='approved'&&!!active;
 const openAssistant=()=>{if(canUseAssistant){setAssistantDraft(false);setDialog({kind:'assistant'});}};
 const openAssistantRecord=(item:PlanItem)=>{
  setDialog(null);setAssistantDraft(false);
  if(item.entity==='expense')showBill(item.id);
  if(item.entity==='income'){setDay(null);setPage('income');}
  if(item.entity==='card'&&(item.operation==='confirm'||item.operation==='reopen')){showInvoice(item.id);return;}
  if(item.entity==='card'){setPage('cards');setDialog({kind:'card',id:item.id});}
  if(item.entity==='account'){setPage('accounts');setAccountView('accounts');setDialog({kind:'account',id:item.id});}
  if(item.entity==='person'){setPage('expenses');setExpenseTab('Compartilhadas');setDialog({kind:'person',id:item.id});}
  if(item.entity==='type'){setPage('expenses');setExpenseTab('Todas');setDialog({kind:'type',type:item.id});}
  if(item.entity==='goal'||item.entity==='saving'){setPage('savings');setSavingsView('goals');if(item.entity==='goal')setDialog({kind:'goal',id:item.id});}
  if(item.entity==='settings')setPage('home');
 };
 const assistantContent=()=>active&&app.identity&&canUseAssistant?<AssistantChat key={active.id} profile={active} owner={app.identity.userId} admin={app.identity.accessOwner===true} flush={app.flushAssistant}
  onDraftState={setAssistantDraft} onOpen={openAssistantRecord} onFile={openExcel}
  onTable={text=>{try{const rows=parseDelimited(text);setDialog({kind:'import',workbook:{sheets:[{name:'Tabela no chat',rows}],missingFormulas:0},name:'Extrato colado no Assistente VR'});}catch(e){tell((e as Error).message);}}}
  onManage={(draft,confirmation)=>app.manage(active.id,draft,confirmation)}/>:null;
 const renderDialog=()=>{if(!dialog)return null;const close=()=>setDialog(null);
  if(dialog.kind==='profile')return <ProfileForm profile={dialog.id?app.state.profiles.find(p=>p.id===dialog.id):undefined} onClose={close} onSave={saveProfile}/>;
  if(dialog.kind==='unlock'){const target=app.state.profiles.find(x=>x.id===dialog.targetId);return target?<Unlock profile={target} onClose={close} onUnlock={()=>{setUnlocked(target.id);close();}}/>:null;}
  if(dialog.kind==='approvals'&&app.identity?.accessOwner)return <Modal title="Painel de administração" onClose={close} wide><AccessApprovals owner={app.identity.userId}/></Modal>;
  if(dialog.kind==='guide')return <Guide onClose={close} install={installPrompt?async()=>{await (installPrompt as Event&{prompt:()=>Promise<void>}).prompt();setInstallPrompt(null);}:null}/>;
  if(!active)return null;
  if(dialog.kind==='share-expense'){
   const entry=active.entries.find(item=>item.id===dialog.id);
   const bill=shared.data.bills.find(item=>item.id===dialog.targetId&&(item.ownProfileId===null||item.ownProfileId===active.id));
   if(!entry&&!bill)return null;
   const agreements=entry?shared.data.bills.filter(item=>item.ownProfileId===active.id&&item.ownEntryId===entry.id&&item.state!=='declined'):[];
   return <Modal title={bill?'Compartilhamento':'Compartilhar despesa'} subtitle={entry?.values.description??bill?.title} onClose={close}>
    {(agreements.length>1||agreements.some(item=>item.state==='cancelled'))&&<label className="field"><span>Compartilhamento</span>
     <select value={bill?.id??''} onChange={event=>setDialog({...dialog,targetId:event.target.value||undefined,shareMonth:undefined})}>
      <option value="">Novo compartilhamento</option>
      {agreements.map(item=>{
       const first=item.lines[0]?.month;
       return <option key={item.id} value={item.id}>{item.person}{first?' · '+first.slice(5)+'/'+first.slice(0,4):''}{item.state==='cancelled'?' · Encerrado':''}</option>;
      })}
     </select>
    </label>}
    <SharedExpenseForm key={active.id+':'+(bill?.id??entry?.id)} profile={active} data={shared.data} entry={entry} bill={bill} lineMonth={dialog.shareMonth}
     submit={shared.submit} flush={app.flushAssistant} onClose={close} onSaved={message=>{close();tell(message);}}/>
   </Modal>;
  }
  if(dialog.kind==='mascot')return <Modal title="Aparência do assistente" onClose={close}><MascotSettings value={effectiveMascotPreferences(active.mascot)} onChange={mascot=>updateProfile(p=>({...p,mascot}))}/><div className="modal-actions"><button className="button primary" onClick={close}>Concluir</button></div></Modal>;
  if(dialog.kind==='assistant'&&canUseAssistant)return <Modal title="Assistente VR" subtitle={active.name} className="assistant-modal" dismissOutside onClose={()=>{
   if(assistantDraft&&!window.confirm('Fechar o Assistente VR e descartar o rascunho da conversa?'))return;
   setAssistantDraft(false);close();
  }} wide>{assistantContent()}</Modal>;
  if(dialog.kind==='income-history'){
   const entry=active.entries.find(item=>item.id===dialog.id&&item.kind==='income');
   return entry?<Modal title="Histórico do recebimento" subtitle={entry.values.description} onClose={close}>
    <dl><dt>Valor registrado</dt><dd>{money(parseMoney(entry.values.amount)??0,entry.values.currency as Currency,'income')}</dd>
     <dt>Primeiro recebimento</dt><dd>{displayDate(entry.values.date)}</dd>
     {entry.values.finalDate&&<><dt>Último recebimento</dt><dd>{displayDate(entry.values.finalDate)}</dd></>}</dl>
   </Modal>:null;
  }
  if(dialog.kind==='installment'){
   const entry=active.entries.find(item=>item.id===dialog.id);
   if(!entry||entry.kind!=='expense'||entry.values.mode!=='Parcelada')return null;
   return <InstallmentEditor key={entry.id} entry={entry} initialQuantity={dialog.seed?.quantity} profile={active} onClose={close}
    onSave={updated=>{updateProfile(p=>({...p,entries:p.entries.map(item=>item.id===updated.id?updated:item)}));close();}}/>;
  }
  if(dialog.kind==='entry'||dialog.kind==='bill'){
   const resumeDirectOnly=dialog.kind==='bill';
   return <EntryForm asOf={asOf} onType={values=>setDialog({kind:'type',type:values.type,resumeValues:values,resumeDirectOnly})}
    onAddAccount={values=>setDialog({kind:'account',resumeValues:values,resumeDirectOnly,seed:{currency:values.currency}})}
    initialValues={dialog.values} directOnly={resumeDirectOnly} profile={active} entryKind={dialog.entryKind??'expense'} onClose={close}
    onSave={(entry,shareNow)=>{
     updateProfile(p=>({...p,entries:[...p.entries,entry]}));
     close();
     if(shareNow)setDialog({kind:'share-expense',id:entry.id});
    }} canShare={shared.data.connections.some(connection=>connection.state==='accepted')}/>;
  }
  if(dialog.kind==='card')return <CardForm seed={dialog.seed} profile={active} card={active.cards.find(c=>c.id===dialog.id)} banks={banks} onClose={close} onSave={card=>{updateProfile(p=>({...p,cards:p.cards.some(c=>c.id===card.id)?p.cards.map(c=>c.id===card.id?card:c):[...p.cards,card]}));close();}}/>;
  if(dialog.kind==='accounts')return <Modal title="Contas bancárias" onClose={close} wide><BankAccountCards profile={active} sharedBills={shared.data.bills} banks={banks} logo={bank=><Logo bank={bank} banks={banks}/>} flag={currency=><Flag currency={currency}/>} onOpen={id=>{close();showAccount(id);}} onAdd={()=>setDialog({kind:'account'})} onEdit={id=>setDialog({kind:'account',id})} onDelete={id=>setConfirm({title:'Excluir conta?',text:'Os lançamentos serão mantidos para corrigir o vínculo.',accept:()=>updateProfile(p=>({...p,accounts:p.accounts.filter(a=>a.id!==id)}))})}/></Modal>;
  if(dialog.kind==='account'){
   const resume=(account?:BankAccount)=>{
    if(!dialog.resumeValues){close();return;}
    const values=account?{...dialog.resumeValues,accountId:account.id,cardId:'',currency:account.currency}:dialog.resumeValues;
    setDialog({kind:dialog.resumeDirectOnly?'bill':'entry',entryKind:'expense',values});
   };
   return <AccountForm seed={dialog.seed} profile={active} account={active.accounts.find(a=>a.id===dialog.id)} onClose={()=>resume()}
    onSave={account=>{updateProfile(p=>({...p,accounts:p.accounts.some(a=>a.id===account.id)?p.accounts.map(a=>a.id===account.id?account:a):[...p.accounts,account]}));resume(account);}}/>;
  }
  if(dialog.kind==='person')return <PersonForm seed={dialog.seed} profile={active} personId={dialog.id} onClose={close} onSave={(name,id,reimbursementAccounts)=>{updateProfile(p=>{const old=p.people.find(x=>x.id===id);return{...p,people:old?p.people.map(x=>x.id===id?{...x,name,reimbursementAccounts}:x):[...p.people,{id:uid(),name,active:true,reimbursementAccounts}],entries:old?p.entries.map(e=>normalize(e.values.category)===normalize(old.name)?{...e,values:{...e.values,category:name}}:e):p.entries};});close();}}/>;
  if(dialog.kind==='goal')return <GoalForm seed={dialog.seed} goal={active.goals.find(g=>g.id===dialog.id)} onClose={close} onSave={goal=>{const previous=active.goals.find(g=>g.id===goal.id);if(previous&&previous.currency!==goal.currency&&active.savings.some(s=>s.goalId===goal.id))throw new Error('Este objetivo já tem valores guardados. Preserve a moeda para manter o progresso correto.');updateProfile(p=>({...p,goals:p.goals.some(g=>g.id===goal.id)?p.goals.map(g=>g.id===goal.id?goal:g):[...p.goals,goal]}));close();}}/>;
  if(dialog.kind==='saving')return <SavingForm seed={dialog.seed} profile={active} initialGoal={dialog.id} onClose={close} onSave={saving=>{updateProfile(p=>({...p,savings:[...p.savings,saving]}));close();}}/>;
  if(dialog.kind==='type'){const resume=(type?:string)=>{if(dialog.resumeValues)setDialog({kind:dialog.resumeDirectOnly?'bill':'entry',entryKind:'expense',values:{...dialog.resumeValues,...(type!==undefined?{type}:{})}});else close();};return <TypeForm profile={active} initial={dialog.type??active.types[0]} onClose={()=>resume()} onSave={(old,name,color)=>{updateProfile(p=>old===null?createType(p,name,color):renameType(p,old,name,color));resume(name);}} onDelete={type=>{updateProfile(p=>deleteType(p,type));resume(dialog.resumeValues?.type===type?'':undefined);}}/>;}
  if(dialog.kind==='import'&&dialog.workbook)return <ImportDialog profile={active} workbook={dialog.workbook} name={dialog.name??'Excel'} onClose={close} onSave={(entries,info)=>{updateProfile(p=>({...p,entries:[...p.entries,...entries],imports:[...p.imports,info],types:[...new Set([...p.types,...entries.map(e=>e.values.type).filter(Boolean)])]}));setPage(entries.length&&entries.every(entry=>entry.kind==='income')?'income':'expenses');setExpenseTab('Todas');setInvoice(null);setDay(null);setBillFilter(null);setAccountFilter(null);setQuery('');close();tell(`${entries.length} linhas importadas. Revise os dados e use Salvar lançamentos.`);}}/>;
  if(dialog.kind==='paste')return <PasteForm onClose={close} onPaste={text=>{try{const rows=parseDelimited(text);setDialog({kind:'import',workbook:{sheets:[{name:'Colagem',rows}],missingFormulas:0},name:'Colagem do Excel'});}catch(e){tell((e as Error).message);}}}/>;
  if(dialog.kind==='widgets')return <Modal title="Seus widgets" onClose={close}><p>Escolha o que aparece no início. Os dados são mantidos quando um widget é ocultado.</p><div className="widget-options">{WIDGETS.map(w=><label key={w.id}><input type="checkbox" checked={homeWidgets.includes(w.id)} onChange={()=>updateProfile(p=>({...p,widgetCatalogVersion:WIDGET_CATALOG_VERSION,widgets:dashboardWidgets(p).includes(w.id)?dashboardWidgets(p).filter(x=>x!==w.id):[...dashboardWidgets(p),w.id]}))}/><w.icon size={17}/>{w.title}</label>)}</div><div className="modal-actions"><button className="button" onClick={()=>updateProfile(p=>({...p,widgets:[...DEFAULT_WIDGETS],widgetCatalogVersion:WIDGET_CATALOG_VERSION}))}>Restaurar padrão</button><button className="button primary" onClick={close}>Concluir</button></div></Modal>;
  return null;
 };
 if(app.ready&&app.identity&&app.approval!=='approved')return <ApprovalWaiting status={app.approval} signOut={app.identity.authProvider==='email'?'/auth/logout':'/signout-with-chatgpt?return_to=/'}/>;
 return <div className="app-shell">
  <header className="app-header"><div className="header-main"><a className="brand" href="#" onClick={e=>{e.preventDefault();setPage('home');}}><img src="/vr-mark.svg" alt=""/><span>Finanças</span><small>Web</small></a><div className="header-right"><div className="save-state" title={app.error||app.status}>{app.status.includes('nuvem')?<Cloud size={15}/>:<CloudOff size={15}/>}<span>{app.status}</span></div><label className="month-select"><CalendarDays size={16}/><select aria-label="Mês dos pagamentos" disabled={!active} value={active?.month.slice(5)??currentMonth().slice(5)} onChange={e=>updateProfile(p=>({...p,month:p.month.slice(0,5)+e.target.value}))}>{MONTHS.map((m,i)=><option key={m} value={String(i+1).padStart(2,'0')}>{m}</option>)}</select><select aria-label="Ano dos pagamentos" disabled={!active} value={active?.month.slice(0,4)??today().slice(0,4)} onChange={e=>updateProfile(p=>({...p,month:e.target.value+p.month.slice(4)}))}>{Array.from({length:26},(_,i)=>2020+i).map(y=><option key={y}>{y}</option>)}</select></label><div className="header-divider"/><div className="profile-control" ref={profileControl}><button className="profile-button" aria-expanded={profileMenu} onClick={()=>setProfileMenu(x=>!x)}><span className="avatar">{profile?.name.slice(0,1).toUpperCase()??<Users size={14}/>}</span><span>{profile?.name??'Perfis'}</span><ChevronDown size={14}/></button>{app.identity?.accessOwner&&<button className="owner-admin-button" aria-label="Painel de administração" title="Painel de administração" onClick={()=>{setProfileMenu(false);setDialog({kind:'approvals'});}}><ShieldCheck size={18}/><span>Admin</span></button>}{profileMenu&&<div className="dropdown profile-dropdown">{app.state.profiles.map(p=><button key={p.id} onClick={()=>selectProfile(p.id)}><Users size={15}/><span>{p.name}</span>{p.password&&<Lock size={13}/>} {p.id===profile?.id&&<Check size={14}/>}</button>)}<hr/>{app.identity?.accessOwner&&<button onClick={()=>{setDialog({kind:'approvals'});setProfileMenu(false);}}><Users size={15}/>Painel de administração</button>}<button disabled={!app.identity} onClick={()=>{setDialog({kind:'profile'});setProfileMenu(false);}}><Plus size={15}/>Novo perfil</button>{active&&<button onClick={()=>{setDialog({kind:'profile',id:active.id});setProfileMenu(false);}}><Pencil size={15}/>Editar perfil e senha</button>}{canUseAssistant&&<button onClick={()=>{setDialog({kind:'mascot'});setProfileMenu(false);}}><Settings2 size={15}/>Aparência do assistente</button>}<button onClick={exportBackup} disabled={!app.state.profiles.length}><Download size={15}/>Exportar backup</button><button onClick={()=>backupInput.current?.click()}><Upload size={15}/>Restaurar backup</button>{app.identity&&<a href={app.identity?.authProvider==='email'?'/auth/logout':'/signout-with-chatgpt?return_to=/'} target="_top" onClick={()=>{localStorage.removeItem('financas:last-user');}}><LogOut size={15}/>Sair da conta</a>}</div>}</div>{canUseAssistant&&<button className="assistant-button" aria-label="Assistente VR" title="Assistente VR" disabled={!active} onClick={openAssistant}><svg className="assistant-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 3H7a5 5 0 0 0-5 5v7a4 4 0 0 0 4 4h1v3l5-3h5a5 5 0 0 0 5-5v-2"/><path d="m19 1 1.3 3.7L24 6l-3.7 1.3L19 11l-1.3-3.7L14 6l3.7-1.3Z"/></svg><span>Assistente VR</span></button>}<button ref={notificationControl} className="icon notification-button" aria-expanded={notifications} aria-controls={notifications?'notifications-panel':undefined} aria-label={`Notificações: ${unread} não lidas`} onClick={()=>setNotifications(x=>!x)}><Bell size={19}/>{unread>0&&<span className="badge">{unread>99?'99+':unread}</span>}</button><button aria-label="Guia" className="guide-button" onClick={()=>setDialog({kind:'guide'})}><HelpCircle size={17}/><span>Guia</span></button></div></div><nav>{NAV.map(([id,label,Icon])=><button key={id} aria-label={label} title={label} aria-current={page===id?'page':undefined} className={`${page===id?'active':''} ${id==='expenses'?'nav-expense':id==='income'?'nav-income':''}`} disabled={!active} onClick={()=>{setPage(id);if(id==='savings')setSavingsView('goals');if(id==='accounts')setAccountView('accounts');setInvoice(null);setDay(null);setBillFilter(null);setAccountFilter(null);}}>{id==='savings'?<span className="emoji-icon">🎯</span>:<Icon size={17}/>}<span className="nav-label">{label}</span></button>)}</nav></header>
  {app.error&&<div className={'status-banner '+(app.conflict?'warning':'')}><TriangleAlert size={16}/><span>{app.error}</span>{app.conflict?<button onClick={()=>app.loadCloud().catch(e=>tell(e.message))}>Backup local e carregar nuvem</button>:<button onClick={()=>void app.flush()}>Tentar salvar</button>}</div>}
  <main className="display">
   {!app.ready?<div className="loading"><RefreshCw className="spin"/>Abrindo seu espaço financeiro…</div>:!app.identity?<div className="welcome"><div className="welcome-copy"><span className="eyebrow">SEU DINHEIRO, COM CLAREZA</span><h1>Uma visão tranquila.<br/>Da sua vida financeira.</h1><p>Cartões, contas, parcelas e metas. Tudo em um só lugar, com os detalhes que fazem diferença.</p><a className="button primary" href={app.signInPath} target="_top">{app.signInPath==='/auth'?'Entrar na minha conta':'Entrar com ChatGPT'}<ArrowRight size={16}/></a><small>Acesse sua conta para salvar seus perfis com segurança.</small></div><div className="welcome-art"><img src="/icons/icon-512.png" alt="VR Finanças"/><div className="welcome-tag"><CheckCircle size={17}/><span>Windows, Mac e no navegador.</span></div></div></div>:!profile?<div className="welcome"><div className="welcome-copy"><span className="eyebrow">BEM-VINDO AO VR FINANÇAS</span><h1>Seu próximo passo.<br/>Mais clareza.</h1><p>Crie seu perfil e comece com seus próprios dados. Seus cartões, despesas e metas ficam separados dos outros perfis.</p><button className="button primary" onClick={()=>setDialog({kind:'profile'})}><Plus size={16}/>Criar meu perfil</button><button className="text-button" onClick={()=>backupInput.current?.click()}>Já tenho um backup</button></div><div className="welcome-art"><img src="/icons/icon-512.png" alt="VR Finanças"/><div className="welcome-tag"><Cloud size={17}/><span>Na nuvem. Com uma cópia offline.</span></div></div></div>:!active?<div className="locked"><Empty icon={Lock} title={profile.name} text="Este perfil está protegido. Digite a senha para continuar." action="Desbloquear perfil" onAction={()=>setDialog({kind:'unlock',targetId:profile.id})}/></div>:<>
    {pending.total>0&&<div className="pending-banner" role="status"><NotebookPen size={19}/><div><strong>{pending.total} lançamento(s) aguardando revisão</strong><span>As linhas importadas ou novas ainda não entram nos cards e calendário. {pending.ready} prontas para salvar{pending.invalid?` · ${pending.invalid} com dados para corrigir`:''}.</span></div><div className="toolbar-actions"><button className="button" onClick={()=>{showInvoice(null);setExpenseTab('Para revisar');}}>Revisar despesas</button><button className="button primary" disabled={!pending.ready} onClick={()=>savePending()}><Check size={15}/>Salvar lançamentos{pending.ready>0?' ('+pending.ready+')':''}</button></div></div>}
    {page==='home'&&<><SharedSummary bills={shared.data.bills} invites={shared.data.connections.filter(connection=>connection.incoming&&connection.state==='pending').length} profile={active} onOpen={openShared} onChangeVisibility={hidden=>updateProfile(p=>({...p,sharedSummaryHidden:hidden}))}/><div className="page-toolbar"><span className="muted">Suas contas em uma visão</span><div className="toolbar-actions"><button className="button quiet" onClick={()=>setDialog({kind:'widgets'})}><Settings2 size={15}/>Widgets</button><button className={'button quiet '+(organize?'selected':'')} onClick={()=>setOrganize(x=>!x)}><GripVertical size={15}/>{organize?'Concluir':'Organizar'}</button></div></div><WidgetGrid order={homeWidgets} definitions={WIDGETS} organizing={organize} onOrder={widgets=>updateProfile(p=>({...p,widgets,widgetCatalogVersion:WIDGET_CATALOG_VERSION}))} currency={id=>['balance','income','brazil','types','annualExpenses'].includes(id)?<Flag currency="EUR"/>:null} render={id=><WidgetContent id={id} asOf={asOf} sharedBills={shared.data.bills} onOpenShared={openShared} profile={active} rates={rates} ratesBusy={ratesBusy} rateError={rateError} banks={banks} income={incEUR} expense={expEUR} refund={refEUR} reimbursements={reimbursements!} charges={currentCharges} onPage={page=>{setPage(page);if(page==='savings')setSavingsView('goals');if(page==='accounts')setAccountView('accounts');}} onOpenBill={(month,cardId,entryId)=>{if(month!==active.month)updateProfile(p=>({...p,month}));if(cardId)showInvoice(cardId);else if(entryId)showBill(entryId);}} onInvoice={showInvoice} calendarOpen={calendarOpen} onCalendarOpen={setCalendarOpen} onRefresh={refreshRates} onChartChange={prefs=>updateProfile(p=>({...p,chartPreferences:{typeChart:'bars',annualMode:'Todas',...p.chartPreferences,...prefs}}))}/>}/>
{!homeWidgets.length&&<Empty icon={Settings2} title="Seu início, do seu jeito" text="Escolha os widgets que ajudam a acompanhar seu dinheiro." action="Escolher widgets" onAction={()=>setDialog({kind:'widgets'})}/>}</>}
    {page==='cards'&&<><div className="page-heading"><h1>Cartões</h1><p>Veja as faturas e os limites dos seus cartões.</p></div><div className="bank-grid">{active.cards.map(card=>{const s=cardSummary(active,card),openRows=s.rows.filter(row=>!confirmedOccurrence(active,row,'paidAt')),brand=findBank(banks,card.name);return <article className="bank-card payment-card" key={card.id}><div className="bank-card-header"><h2 style={{color:brand?'#'+brand.color:undefined}}>{card.name}<Flag currency={card.currency}/></h2><Logo bank={card.name} banks={banks}/></div><p className="card-number">•••• {card.lastFour}<span>{card.kind} · Dia {card.day}</span></p><small>{card.kind==='Crédito'?'Fatura em aberto · ':'Débitos em aberto · '}{MONTHS[Number(active.month.slice(5))-1].toLowerCase()}</small><Money large amount={openRows.reduce((sum,row)=>sum+row.amount,0)} currency={card.currency} role="expense"/><PaymentShares shares={paymentShares(active,shared.data.bills,openRows)}/>{card.kind==='Crédito'?<><Progress value={card.limit?s.used/card.limit:0}/><div className="card-limits"><span title="Estimativa baseada nos lançamentos registrados. O valor informado pelo banco pode ser diferente.">Limite estimado <strong>{money(s.available??0,card.currency)}</strong></span><span>Limite {money(card.limit,card.currency)}</span></div></>:<p className="muted small">Débito na conta vinculada</p>}<div className="card-actions"><button className="text-button" onClick={()=>showInvoice(card.id)}>Ver extrato<ArrowRight size={13}/></button><span/><button className="icon delete" aria-label={'Excluir '+card.name} onClick={()=>setConfirm({title:'Excluir cartão?',text:'As despesas vinculadas serão mantidas e aparecerão em vermelho até você escolher outro cartão.',accept:()=>updateProfile(p=>({...p,cards:p.cards.filter(c=>c.id!==card.id)}))})}><Trash2 size={15}/></button><button className="icon" aria-label={'Editar '+card.name} onClick={()=>setDialog({kind:'card',id:card.id})}><Pencil size={15}/></button></div></article>;})}<button className="add-bank-card" onClick={()=>setDialog({kind:'card'})}><Plus size={25}/><span>Adicionar cartão</span></button></div></>}
    {page==='accounts'&&<><div className="page-heading"><h1>Contas</h1><p>Banco, final do IBAN e pagamentos do mês.</p></div><div className="section-tabs"><button className={accountView==='accounts'?'selected':''} onClick={()=>setAccountView('accounts')}>Contas bancárias</button><button className={accountView==='bills'?'selected':''} onClick={()=>setAccountView('bills')}>Cobranças diretas</button></div>{accountView==='accounts'?<BankAccountCards profile={active} sharedBills={shared.data.bills} banks={banks} logo={bank=><Logo bank={bank} banks={banks}/>} flag={currency=><Flag currency={currency}/>} onOpen={showAccount} onAdd={()=>setDialog({kind:'account'})} onEdit={id=>setDialog({kind:'account',id})} onDelete={id=>setConfirm({title:'Excluir conta?',text:'Os lançamentos serão mantidos. Escolha outra conta nas linhas que ficarem em vermelho.',accept:()=>updateProfile(p=>({...p,accounts:p.accounts.filter(a=>a.id!==id)}))})}/>:<div className="bank-grid"><DirectBillCards showAccounts={false} profile={active} sharedBills={shared.data.bills} banks={banks} logo={bank=><Logo bank={bank} banks={banks}/>} flag={currency=><Flag currency={currency}/>} onOpen={showBill} onOpenAccount={showAccount} onNew={()=>setDialog({kind:'bill',entryKind:'expense'})} onManage={()=>setAccountView('accounts')}/></div>}</>}
    {page==='expenses'&&<><div className="page-heading heading-actions"><div><h1>Despesas</h1><p>Acompanhe seus gastos, parcelas e despesas compartilhadas.</p></div><button type="button" className="button danger" disabled={!deletableExpenses.length} title={!shared.ready?'Sincronizando despesas compartilhadas':!deletableExpenses.length&&active.entries.some(e=>e.kind==='expense')?'Use a lixeira da linha para excluir uma despesa compartilhada.':undefined} onClick={()=>confirmDeleteExpenses()}><Trash2 size={15}/>Excluir todas as despesas</button></div><div className="page-toolbar"><div className="toolbar-actions"><button className="button" onClick={()=>excelInput.current?.click()}><Upload size={15}/>Importar Excel</button><DismissibleDetails><summary className="button quiet"><MoreHorizontal size={17}/>Mais</summary><div className="dropdown"><button onClick={pasteTable}><Copy size={15}/>Colar tabela do Excel</button><button onClick={()=>updateProfile(p=>({...p,entries:[...p.entries,{id:uid(),kind:'expense',posted:false,values:emptyValues()}]}))}><Plus size={15}/>Nova linha</button><button onClick={()=>download('Despesas-'+today()+'.xlsx',exportExcel(active) as BlobPart,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}><Download size={15}/>Exportar Excel</button><button onClick={exportBackup}><Archive size={15}/>Exportar backup completo</button></div></DismissibleDetails></div><div className="toolbar-actions">{expensePending.total>0&&<span className="muted small">{expensePending.ready} prontas · {expensePending.invalid} para revisar</span>}{expensePending.ready>0&&<button className="button primary" onClick={()=>savePending('expense')}><Check size={15}/>Salvar lançamentos</button>}</div></div><div className="page-toolbar expense-filters"><label className="search"><Search size={15}/><input placeholder="Buscar descrição, cartão ou conta" value={query} onChange={e=>setQuery(e.target.value)}/></label><div className="section-tabs inline">{['Todas','Avulsas','Fixas','Parceladas','Compartilhadas','Para revisar'].map(t=><button key={t} className={expenseTab===t?'selected':''} onClick={()=>setExpenseTab(t)}>{t}</button>)}</div><span className="spacer"/><button className="button primary" onClick={()=>{
 if(expenseTab==='Compartilhadas'){
  sharedInviteInput.current?.scrollIntoView({block:'center'});
  sharedInviteInput.current?.focus({preventScroll:true});
 }else setDialog({kind:'entry',entryKind:'expense'});
}}><Plus size={15}/>{expenseTab==='Compartilhadas'?'Convidar pessoa':'Nova despesa'}</button></div>{(invoice||day!==null||billFilter||accountFilter)&&<div className="filter-banner"><Filter size={14}/><span>{accountFilter?'Conta: '+(statementAccount?.name??'')+(statementAccount?.lastFour?' • '+statementAccount.lastFour:''):billFilter?'Lançamento: '+(active.entries.find(e=>e.id===billFilter)?.values.description??''):invoice?active.cards.find(c=>c.id===invoice)?.name:(dayDirection==='income'?'Calendário de entradas':'Calendário de pagamentos')} · {active.month}{day!==null?' · Dia '+day+(dayMode==='Todas'?'':' · '+dayMode):''}</span><button onClick={()=>{setInvoice(null);setDay(null);setBillFilter(null);setAccountFilter(null);}}>Limpar filtro</button>{invoice&&invoiceOpen.length>0&&<button className="button" onClick={()=>setConfirm({title:'Confirmar pagamento da fatura?',text:'As '+invoiceOpen.length+' cobranças em aberto da fatura de '+active.month+' serão marcadas como pagas. Confirme se você pagou o valor integral.',accept:()=>markOccurrences(invoiceOpen.map(c=>c.entry.id),'paidAt',true),label:'Marcar como paga'})}>Marcar fatura como paga</button>}</div>}{expenseTab==='Compartilhadas'&&<SharedExpenses key={active.id} inviteInput={sharedInviteInput} data={shared.data} error={shared.error} submit={shared.submit} flush={app.flushAssistant}/>}{expenseTab==='Compartilhadas'&&active.people.length>0&&<h2 className="reimbursement-heading">Reembolsos do perfil</h2>}{expenseTab==='Compartilhadas'&&<div className="people-list">{active.people.map(person=><div key={person.id} className={'person-card '+(!person.active?'inactive':'')}><span className="person-icon"><Users size={18}/></span><div><strong>{person.name}</strong><small>{person.active?'Pessoa compartilhada':'Desativada · histórico mantido'}</small></div><span className="spacer"/><MultiMoney totals={sumCurrency(localRefunds.filter(x=>normalize(x.person)===normalize(person.name)))} role="income"/><button className="icon" aria-label={'Editar '+person.name} onClick={()=>setDialog({kind:'person',id:person.id})}><Pencil size={14}/></button><button className="icon delete" aria-label={(person.active?'Desativar ':'Reativar ')+person.name} onClick={()=>updateProfile(p=>({...p,people:p.people.map(x=>x.id===person.id?{...x,active:!x.active}:x)}))}><EyeOff size={14}/></button><button type="button" className="icon delete" title="Excluir pessoa" aria-label={'Excluir '+person.name} onClick={()=>confirmDeletePerson(person.id)}><Trash2 size={14}/></button></div>)}</div>}<p className="table-note">{accountFilter||invoice
  ?'A lista mostra os lançamentos do mês selecionado, incluindo os pagos.'
  :<>A lista inclui todos os períodos. Cards e widgets mostram {MONTHS[Number(active.month.slice(5))-1].toLowerCase()} de {active.month.slice(0,4)}.</>} Valor/Parcela mostra o valor da parcela no mês selecionado. Total mostra a soma das parcelas.</p><ExpenseTable profile={active} banks={banks} sharedBills={shared.data.bills} outgoingSharedIds={outgoingSharedIds} receivedRows={incomingRows} onShareExpense={shared.ready?(id,billId,month)=>setDialog({kind:'share-expense',id,targetId:billId,shareMonth:month}):undefined} onMark={markOccurrences} onViewChange={view=>updateProfile(p=>({...p,expenseView:view}))} entries={active.entries.filter(e=>e.kind==='expense'&&(!accountExpenseIds||accountExpenseIds.has(e.id))&&(!billFilter||e.id===billFilter)&&(!query||[e.values.description,active.cards.find(c=>c.id===e.values.cardId)?.name??'',active.accounts.find(a=>a.id===e.values.accountId)?.name??''].join(' ').toLowerCase().includes(query.toLowerCase()))&&(expenseTab==='Todas'||expenseTab==='Avulsas'&&e.values.mode==='Avulsa'||expenseTab==='Fixas'&&e.values.mode==='Fixa'||expenseTab==='Para revisar'&&!e.ignored&&(!e.posted||validateEntry(active,e).length>0)||expenseTab==='Parceladas'&&e.values.mode==='Parcelada'||expenseTab==='Compartilhadas'&&outgoingSharedIds.has(e.id))&&(!invoice||e.values.cardId===invoice&&currentCharges.some(c=>c.entry.id===e.id))&&(day===null||currentCharges.some(c=>c.entry.id===e.id&&c.day===day&&calendarMatches(c,dayMode,dayDirection)&&(!dayOpen||!confirmedOccurrence(active,c,'paidAt')))))} onUpdate={entries=>updateProfile(p=>({...p,entries:p.entries.map(e=>entries.find(x=>x.id===e.id)??e)}))} onDelete={confirmDeleteExpenses} onEditInstallment={(id,quantity)=>setDialog({kind:'installment',id,seed:quantity===undefined?undefined:{quantity}})} onType={type=>setDialog({kind:'type',type})} tell={tell}/></>}
    {page==='income'&&<IncomePage key={active.id} profile={active} selectedDay={dayDirection==='income'?day:null} onClearDay={()=>setDay(null)} onPostPending={()=>savePending('income')} onManage={()=>setDialog({kind:'accounts'})} onView={id=>setDialog({kind:'income-history',id})} onSave={entry=>{updateProfile(p=>({...p,entries:p.entries.some(e=>e.id===entry.id)?p.entries.map(e=>e.id===entry.id?entry:e):[...p.entries,entry]}));tell('Recebimento salvo. O resultado da conta de destino foi atualizado.');}} onDelete={id=>setConfirm({title:'Excluir recebimento?',text:'Este recebimento e suas repetições futuras serão removidos. Os totais da conta serão recalculados.',accept:()=>updateProfile(p=>({...p,entries:p.entries.filter(e=>e.id!==id)}))})}/>}
    {page==='savings'&&<><div className="section-tabs"><button className={savingsView==='goals'?'selected':''} onClick={()=>setSavingsView('goals')}>Objetivos e poupança</button><button className={savingsView==='suggestions'?'selected':''} onClick={()=>setSavingsView('suggestions')}><span className="emoji-icon">💡</span>Sugestões Mágicas</button><button className={savingsView==='crypto'?'selected':''} onClick={()=>setSavingsView('crypto')}>Cryptoativos</button></div>
    {savingsView==='crypto'?<CryptoPortfolio key={active.id} purchases={active.cryptoPurchases??[]} onSave={purchase=>updateProfile(p=>{
     const purchases=p.cryptoPurchases??[];
     if(purchases.some(item=>item.id===purchase.id))return {...p,cryptoPurchases:purchases.map(item=>item.id===purchase.id?purchase:item)};
     return purchases.length<CRYPTO_PURCHASE_LIMIT?{...p,cryptoPurchases:[...purchases,purchase]}:p;
    })} onDelete={purchase=>setConfirm({title:'Excluir compra?',text:'Esta compra de '+purchase.symbol+' será removida da carteira.',accept:()=>updateProfile(p=>({...p,cryptoPurchases:(p.cryptoPurchases??[]).filter(item=>item.id!==purchase.id)}))})}/>:savingsView==='suggestions'?<BillSuggestions profile={active} asOf={asOf} onReview={()=>{showInvoice(null);setExpenseTab('Para revisar');}} onExpense={showBill} onHome={()=>setPage('home')}/>:<><div className="page-heading heading-actions"><div><h1>Poupança Objetiva</h1><p>Transforme o que você guarda em próximos passos.</p></div><div className="toolbar-actions"><button className="button" onClick={()=>setDialog({kind:'saving'})}><Plus size={15}/>Guardar dinheiro</button><button className="button primary" onClick={()=>setDialog({kind:'goal'})}><Target size={15}/>Novo objetivo</button></div></div><div className="savings-summary"><span className="emoji-large">🐷</span><div><small>Guardado até hoje</small><MultiMoney totals={sumCurrency(active.savings.filter(s=>isoDate(s.date)<=today()).map(s=>({amount:s.amount,currency:s.currency})))}/></div><span className="spacer"/><div><small>Reserva sem objetivo</small><MultiMoney totals={sumCurrency(active.savings.filter(s=>!s.goalId&&isoDate(s.date)<=today()).map(s=>({amount:s.amount,currency:s.currency})))}/></div></div>{!active.goals.length?<Empty icon={Target} title="O que você quer conquistar?" text="Defina um valor e uma data. Você verá quanto precisa guardar por mês para chegar lá." action="Criar objetivo" onAction={()=>setDialog({kind:'goal'})}/>:<div className="goals-grid">{active.goals.map(goal=>{const s=goalProgress(active,goal,currentMonth(),today());return <article className="goal-card" key={goal.id}><div className="bank-card-header"><span className="emoji-icon">🎯</span><h2>{goal.name}</h2><Flag currency={goal.currency}/></div><small>Meta para {displayDate(goal.deadline)}</small><Money large amount={s.saved} currency={goal.currency}/><p className="muted">de {money(goal.target,goal.currency)}</p><Progress value={s.progress}/><div className="goal-foot"><span>{Math.round(s.progress*100)}% alcançado</span><strong>{s.left?money(s.monthly,goal.currency)+'/mês':'Objetivo alcançado'}</strong></div>{s.overdue&&<small className="negative">Prazo encerrado. Revise a data do objetivo.</small>}<div className="card-actions"><button className="text-button" onClick={()=>setDialog({kind:'saving',id:goal.id})}>Guardar para este objetivo<ArrowRight size={13}/></button><span/><button className="icon" aria-label={'Editar '+goal.name} onClick={()=>setDialog({kind:'goal',id:goal.id})}><Pencil size={14}/></button><button className="icon delete" aria-label={'Excluir '+goal.name} onClick={()=>setConfirm({title:'Excluir objetivo?',text:'O dinheiro guardado será mantido na reserva sem objetivo.',accept:()=>updateProfile(p=>({...p,goals:p.goals.filter(g=>g.id!==goal.id),savings:p.savings.map(s=>s.goalId===goal.id?{...s,goalId:''}:s)}))})}><Trash2 size={14}/></button></div></article>;})}</div>}{active.savings.length>0&&<section className="surface"><h2>Movimentos da poupança</h2><div className="saving-history">{[...active.savings].reverse().map(s=><div key={s.id}><span>{displayDate(s.date)}</span><select aria-label="Atribuir poupança a um objetivo" value={s.goalId} onChange={e=>updateProfile(p=>({...p,savings:p.savings.map(x=>x.id===s.id?{...x,goalId:e.target.value}:x)}))}><option value="">Reserva sem objetivo</option>{active.goals.filter(g=>g.currency===s.currency).map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select><Money amount={s.amount} currency={s.currency}/><button className="icon delete" aria-label="Excluir movimento de poupança" onClick={()=>setConfirm({title:'Excluir movimento?',text:'Este registro de poupança será removido e o progresso dos objetivos será recalculado.',accept:()=>updateProfile(p=>({...p,savings:p.savings.filter(x=>x.id!==s.id)}))})}><Trash2 size={14}/></button></div>)}</div></section>}</>}</>}

   </>}
  </main>
  <footer><span>{app.identity?'Seus dados são separados por conta e por perfil.':'Acesse em Windows, Mac ou no navegador.'}</span><span>Versão {VERSION}</span></footer>
  <input ref={excelInput} type="file" accept=".xlsx,.xlsm" hidden onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void openExcel(file);}}/>
  <input ref={backupInput} type="file" accept=".json" hidden onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;try{if(file.size>8*1024*1024)throw new Error('Backup muito grande.');const backup=validateWorkspace(JSON.parse(await file.text()));setConfirm({title:'Restaurar backup?',text:'O backup atual será baixado antes da substituição. O arquivo selecionado substituirá os perfis desta conta.',accept:()=>{exportBackup();app.change(backup);setUnlocked(null);}});}catch(error){tell((error as Error).message);}}}/>
  {active&&canUseAssistant&&<MascotCompanion key={active.id} profile={active} rates={rates} context={page} shared={page==='expenses'&&expenseTab==='Compartilhadas'} reaction={companionReaction} paused={!!dialog||!!confirm||notifications||profileMenu||organize} onChat={openAssistant} onDetails={()=>{setPage('home');setOrganize(false);}} onReimbursements={()=>{setPage('expenses');setExpenseTab('Compartilhadas');setInvoice(null);setDay(null);setBillFilter(null);setAccountFilter(null);setQuery('');}} onSettings={()=>setDialog({kind:'mascot'})}/>}
  {renderDialog()}{confirm&&<Confirm {...confirm} onClose={()=>setConfirm(null)}/>} {message&&<div className="toast" role="status"><CheckCircle size={17}/><span>{message}</span><button className="icon" aria-label="Fechar aviso" onClick={()=>setMessage('')}><X size={14}/></button></div>}
  {notifications&&<div ref={notificationPanel} id="notifications-panel" className="notification-panel" role="region" aria-label="Notificações"><div className="notification-heading"><h2>Notificações{unread>0&&<span className="count">{unread}</span>}</h2><div><button className="icon" aria-label="Marcar todas como lidas" onClick={()=>setNotices(ns=>ns.map(n=>({...n,read:true})))}><CheckCheck size={16}/></button><button className="icon" aria-label="Fechar notificações" onClick={()=>setNotifications(false)}><X size={16}/></button></div></div><div className="section-tabs"><button className={!history?'selected':''} onClick={()=>setHistory(false)}>Atuais</button><button className={history?'selected':''} onClick={()=>setHistory(true)}>Histórico</button></div><div className="notification-list">{notices.filter(n=>history||(!n.archived&&!n.resolved)).length?notices.filter(n=>history||(!n.archived&&!n.resolved)).map(n=><article key={n.id} onMouseEnter={()=>setNotices(ns=>ns.map(x=>x.id===n.id?{...x,read:true}:x))} onPointerDown={()=>setNotices(ns=>ns.map(x=>x.id===n.id?{...x,read:true}:x))}><div><strong>{!n.read&&<i/>}{n.title}</strong><small>{n.resolved?'Resolvida':n.archived?'Arquivada':n.read?'Lida':'Nova'}</small></div><p>{n.text}</p></article>):<div className="notification-empty"><Bell size={25}/><strong>Sem avisos pendentes</strong><span>Os avisos deste perfil aparecem aqui.</span></div>}</div><div className="notification-bottom"><small>{unread} não lidas</small><button className="button quiet" onClick={()=>setNotices(ns=>ns.map(n=>({...n,read:true,archived:true})))}>Limpar avisos</button></div></div>}
 </div>;
}

const WIDGETS=[{id:'overdue',title:'Pendentes de pagamento',icon:TriangleAlert,size:'2'},{id:'balance',title:'Resultado previsto do mês',icon:Wallet,size:'1'},{id:'income',title:'Entradas',icon:ArrowUpRight,size:'1'},{id:'payments',title:'A pagar no mês',icon:ArrowDownLeft,size:'1'},{id:'refunds',title:'Compartilhadas',icon:Users,size:'2'},{id:'sharedPayments',title:'A enviar por pessoa',icon:Send,size:'2'},{id:'cards',title:'Cartões a pagar',icon:CreditCard,size:'2'},{id:'accounts',title:'Contas',icon:Landmark,size:'big'},{id:'savings',title:'Poupança Objetiva',icon:Target,size:'big'},{id:'installments',title:'Parcelamentos',icon:CalendarDays,size:'big'},{id:'brazil',title:'Enviar para o Brasil',icon:Send,size:'2'},{id:'types',title:'Gastos por tipo',icon:ChartPie,size:'big'},{id:'exchange',title:'Câmbio',icon:RefreshCw,size:'1'},{id:'annualExpenses',title:'Despesas em 12 meses',icon:ChartColumn,size:'big'},{id:'calendar',title:'Calendário de pagamentos',icon:CalendarDays,size:'tall'}];
function Statement({items,onClick}:{items:{id:string;name:string;detail?:string;amount:number;currency:Currency;role?:'expense'|'income'|'neutral';shares?:ReturnType<typeof paymentShares>}[];onClick?:(id:string)=>void}){return <div className="statement">{items.length?items.map(x=><button key={x.id} onClick={()=>onClick?.(x.id)} disabled={!onClick}><span className="statement-name"><strong>{x.name}</strong>{x.detail&&<small>{x.detail}</small>}</span><Flag currency={x.currency}/><span className="statement-amount"><Money amount={x.amount} currency={x.currency} role={x.role??'expense'}/>{x.shares&&<PaymentShares shares={x.shares}/>}</span></button>):<p className="muted small">Os detalhes aparecerão conforme você adicionar os dados.</p>}</div>;}
interface WidgetProps{id:string;sharedBills:SharedBill[];onOpenShared:()=>void;asOf:string;profile:Profile;rates:Rates|null;ratesBusy:boolean;rateError:string;banks:BankBrand[];income:ReturnType<typeof eurTotal>;expense:ReturnType<typeof eurTotal>;refund:ReturnType<typeof eurTotal>;reimbursements:ReturnType<typeof reimbursementsToReceive>;charges:ReturnType<typeof charges>;onPage:(p:Page)=>void;onInvoice:(id:string|null,day?:number,mode?:CalendarMode,direction?:CalendarDirection,openOnly?:boolean)=>void;onOpenBill:(month:string,cardId?:string,entryId?:string)=>void;calendarOpen:boolean;onCalendarOpen:(value:boolean)=>void;onRefresh:()=>void;onChartChange:(prefs:Partial<ChartPreferences>)=>void}
function WidgetContent({id,sharedBills,onOpenShared,asOf,profile:p,rates,ratesBusy,rateError,income,expense,refund,reimbursements,charges:items,onPage,onInvoice,onOpenBill,calendarOpen,onCalendarOpen,onRefresh,onChartChange}:WidgetProps){
 const valid=p.entries.filter(e=>e.posted&&!e.ignored&&financiallyValid(e));
 const openExpenses=items.filter(c=>c.entry.kind==='expense'&&!confirmedOccurrence(p,c,'paidAt'));
 const missing=[...new Set([...income.missing,...expense.missing,...refund.missing])];
 if(id==='overdue')return <OverduePayments profile={p} asOf={asOf} sharedBills={sharedBills} onOpenBill={onOpenBill} onOpenShared={onOpenShared}/>;
 if(id==='balance')return <div className="widget-simple"><Money large amount={income.amount+refund.amount-expense.amount}/><small>Entradas {money(income.amount,'EUR','income')} · Compartilhadas {money(refund.amount,'EUR','income')}</small><small>Despesas previstas {money(expense.amount,'EUR','expense')}</small>{missing.length>0&&<small className="warning-text">{missing.join(', ')} sem cotação; total parcial.</small>}</div>;
 if(id==='income')return <div className="widget-simple"><Money large amount={income.amount} role="income"/><small>Recebimentos previstos para o mês{income.missing.length?' · total parcial':''}</small></div>;
 if(id==='payments')return <div className="widget-simple"><MultiMoney totals={sumCurrency(openExpenses)} role="expense"/><PaymentShares shares={paymentShares(p,sharedBills,openExpenses)}/><small>{openExpenses.length} cobranças em aberto · {items.filter(c=>c.entry.kind==='expense'&&confirmedOccurrence(p,c,'paidAt')).length} confirmadas como pagas</small></div>;

 if(id==='sharedPayments'){
  const {totals,items}=sharedPaymentsToSend(sharedBills,p.month,p.id);
  if(!items.length)return <p className="muted small">Nenhum reembolso a enviar no mês selecionado.</p>;
  return <div className="widget-split">
   <div className="widget-total"><small>Em aberto neste mês</small><MultiMoney totals={totals} role="expense"/></div>
   <Statement items={items.map(item=>({...item,detail:item.count+(item.count===1?' pagamento':' pagamentos')}))} onClick={onOpenShared}/>
  </div>;
 }
 if(id==='refunds'){
  const {pending,received,items:people,statement}=reimbursements;
  return <div className="widget-split shared-receivables-widget">
   <div className="widget-total">
    <small>Total a receber</small><MultiMoney totals={pending} role="income"/>
    <small>Confirmado no mês</small><MultiMoney totals={received} role="income"/>
   </div>
   {statement.length?<div className="shared-receivables-details">
    <div className="shared-receivables-people" aria-label="Valores a receber por pessoa">
     {people.map(person=><span key={person.id}>{person.name} <Money amount={person.amount} currency={person.currency} role="income"/></span>)}
    </div>
    <Statement items={statement.map(line=>({
     id:line.id,name:line.title,detail:[line.person||'Pessoa a definir',displayDate(line.date).slice(0,5),line.confirmed?'Confirmado':null].filter(Boolean).join(' · '),
     currency:line.currency,amount:line.amount,role:'income',
    }))} onClick={onOpenShared}/>
   </div>:<p className="muted small">Nenhum valor a receber no mês selecionado.</p>}
  </div>;
 }
 if(id==='accounts')return <div className="accounts-home-widget"><small>Pagamentos por conta no mês</small><div className="accounts-home-list">{p.accounts.length?p.accounts.map(account=>{const flow=accountMonthFlow(p,account,sharedBills);return <article key={account.id}><div><strong>{account.name}{account.lastFour?' • '+account.lastFour:''}</strong><Flag currency={account.currency}/><Money amount={flow.openDebits} currency={account.currency} role="expense"/></div><PaymentShares shares={flow.refundShares}/><small>Débitos {money(flow.amount,account.currency,'expense')} · Entradas {money(flow.income,account.currency,'income')}</small><small>Reembolsos a receber {money(flow.pendingRefunds,account.currency,'income')}</small>{flow.foreign.length>0&&<small className="negative">Revise os vínculos em outra moeda.</small>}</article>;}):<div className="widget-empty"><Landmark size={24}/><span>Cadastre uma conta bancária para acompanhar os pagamentos vinculados.</span></div>}</div><button className="text-button" onClick={()=>onPage('accounts')}>Ver contas<ArrowRight size={13}/></button></div>;
 if(id==='cards'){const totals=sumCurrency(p.cards.filter(c=>c.kind==='Crédito').map(c=>({amount:cardSummary(p,c).rows.filter(row=>!confirmedOccurrence(p,row,'paidAt')).reduce((sum,row)=>sum+row.amount,0),currency:c.currency})));return <div className="widget-split"><div className="widget-total"><MultiMoney totals={totals} role="expense"/><small>Em aberto no mês selecionado</small></div><Statement items={p.cards.filter(c=>c.kind==='Crédito').map(c=>({id:c.id,name:c.name,detail:'•••• '+c.lastFour,amount:cardSummary(p,c).rows.filter(row=>!confirmedOccurrence(p,row,'paidAt')).reduce((sum,row)=>sum+row.amount,0),currency:c.currency,shares:paymentShares(p,sharedBills,cardSummary(p,c).rows.filter(row=>!confirmedOccurrence(p,row,'paidAt')))}))} onClick={onInvoice}/></div>;}
 if(id==='installments'){
  const plans=valid.filter(e=>e.kind==='expense'&&e.values.mode==='Parcelada').flatMap(entry=>{
   const overview=installmentOverview(p,entry,asOf);
   return overview?[{entry,overview,currency:entry.values.currency as Currency}]:[];
  });
  const upcoming=sumCurrency(plans.map(({overview,currency})=>({amount:overview.remainingAmount??0,currency})));
  const installmentsThisMonth=items.filter(x=>x.entry.kind==='expense'&&x.entry.values.mode==='Parcelada');
  return <div className="installments-widget">
   <div className="installment-summary-pair">
    <div><small>Total a vencer</small><MultiMoney totals={upcoming} role="expense"/></div>
    <div><small>Parcelas do mês selecionado</small><MultiMoney totals={sumCurrency(installmentsThisMonth)} role="expense"/><PaymentShares shares={paymentShares(p,sharedBills,installmentsThisMonth)}/></div>
   </div>
   <div className="installment-progress-list">{plans.length?plans.map(({entry,overview,currency})=><article key={entry.id}>
    <div className="installment-progress-title"><strong>{entry.values.description}</strong><Flag currency={currency}/><Money amount={overview.remainingAmount??0} currency={currency} role="expense"/></div>
    <div className="installment-progress-label"><span>{overview.remaining} de {overview.count} a vencer</span>{overview.next&&<span>Próxima em {displayDate(overview.next.date)}</span>}</div>
    <Progress value={Math.max(0,1-overview.remaining/overview.count)}/>
    {entry.legacy&&<small>Saldo registrado: {money(entry.legacy.debt,currency)}</small>}
   </article>):<div className="widget-empty"><CalendarDays size={24}/><span>Seus parcelamentos aparecerão aqui conforme forem cadastrados.</span></div>}</div>
   <small className="installment-progress-note">Vencimentos a partir de {displayDate(asOf)}.</small>
  </div>;
 }
 if(id==='brazil'){const bills=openExpenses.filter(x=>x.currency==='BRL'),brl=bills.reduce((s,x)=>s+x.amount,0),eur=convert(brl,'BRL','EUR',rates);return <div className="widget-split"><div className="widget-total">{eur!==null?<><Money large amount={eur} role="expense"/><small>Estimativa para cobrir {money(brl,'BRL')}<br/>BCE {rates?.date?displayDate(rates.date):""} · sem taxas</small></>:<><Money large amount={brl} currency="BRL" role="expense"/><small>Aguardando cotação em euros</small></>}</div><Statement items={bills.map(c=>({id:c.entry.id,name:c.entry.values.description,detail:'Dia '+c.day,amount:c.amount,currency:c.currency,shares:paymentShares(p,sharedBills,[c])}))}/></div>;}
 if(id==='calendar')return <><PaymentCalendar profile={p} sharedBills={sharedBills} charges={calendarOpen?items.filter(c=>c.entry.kind==='income'||!confirmedOccurrence(p,c,'paidAt')):items} month={p.month} rates={rates} openOnly={calendarOpen} onOpenOnly={onCalendarOpen} onDay={(day,mode,direction)=>onInvoice(null,day,mode,direction,calendarOpen&&direction==='expense')}/><UpcomingPayments profile={p} asOf={asOf} sharedBills={sharedBills} onOpenBill={onOpenBill}/></>;
 if(id==='savings')return <div className="savings-widget"><div className="savings-widget-total"><span className="emoji-large">🐷</span><div><small>Guardado até hoje</small><MultiMoney totals={sumCurrency(p.savings.filter(s=>isoDate(s.date)<=today()).map(s=>({amount:s.amount,currency:s.currency})))}/></div></div><div className="goal-mini-list">{p.goals.length?p.goals.map(g=>{const s=goalProgress(p,g,currentMonth(),today());return <div key={g.id}><div><strong>{g.name}</strong><small>{Math.round(s.progress*100)}%</small></div><Progress value={s.progress}/><small>{money(s.saved,g.currency)} de {money(g.target,g.currency)}</small></div>;}):<p className="muted small">Defina um objetivo para acompanhar sua próxima conquista.</p>}</div><button className="text-button" onClick={()=>onPage('savings')}>Ver objetivos<ArrowRight size={14}/></button></div>;
 if(id==='types')return <SpendingTypeChart profile={p} rates={rates} onChange={onChartChange}/>;
 if(id==='annualExpenses')return <AnnualExpenseChart profile={p} rates={rates} onChange={onChartChange}/>;
 if(id==='exchange')return <ExchangeWidget rates={rates} busy={ratesBusy} error={rateError} refresh={onRefresh}/>;
 return null;
}
function UpcomingPayments({profile,asOf,sharedBills,onOpenBill}:Pick<WidgetProps,'profile'|'asOf'|'sharedBills'|'onOpenBill'>){
 const groups=upcomingBills(profile,asOf);
 return <section className="calendar-upcoming bill-agenda" aria-label="Próximos vencimentos">
  <h3>Próximos vencimentos</h3>
  {groups.length?<ul tabIndex={0} aria-label="Lista de vencimentos">{groups.map(group=><li key={group.key}>
   <button type="button" className="bill-agenda-row" onClick={()=>onOpenBill(group.date.slice(0,7),group.cardId,group.entryId)}>
    <time dateTime={group.date}>{displayDate(group.date).slice(0,5)}</time>
    <span>{group.name}{(group.cardId||group.date<asOf)&&<small>{group.cardId&&'Fatura · '}{group.date<asOf?'Vencimento passado':'Em aberto'}</small>}</span>
    <div><MultiMoney totals={group.openTotals} role="expense"/><PaymentShares shares={paymentShares(profile,sharedBills,group.rows.filter(row=>!confirmedOccurrence(profile,row,'paidAt',group.date.slice(0,7))),group.date.slice(0,7))}/></div><ArrowRight size={14}/>
   </button>
  </li>)}</ul>:<p className="muted small">Nenhum vencimento previsto neste período.</p>}
 </section>;
}

function OverduePayments({profile,asOf,sharedBills,onOpenBill,onOpenShared}:Pick<WidgetProps,'profile'|'asOf'|'sharedBills'|'onOpenBill'|'onOpenShared'>){
 const groups=useMemo(()=>overdueBills(profile,asOf),[profile,asOf]);
 const transfers=overdueSharedPayments(sharedBills,asOf,profile.id);
 const rows=[
  ...groups.map(group=>({id:group.key,date:group.date,name:group.name,detail:group.cardId?'Fatura':undefined,totals:group.openTotals,
   shares:paymentShares(profile,sharedBills,group.rows.filter(row=>!confirmedOccurrence(profile,row,'paidAt',group.date.slice(0,7))),group.date.slice(0,7)),
   open:()=>onOpenBill(group.date.slice(0,7),group.cardId,group.entryId)})),
  ...transfers.map(line=>({id:line.billId+':'+(line.sourceMonth??line.month),date:line.transferDate,name:line.title,detail:'Para '+line.person,
   totals:sumCurrency([{amount:line.share,currency:line.currency}]),shares:[],open:onOpenShared})),
 ].sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name));
 const totals=sumCurrency(rows.flatMap(row=>CURRENCIES.map(currency=>({currency,amount:row.totals[currency]}))));
 if(!rows.length)return <p className="muted small">Nenhum pagamento vencido neste mês.</p>;
 return <div className="bill-agenda overdue-payments">
  <div className="overdue-total"><span>{rows.length===1?'1 vencimento em aberto':rows.length+' vencimentos em aberto'}</span><MultiMoney totals={totals} role="expense"/></div>
  <ul>{rows.map(row=><li key={row.id}>
   <button type="button" className="bill-agenda-row" onClick={row.open}>
    <time className="negative" dateTime={row.date}>{displayDate(row.date).slice(0,5)}</time>
    <span>{row.name}{row.detail&&<small>{row.detail}</small>}</span>
    <div><MultiMoney totals={row.totals} role="expense"/><PaymentShares shares={row.shares}/></div><ArrowRight size={14}/>
   </button>
  </li>)}</ul>
 </div>;
}
function BillSuggestions({profile,asOf,onReview,onExpense,onHome}:{profile:Profile;asOf:string;onReview:()=>void;onExpense:(id:string)=>void;onHome:()=>void}){
 const issues=profile.entries.filter(entry=>!entry.ignored&&validateEntry(profile,entry).length>0).length;
 const past=overdueBills(profile,asOf);
 const reimbursement=charges(profile).find(c=>c.entry.kind==='expense'&&c.share>0&&!confirmedOccurrence(profile,c,'receivedAt'));
 return <section className="surface bill-suggestions"><div className="page-heading"><h1>Sugestões Mágicas</h1><p>Pontos para conferir nos seus pagamentos e reembolsos.</p></div>
  {issues>0&&<article><div><h2>{issues} lançamento(s) para revisar</h2><p>Confira valor, data, cartão ou conta de cobrança.</p></div><button className="button" onClick={onReview}>Revisar despesas</button></article>}
  {past.length>0&&<article><div><h2>{past.length} vencimento(s) passado(s) sem confirmação</h2><p>Se você já pagou, registre o pagamento para atualizar o total em aberto.</p></div><button className="button" onClick={onHome}>Ver vencimentos</button></article>}
  {reimbursement&&<article><div><h2>Reembolso a conferir</h2><p>{reimbursement.entry.values.description} · {money(Math.round(reimbursement.amount*reimbursement.share/10000),reimbursement.currency)}</p></div><button className="button" onClick={()=>onExpense(reimbursement.entry.id)}>Ver lançamento</button></article>}
  {!issues&&!past.length&&!reimbursement&&<p className="muted">Nenhum item para revisar no período.</p>}
 </section>;
}
function ExchangeWidget({rates,busy,error,refresh}:{rates:Rates|null;busy:boolean;error:string;refresh:()=>void}){const [amount,setAmount]=useState('100,00'),[from,setFrom]=useState<Currency>('EUR'),[to,setTo]=useState<Currency>('BRL');const input=parseMoney(amount),output=input===null?null:convert(input,from,to,rates);return <div className="exchange"><div><Flag currency={from}/><input aria-label="Valor para converter" value={amount} onChange={e=>setAmount(e.target.value)}/><select aria-label="Moeda de origem" value={from} onChange={e=>setFrom(e.target.value as Currency)}>{CURRENCIES.map(c=><option key={c}>{c}</option>)}</select></div><div><Flag currency={to}/><strong>{output===null?'—':money(output,to)}</strong><select aria-label="Moeda de destino" value={to} onChange={e=>setTo(e.target.value as Currency)}>{CURRENCIES.map(c=><option key={c}>{c}</option>)}</select></div><small title={error||'Cotação de referência sem taxas de transferência'}>BCE {rates?'· '+displayDate(rates.date):'· aguardando cotação'}<button className="icon" aria-label="Atualizar cotação" onClick={refresh} disabled={busy}><RefreshCw size={12} className={busy?'spin':''}/></button></small></div>;}

const EXPENSE_TABLE_FIELDS=COLS.filter(column=>column!=='category'&&column!=='share'&&column!=='finalDate');
type ExpenseTableField=(typeof EXPENSE_TABLE_FIELDS)[number];

export function ExpenseTable({profile:p,entries,banks=[],sharedBills=[],outgoingSharedIds,receivedRows=[],onShareExpense,onMark,onEditInstallment,onUpdate,onDelete,onType,tell,onViewChange}:{profile:Profile;banks?:BankBrand[];sharedBills?:SharedBill[];outgoingSharedIds:ReadonlySet<string>;receivedRows?:ReceivedExpenseRow[];onShareExpense?:(entryId?:string,billId?:string,month?:string)=>void;onEditInstallment?:(id:string,quantity?:string)=>void;onMark?:(ids:string[],field:'paidAt'|'receivedAt',checked:boolean)=>void;onViewChange?:(view:ExpenseView)=>void;entries:Entry[];onUpdate:(entries:Entry[])=>void;onDelete:(ids:string[])=>void;onType:(type:string)=>void;tell:(text:string)=>void}){
 const [sort,setSort]=useState<'original'|'asc'|'desc'>(p.expenseView?.sort??'original'),[typeFilter,setTypeFilter]=useState(p.expenseView?.typeFilter??'*'),[selecting,setSelecting]=useState(false),[selection,setSelection]=useState<Set<string>>(new Set()),[anchor,setAnchor]=useState<{id:string;key:ExpenseTableField}|null>(null);
 const shownEntries=useMemo(()=>[...entries,...receivedRows.map(row=>row.entry)],[entries,receivedRows]);
 const receivedById=new Map(receivedRows.map(row=>[row.entry.id,row]));
 const choices=typeChoices(p,shownEntries),changeView=(view:ExpenseView)=>{setSort(view.sort);setTypeFilter(view.typeFilter);onViewChange?.(view);};
 const rows=useMemo(()=>expenseRows(shownEntries,{sort,typeFilter}),[shownEntries,sort,typeFilter]);
 const editableRows=rows.filter(entry=>!receivedById.has(entry.id));
 useEffect(()=>{setSort(p.expenseView?.sort??'original');setTypeFilter(p.expenseView?.typeFilter??'*');},[p.id,p.expenseView?.sort,p.expenseView?.typeFilter]);
 useEffect(()=>{setSelection(s=>new Set([...s].filter(cell=>rows.some(e=>cell.startsWith(e.id+'|')))));},[rows.map(e=>e.id).join(',')]);
 const cellKey=(id:string,key:Column)=>id+'|'+key;
 const editableFields=(entry:Entry)=>EXPENSE_TABLE_FIELDS.filter(key=>key!=='amount'||entry.values.mode!=='Parcelada');
 const pick=(e:React.MouseEvent,id:string,key:ExpenseTableField)=>{if(!selecting)return;e.preventDefault();let next=new Set<string>();if(e.shiftKey&&anchor){const r1=editableRows.findIndex(x=>x.id===anchor.id),r2=editableRows.findIndex(x=>x.id===id),c1=EXPENSE_TABLE_FIELDS.indexOf(anchor.key),c2=EXPENSE_TABLE_FIELDS.indexOf(key);if(r1>=0&&r2>=0)for(let r=Math.min(r1,r2);r<=Math.max(r1,r2);r++)for(let c=Math.min(c1,c2);c<=Math.max(c1,c2);c++)if(editableFields(editableRows[r]).includes(EXPENSE_TABLE_FIELDS[c]))next.add(cellKey(editableRows[r].id,EXPENSE_TABLE_FIELDS[c]));if(e.metaKey||e.ctrlKey)next=new Set([...selection,...next]);}else if(e.metaKey||e.ctrlKey){next=new Set(selection);const k=cellKey(id,key);if(next.has(k))next.delete(k);else next.add(k);}else next.add(cellKey(id,key));setSelection(next);if(!e.shiftKey||!anchor)setAnchor({id,key});};
 const selectAll=()=>setSelection(new Set(editableRows.flatMap(e=>editableFields(e).map(k=>cellKey(e.id,k)))));
 const applyCopied=async()=>{try{let value=await navigator.clipboard.readText();value=value.replace(/\r?\n$/,'');if(/[\t\r\n]/.test(value))throw new Error('Copie um único valor para preencher as células selecionadas.');const changed=editableRows.filter(e=>editableFields(e).some(k=>selection.has(cellKey(e.id,k)))).map(e=>{let changed=e;for(const key of editableFields(e))if(selection.has(cellKey(e.id,key)))changed=editValue(p,changed,key,value);return changed;});onUpdate(changed);tell(`Valor aplicado a ${selection.size} células. Revise as linhas em vermelho.`);}catch(error){tell((error as Error).message);}};
 const displayValue=(e:Entry,key:Column)=>key==='cardId'?(p.cards.find(c=>c.id===e.values[key])?p.cards.find(c=>c.id===e.values[key])!.name+' '+p.cards.find(c=>c.id===e.values[key])!.lastFour:e.values[key].replace('unlinked:','')):key==='accountId'?p.accounts.find(a=>a.id===e.values[key])?.name??e.values[key]:key==='amount'?money(parseMoney(e.values.amount)??0,e.values.currency as Currency,e.kind==='income'?'income':'expense'):e.values[key];
 const edit=(entry:Entry,key:Column,value:string)=>{
  try{
   if(key==='date'&&value&&!dateParts(value))throw Error('Informe uma data válida em dd/mm/aaaa.');
   onUpdate([editValue(p,entry,key,value)]);
  }catch(error){tell((error as Error).message);}
 };
 const allColumns: (ExpenseTableField|'total'|'status'|'quantity')[]=[...EXPENSE_TABLE_FIELDS.slice(0,4),'total',...(onMark?['status' as const]:[]),...EXPENSE_TABLE_FIELDS.slice(4,6),'quantity',...EXPENSE_TABLE_FIELDS.slice(6)];
 const dueRows=new Map(charges(p).filter(c=>c.entry.kind==='expense').map(c=>[c.entry.id,c]));
 const sharedRowColors=new Map<string,string>();
 const currentShareColors=new Set<string>();
 const sharedPaidPeople=new Map<string,Set<string>>();
 for(const bill of sharedBills){
  if(bill.ownProfileId!==p.id||!bill.ownEntryId||bill.state!=='accepted'&&bill.state!=='pending')continue;
  const lines=bill.lines.filter(line=>line.month===p.month);
  if(bill.color&&bill.lines.length&&!currentShareColors.has(bill.ownEntryId)){
   if(lines.length||!sharedRowColors.has(bill.ownEntryId))sharedRowColors.set(bill.ownEntryId,bill.color);
   if(lines.length)currentShareColors.add(bill.ownEntryId);
  }
  if(!bill.owes&&bill.state==='accepted'&&lines.some(line=>line.paidAt)){
   const people=sharedPaidPeople.get(bill.ownEntryId)??new Set<string>();
   people.add(bill.person);
   sharedPaidPeople.set(bill.ownEntryId,people);
  }
 }
 const expenseRowBackground=(entry:Entry,sourceColor?:string)=>{
  if(entry.kind==='expense'){
   const sharedColor=sharedRowColors.get(entry.id);
   if(sharedColor)return expenseColorTint(sharedColor)??rowBackground(p,entry.values.type);
   if(sourceColor)return expenseColorTint('#'+sourceColor)??rowBackground(p,entry.values.type);
  }
  return rowBackground(p,entry.values.type);
 };
 const selectedIds=[...new Set([...selection].map(s=>s.split('|')[0]))];
 return <div className="expense-table-wrap"><div className="expense-type-toolbar"><label>Organizar por Tipo<select aria-label="Organizar por Tipo" value={sort} onChange={e=>changeView({sort:e.target.value as ExpenseView['sort'],typeFilter})}><option value="original">Ordem original</option><option value="asc">Tipo: A → Z</option><option value="desc">Tipo: Z → A</option></select></label><label>Filtrar Tipo<select aria-label="Filtrar Tipo" value={typeFilter} onChange={e=>changeView({sort,typeFilter:e.target.value})}><option value="*">Todos os tipos</option><option value="">Sem tipo</option>{choices.map(t=><option key={t}>{t}</option>)}</select></label>{typeFilter!=='*'&&<button className="text-button" onClick={()=>changeView({sort,typeFilter:'*'})}>Limpar filtro</button>}<span className="spacer"/><button className="button" onClick={()=>onType('')}><Plus size={14}/>Novo tipo</button><button className="button" onClick={()=>onType(typeFilter&&typeFilter!=='*'?typeFilter:choices[0]??'')}><Settings2 size={14}/>Personalizar</button></div><div className="selection-toolbar"><label><input type="checkbox" checked={selecting} onChange={e=>{setSelecting(e.target.checked);setSelection(new Set());setAnchor(null);}}/>Selecionar células</label>{selecting&&<><button className="text-button" onClick={selectAll}>Selecionar tudo</button><button className="text-button" disabled={!selection.size} onClick={applyCopied}><Copy size={13}/>Aplicar valor copiado</button><button className="text-button negative" disabled={!selection.size} onClick={()=>onDelete(selectedIds)}><Trash2 size={13}/>Excluir linhas selecionadas</button><span className="muted small">{selection.size} células</span></>}<span className="spacer"/><span className="muted small">{rows.length} lançamentos</span></div>{selecting&&<p className="table-note">Clique para selecionar. Ctrl/⌘ adiciona células; Shift seleciona um intervalo. Clique no número da linha ou no título da coluna para selecionar tudo nela.</p>}<div className="table-scroll" onKeyDown={e=>{if(!selecting||!(e.ctrlKey||e.metaKey))return;if(e.key.toLowerCase()==='a'){e.preventDefault();selectAll();}if(e.key.toLowerCase()==='v'){e.preventDefault();void applyCopied();}}} tabIndex={selecting?0:undefined}><table className={onMark?'entry-table with-payment-status':'entry-table'}><thead><tr><th className="row-number" onClick={()=>selecting&&selectAll()}>#</th>{allColumns.map(key=><th key={key} data-column={key} className={key==='description'?'description-column':key==='total'?'monthly-column':key==='quantity'?'quantity-column':key==='status'?'occurrence-column':''} onClick={()=>{if(selecting&&key!=='total'&&key!=='status'&&key!=='quantity')setSelection(new Set(editableRows.filter(e=>editableFields(e).includes(key)).map(e=>cellKey(e.id,key))));}}>{key==='quantity'?'Parcelas':key==='status'?<span title="Pagamento no mês selecionado">Pago</span>:key==='total'?<span title="Soma das parcelas. Somente leitura.">Total <Lock size={10}/></span>:key==='amount'?'Valor/Parcela':key==='type'&&!selecting?<button data-type-header aria-label="Ordenar por Tipo" title="Clique para alternar a ordem por Tipo" onClick={()=>changeView({sort:sort==='original'?'asc':sort==='asc'?'desc':'original',typeFilter})}>Tipo<ArrowUpDown size={12}/>{typeFilter!=='*'&&<Filter size={11}/>}</button>:HEADERS[COLS.indexOf(key)]}</th>)}</tr></thead><tbody>{rows.map((entry,index)=>{
  const received=receivedById.get(entry.id);
  if(received)return <ReceivedExpenseTableRow key={entry.id} row={received} index={index} month={p.month} columns={allColumns}
   onOpen={onShareExpense?()=>onShareExpense(undefined,received.bill.id,received.line.sourceMonth??received.line.month):undefined}/>;
  const linkedShares=sharedBills.filter(bill=>bill.ownProfileId===p.id&&bill.ownEntryId===entry.id&&bill.state!=='declined');
  const currentShare=linkedShares.find(bill=>bill.state==='accepted'&&bill.lines.some(line=>line.month===p.month||line.transferDate.slice(0,7)===p.month))
   ??linkedShares.find(bill=>bill.state==='accepted'||bill.state==='pending')??linkedShares[0];
  const isShared=outgoingSharedIds.has(entry.id);
  const description=isShared&&entry.values.description?entry.values.description+' 👫':entry.values.description;
  const errors=validateEntry(p,entry),invalid=errors.length>0,amounts=expenseTableAmounts(entry,p.month);const sourceColor=entry.kind==='expense'?paymentSourceColor(banks,p.cards,p.accounts,entry.values):undefined;const sourceColumn=p.cards.some(card=>card.id===entry.values.cardId)?'cardId':'accountId';return <tr key={entry.id} className={invalid?'invalid':''} style={{background:expenseRowBackground(entry,sourceColor),'--expense-payment-accent':sourceColor?'#'+sourceColor:undefined} as React.CSSProperties} title={errors.join('\n')||(!entry.posted?'Pendente: use Salvar lançamentos.':entry.ignored?'Ignorado na origem.':'Lançamento salvo.')}><td className="row-number" onClick={()=>{if(!selecting)return;const keys=editableFields(entry).map(k=>cellKey(entry.id,k));setSelection(s=>{const next=new Set(s);if(keys.every(k=>next.has(k)))keys.forEach(k=>next.delete(k));else keys.forEach(k=>next.add(k));return next;});}}><span>{index+1}</span>{invalid?<TriangleAlert size={11}/>:entry.posted?<Check size={11}/>:<span className="pending-dot"/>}</td>{allColumns.map(key=>key==='status'?<td key={key} className="occurrence-column">
 {onMark&&dueRows.has(entry.id)?<div className="occurrence-controls">
  <input type="checkbox" className="paid-checkbox" aria-label={'Pago · '+entry.values.description+' · '+p.month}
   checked={confirmedOccurrence(p,dueRows.get(entry.id)!,'paidAt')} disabled={selecting}
   onChange={event=>onMark([entry.id],'paidAt',event.target.checked)}/>
  {Math.round(dueRows.get(entry.id)!.amount*dueRows.get(entry.id)!.share/10000)>0&&<label title="Marque ao receber o valor integral do reembolso"><input type="checkbox" checked={confirmedOccurrence(p,dueRows.get(entry.id)!,'receivedAt')} onChange={event=>onMark([entry.id],'receivedAt',event.target.checked)}/>Reembolso recebido</label>}
 </div>:!sharedPaidPeople.has(entry.id)?'—':null}
 {sharedPaidPeople.has(entry.id)&&<small className="positive" title={'Parte paga por '+[...sharedPaidPeople.get(entry.id)!].join(', ')}>Parte paga</small>}
 </td>:key==='quantity'?<td key={key} className="quantity-column">
 {entry.kind==='expense'&&entry.values.mode==='Parcelada'?(selecting||entry.legacy?installmentDetails(entry).count||'—':
 <EditCell numeric label={'Número de parcelas · '+entry.values.description} value={String(installmentDetails(entry).count||'')} onCommit={quantity=>{
  const details=installmentDetails(entry);
  try{
   if((!details.monthly||!dateParts(entry.values.date))&&onEditInstallment){onEditInstallment(entry.id,quantity);return;}
   onUpdate([editInstallment(p,entry,entry.values.date,quantity,inputMoney(details.monthly))]);
  }catch(error){tell((error as Error).message);}
 }}/>):'—'}
 </td>:key==='total'?<td key={key} className="monthly-column">
 <span className="negative">{amounts.total===null?'—':money(amounts.total,entry.values.currency as Currency,'expense')}</span>
 </td>:key==='amount'&&entry.values.mode==='Parcelada'?<td key={key}><div className="installment-cell">
 <span className="negative">{amounts.value===null?'—':money(amounts.value,entry.values.currency as Currency,'expense')}</span>
 {!selecting&&onEditInstallment&&!entry.legacy&&<button type="button" className="icon installment-edit" aria-label={'Editar parcelas · '+entry.values.description} title="Editar parcelas" onClick={()=>onEditInstallment(entry.id)}><Pencil size={14}/></button>}
 </div></td>:<td key={key} className={`${key==='description'?'description-cell':''} ${selection.has(cellKey(entry.id,key))?'cell-selected':''} ${sourceColor&&key===sourceColumn?'expense-payment-source':''}`} onClick={e=>pick(e,entry.id,key)}>{selecting?<span className="selection-value">{(key==='description'?description:displayValue(entry,key))||'\u00a0'}</span>:<>{key==='description'?<><EditCell value={entry.values[key]} formatted={description} onCommit={value=>edit(entry,key,value)}/>{onShareExpense&&!entry.ignored&&entry.posted&&<button type="button" className={'row-share'+(currentShare?' linked':'')} aria-label={(currentShare?'Abrir compartilhamento de ':'Compartilhar ')+(entry.values.description||'despesa')} title={currentShare?'Abrir compartilhamento':'Compartilhar despesa'} onClick={()=>onShareExpense(entry.id,currentShare?.id)}><Link2 size={15}/></button>}<button className="row-delete" aria-label={'Excluir '+(entry.values.description||'linha')} onClick={()=>onDelete([entry.id])}><Trash2 size={13}/></button></>:key==='type'?<div className="type-cell"><span className="type-dot" style={{background:typeColor(p,entry.values.type)?'#'+typeColor(p,entry.values.type):'#B9B9BE'}}/><EntrySelect profile={p} column="type" value={entry.values.type} onChange={value=>edit(entry,key,value)} onPersonalize={()=>onType(entry.values.type||p.types[0])}/></div>:['mode','currency','cardId','accountId'].includes(key)?<EntrySelect profile={p} column={key as 'mode'|'currency'|'cardId'|'accountId'} value={entry.values[key]} onChange={value=>edit(entry,key,value)}/>:<EditCell value={entry.values[key]} date={key==='date'} formatted={key==='amount'&&parseMoney(entry.values.amount)!==null?money(parseMoney(entry.values.amount)!,entry.values.currency as Currency,entry.kind==='income'?'income':'expense'):key==='date'?displayDate(entry.values[key]):undefined} className={key==='amount'?(invalid?'negative':entry.kind==='income'?'positive':'negative')+' money-input':''} onCommit={value=>edit(entry,key,value)}/>}</>}</td>)}</tr>;})}{!rows.length&&<tr><td colSpan={allColumns.length+1}><div className="table-empty"><NotebookPen size={25}/><strong>{shownEntries.length?'Nenhum lançamento para este filtro':'Sua lista começa aqui'}</strong><span>{entries.length?'Escolha Todos os tipos para ver as outras linhas.':'Adicione uma despesa ou importe seu Excel.'}</span>{typeFilter!=='*'&&<button className="text-button" onClick={()=>changeView({sort,typeFilter:'*'})}>Mostrar todos os tipos</button>}</div></td></tr>}</tbody></table></div></div>;
}
function ReceivedExpenseTableRow({row,index,month,columns,onOpen}:{
 row:ReceivedExpenseRow;index:number;month:string;columns:(Column|'total'|'status'|'quantity')[];onOpen?:()=>void;
}){
 const {bill,line,entry}=row;
 const {values}=entry;
 const tint=expenseColorTint(bill.color);
 return <tr className="received-expense-row" style={tint?{background:tint}:undefined}>
  <td className="row-number"><span>{index+1}</span></td>
  {columns.map(column=>{
   if(column==='description')return <td key={column} className="received-expense-description" style={tint?{borderInlineStartColor:bill.color}:undefined}>
    <strong>{values.description} <span role="img" aria-label="Despesa compartilhada">👫</span></strong>
    <small>Compartilhada por {bill.person}</small>
    {onOpen&&<button type="button" className="row-share linked" title="Ver compartilhamento" aria-label={'Ver compartilhamento de '+values.description} onClick={onOpen}><Link2 size={15}/></button>}
   </td>;
   if(column==='amount')return <td key={column}>{values.mode!=='Parcelada'||values.date.slice(0,7)===month?<Money amount={receivedExpenseAmount(bill,line)} currency={line.currency??bill.currency} role="expense"/>:'—'}</td>;
   if(column==='date')return <td key={column} title={bill.owes?'Data de envio':'Data da despesa'}>{displayDate(values.date)}</td>;
   if(column==='status')return <td key={column}>{line.paidAt?<span className="positive">Reembolso pago</span>:onOpen?<button type="button" className="text-button" onClick={onOpen}>{bill.owes?'A enviar':'A receber'}</button>:'Em aberto'}</td>;
   if(column==='quantity')return <td key={column}>—</td>;
   if(column==='total'){
    const currency=line.currency??bill.currency;
    const total=bill.lines.filter(item=>(item.currency??bill.currency)===currency).reduce((sum,item)=>sum+receivedExpenseAmount(bill,item),0);
    return <td key={column} className="monthly-column" title="Soma das parcelas compartilhadas">{values.mode==='Parcelada'?<Money amount={total} currency={currency} role="expense"/>:'—'}</td>;
   }
   return <td key={column}>{values[column]||'—'}</td>;
  })}
 </tr>;
}
function EditCell({value,formatted,onCommit,date=false,numeric=false,label='Editar célula',className=''}:{
 value:string;formatted?:string;onCommit:(value:string)=>void;date?:boolean;numeric?:boolean;label?:string;className?:string;
}){
 const [text,setText]=useState(value),[focused,setFocused]=useState(false);
 const base=useRef(value),cancel=useRef(false);
 useEffect(()=>{if(!focused){setText(value);base.current=value;}},[value,focused]);
 const props={
  className,value:focused?text:formatted??value,'aria-label':label,
  onFocus:()=>{cancel.current=false;base.current=value;setText(date?displayDate(value):value);setFocused(true);},
  onBlur:()=>{setFocused(false);if(!cancel.current&&text!==(date?displayDate(base.current):base.current))onCommit(text);},
  onKeyDown:(event:React.KeyboardEvent<HTMLInputElement>)=>{
   if(event.key==='Enter'){event.preventDefault();event.currentTarget.blur();}
   if(event.key==='Escape'){cancel.current=true;setText(base.current);event.currentTarget.blur();}
  }
 };
 return date?<DateInput {...props} onValueChange={setText}/>:<input {...props} inputMode={numeric?'numeric':undefined} onChange={event=>setText(event.target.value)}/>;
}

function InstallmentEditor({entry,initialQuantity,profile,onClose,onSave}:{
 entry:Entry;initialQuantity?:string;profile:Profile;onClose:()=>void;onSave:(entry:Entry)=>void;
}){
 const initial=installmentDetails(entry);
 const [date,setDate]=useState(entry.values.date),[quantity,setQuantity]=useState(initialQuantity??String(initial.count||'')),
  [monthly,setMonthly]=useState(initial.monthly>0?inputMoney(initial.monthly):''),[error,setError]=useState('');
 const candidate=():{entry:Entry}|{error:string}=>{
  try{return {entry:editInstallment(profile,entry,date,quantity,monthly)};}
  catch(error){return {error:(error as Error).message};}
 };
 const preview=candidate();
 return <Modal title="Editar parcelas" subtitle={entry.values.description} onClose={onClose}>
  <form onSubmit={event=>{
   event.preventDefault();
   const result=candidate();
   if('entry' in result)onSave(result.entry);
   else setError(result.error);
  }}>
   <div className="form-grid">
    <Field label="Valor da parcela mensal"><input required inputMode="decimal" value={monthly} onChange={event=>setMonthly(event.target.value)}/></Field>
    <Field label="Número de parcelas"><input required type="number" min={2} max={360} step={1} value={quantity} onChange={event=>setQuantity(event.target.value)}/></Field>
    <Field label="Data da primeira parcela"><DateInput required value={date} onValueChange={setDate}/></Field>
   </div>
   {'entry' in preview&&<p className="form-note" aria-live="polite">Total da compra {money(parseMoney(preview.entry.values.amount)!,preview.entry.values.currency as Currency)} · Última parcela {displayDate(preview.entry.values.finalDate)}</p>}
   {error&&<p className="negative" role="alert">{error}</p>}
   <div className="modal-actions"><button type="button" className="button" onClick={onClose}>Cancelar</button><button className="button primary">Salvar alterações</button></div>
  </form>
 </Modal>;
}
function ProfileForm({profile,onClose,onSave}:{profile?:Profile;onClose:()=>void;onSave:(name:string,password:string,profile?:Profile)=>Promise<void>}){const [error,setError]=useState(''),[busy,setBusy]=useState(false),[remove,setRemove]=useState(false);return <Modal title={profile?'Editar perfil':'Novo perfil'} onClose={onClose}><form onSubmit={async e=>{e.preventDefault();const form=new FormData(e.currentTarget);setBusy(true);try{await onSave(String(form.get('name')),String(form.get('password')??''),remove&&profile?{...profile,password:undefined}:profile);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}><Field label="Nome completo"><input name="name" required maxLength={80} defaultValue={profile?.name??''} autoFocus autoComplete="name"/></Field><Field label={profile?.password?'Nova senha (opcional)':'Senha do perfil (opcional)'}><input name="password" type="password" minLength={8} maxLength={1024} autoComplete="new-password" disabled={remove}/></Field>{profile?.password&&<label className="checkbox-line"><input type="checkbox" checked={remove} onChange={e=>setRemove(e.target.checked)}/>Remover a senha deste perfil</label>}<p className="form-note">A senha limita o acesso ao perfil neste aplicativo. Ela não criptografa os dados do perfil. O acesso à nuvem usa sua conta conectada.</p>{error&&<p className="negative">{error}</p>}<div className="modal-actions"><button type="button" className="button" onClick={onClose}>Cancelar</button><button className="button primary" disabled={busy}>{busy?'Salvando…':'Salvar perfil'}</button></div></form></Modal>;}
function Unlock({profile,onClose,onUnlock}:{profile:Profile;onClose:()=>void;onUnlock:()=>void}){const [error,setError]=useState(''),[busy,setBusy]=useState(false);return <Modal title={'Desbloquear '+profile.name} onClose={onClose}><form onSubmit={async e=>{e.preventDefault();const pass=String(new FormData(e.currentTarget).get('password'));setBusy(true);if(profile.password&&await verifyPassword(pass,profile.password))onUnlock();else setError('Senha incorreta. Tente novamente.');setBusy(false);}}><Field label="Senha do perfil"><input name="password" type="password" autoFocus required autoComplete="current-password"/></Field>{error&&<p className="negative">{error}</p>}<div className="modal-actions"><button type="button" className="button" onClick={onClose}>Cancelar</button><button className="button primary" disabled={busy}>Desbloquear</button></div></form></Modal>;}
function EntryForm({profile:p,asOf,entryKind,onClose,onSave,directOnly=false,initialValues,onType,onAddAccount,canShare}:{
 profile:Profile;asOf:string;entryKind:'expense'|'income';onClose:()=>void;onSave:(entry:Entry,shareNow:boolean)=>void;canShare:boolean;
 directOnly?:boolean;initialValues?:EntryDraft;onType:(values:EntryDraft)=>void;onAddAccount:(values:EntryDraft)=>void;
}){
 const [v,setV]=useState<EntryDraft>(initialValues??{...emptyValues(),date:displayDate(asOf)});
 const [payment,setPayment]=useState<'accountId'|'cardId'>(
  directOnly||v.accountId?'accountId':v.paymentMethod??(!v.cardId&&!p.cards.length?'accountId':'cardId')
 );
 const [timing,setTiming]=useState(false),[error,setError]=useState('');
 const isExpense=entryKind==='expense';
 const isInstallment=v.mode==='Parcelada';
 const useInstallmentCount=isExpense&&isInstallment;
 const originalCount=installmentCount(v);
 const quantity=v.installmentQuantity??(originalCount?String(originalCount):'');
 const plan=useInstallmentCount?installmentPlan(v.date,quantity,v.monthlyInstallment??''):null;
 const {installmentQuantity:_,paymentMethod:_method,monthlyInstallment:_monthly,...draftValues}=v;
 const values:Values={...draftValues,category:'Individual',share:'0'};
 if(plan){
  if('error' in plan){values.amount='';values.finalDate='';}
  else Object.assign(values,plan);
 }
 if(isExpense){
  if(payment==='accountId')values.cardId='';
  else values.accountId='';
 }
 const preview=useInstallmentCount?installmentOverview(p,{id:'',kind:entryKind,values,posted:false},asOf):null;
 const set=(key:keyof EntryDraft,value:string)=>setV(old=>({
  ...old,[key]:value
 }));
 const choosePayment=(method:'accountId'|'cardId')=>{
  setPayment(method);
  setV(old=>({...old,cardId:'',accountId:''}));
 };
 const selectPaymentSource=(id:string)=>{
  const source=(payment==='accountId'?p.accounts:p.cards).find(x=>x.id===id);
  setV(old=>({...old,cardId:'',accountId:'',[payment]:id,currency:source?.currency??old.currency}));
 };
 return <Modal title={directOnly?'Nova conta a pagar':isExpense?'Nova despesa':'Adicionar entrada'} onClose={onClose} wide>
  <form onSubmit={e=>{
   e.preventDefault();
   if(plan&&'error' in plan){setError(plan.error);return;}
   const entry:Entry={id:uid(),kind:entryKind,values,posted:true,timing:timing?'endMinus2':'date'};
   const errors=validateEntry(p,entry);
   if(errors.length){setError(errors.join(' '));return;}
   const submitter=(e.nativeEvent as SubmitEvent).submitter;
   onSave(entry,isExpense&&canShare&&submitter?.getAttribute('value')==='share');
  }}>
   <Field label="Descrição"><input autoFocus required value={v.description} onChange={e=>set('description',e.target.value)}/></Field>
   <div className="form-grid">
    <Field label="Tipo"><EntrySelect profile={p} column="type" value={v.type} onChange={value=>set('type',value)} onPersonalize={()=>onType({...v,paymentMethod:payment})}/></Field>
    <Field label="Modalidade"><EntrySelect profile={p} column="mode" value={v.mode} onChange={value=>set('mode',value)}/></Field>
    {useInstallmentCount
     ?<Field label="Valor da parcela mensal"><input required inputMode="decimal" placeholder="0,00" value={v.monthlyInstallment??''} onChange={e=>set('monthlyInstallment',e.target.value)}/></Field>
     :<Field label={isInstallment?'Valor total':'Valor'}><input required inputMode="decimal" placeholder="0,00" value={v.amount} onChange={e=>set('amount',e.target.value)}/></Field>}
    <Field label="Moeda"><EntrySelect profile={p} column="currency" value={v.currency} onChange={value=>set('currency',value)}/></Field>
    <Field label={isInstallment?'Data da primeira parcela':'Data'}><DateInput required value={v.date} onValueChange={value=>set('date',value)}/></Field>
    {useInstallmentCount
     ?<Field label="Número de parcelas"><input type="number" inputMode="numeric" min={2} max={360} step={1} required value={quantity} onChange={e=>set('installmentQuantity',e.target.value)}/></Field>
     :<Field label={isInstallment?'Data P.F. · última parcela':'Data final (opcional)'}><DateInput required={isInstallment} value={v.finalDate} onValueChange={value=>set('finalDate',value)}/></Field>}
    {isExpense?<>{!directOnly&&<Field label="Forma de pagamento">
     <select value={payment} onChange={e=>choosePayment(e.target.value==='accountId'?'accountId':'cardId')}>
      <option value="cardId">Cartão</option>
      <option value="accountId">Conta bancária</option>
     </select>
    </Field>}
    <Field label={payment==='accountId'?'Conta de pagamento':'Cartão'}><EntrySelect profile={p} column={payment} value={v[payment]} onChange={selectPaymentSource} disabled={payment==='accountId'&&!p.accounts.length}/></Field>
    </>:<Field label="Conta de destino">
     <EntrySelect profile={p} column="accountId" value={v.accountId} onChange={value=>set('accountId',value)}/>
    </Field>}
   </div>
   {isExpense&&payment==='accountId'&&<div className="form-note">
    {!p.accounts.length&&<p>Nenhuma conta bancária cadastrada neste perfil.</p>}
    <button type="button" className="text-button" onClick={()=>onAddAccount({...v,paymentMethod:'accountId'})}><Plus size={14}/>Cadastrar conta bancária</button>
   </div>}
   {!isExpense&&<label className="checkbox-line"><input type="checkbox" checked={timing} onChange={e=>{setTiming(e.target.checked);if(e.target.checked)set('mode','Fixa');}}/>Receber sempre 2 dias antes do fim do mês</label>}
   {preview&&<div className="form-note" aria-live="polite">
    <div><strong>Total da compra: {money(parseMoney(values.amount)!,v.currency as Currency)}</strong></div>
    <strong>{preview.remaining} de {preview.count} parcelas a vencer{preview.remainingAmount!==null&&` · ${money(preview.remainingAmount,v.currency as Currency)}`}</strong>
    {preview.next&&<div>Próxima parcela em {displayDate(preview.next.date)}{preview.next.amount!==null&&` · ${money(preview.next.amount,v.currency as Currency)}`}</div>}
    <div>Última parcela em {displayDate(preview.lastDue)}</div>
    {preview.previous>0&&<div>Vencimentos anteriores: {preview.previous}{preview.previousAmount!==null&&` · ${money(preview.previousAmount,v.currency as Currency)}`}</div>}
   </div>}
   {error&&<p role="alert" className="negative">{error}</p>}
   <div className="modal-actions"><button type="button" className="button" onClick={onClose}>Cancelar</button><button className="button primary">Salvar lançamento</button>{isExpense&&canShare&&<button type="submit" className="button" value="share">Salvar e compartilhar</button>}</div>
  </form>
 </Modal>;
}
function CardForm({profile:p,card,banks,onClose,onSave,seed}:{seed?:Record<string,string>;profile:Profile;card?:BankCard;banks:BankBrand[];onClose:()=>void;onSave:(c:BankCard)=>void}){const [name,setName]=useState(card?.name??seed?.name??''),[kind,setKind]=useState<'Crédito'|'Débito'>(card?.kind??(seed?.cardKind==='Débito'?'Débito':'Crédito')),[currency,setCurrency]=useState<Currency>(card?.currency??(CURRENCIES.includes(seed?.currency as Currency)?seed!.currency as Currency:'EUR')),[error,setError]=useState('');const brand=findBank(banks,name);return <Modal title={card?'Editar cartão':'Adicionar cartão'} onClose={onClose}><form onSubmit={e=>{e.preventDefault();try{const data=new FormData(e.currentTarget),lastFour=String(data.get('lastFour')),day=Number(data.get('day')),limit=kind==='Crédito'?parseMoney(String(data.get('limit'))):0;if(!name.trim()||name.length>80||!/^\d{4}$/.test(lastFour)||!Number.isInteger(day)||day<1||day>31||limit===null||(kind==='Crédito'&&limit<=0))throw new Error('Confira nome, final de 4 dígitos, limite e vencimento.');if(p.cards.some(c=>c.id!==card?.id&&normalize(c.name)===normalize(name)&&c.lastFour===lastFour))throw new Error('Este cartão já está cadastrado.');onSave({id:card?.id??uid(),name:name.trim(),lastFour,kind,currency,day,limit});}catch(e){setError((e as Error).message);}}}><div className="bank-preview"><Logo bank={name} banks={banks}/><strong style={{color:brand?'#'+brand.color:undefined}}>{name||'Seu banco'}</strong><Flag currency={currency}/></div><Field label="Banco / nome do cartão"><input autoFocus required value={name} onChange={e=>setName(e.target.value)} placeholder="Digite o nome do banco" maxLength={80}/></Field><div className="form-grid"><Field label="Últimos 4 números"><input name="lastFour" required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} defaultValue={card?.lastFour??seed?.lastFour??''}/></Field><Field label="Tipo de cartão"><select value={kind} onChange={e=>setKind(e.target.value as 'Crédito'|'Débito')}><option>Crédito</option><option>Débito</option></select></Field><Field label="Moeda"><select value={currency} onChange={e=>setCurrency(e.target.value as Currency)}>{CURRENCIES.map(c=><option key={c} value={c}>{flags[c]} {c}</option>)}</select></Field><Field label="Dia de pagamento"><input name="day" type="number" min={1} max={31} required defaultValue={card?.day??(seed?seed.day??'':1)}/></Field>{kind==='Crédito'&&<Field label="Limite"><input name="limit" inputMode="decimal" required defaultValue={card?inputMoney(card.limit):seed?.limit??''} placeholder="0,00"/></Field>}</div>{error&&<p className="negative">{error}</p>}<div className="modal-actions"><button type="button" className="button" onClick={onClose}>Cancelar</button><button className="button primary">Salvar cartão</button></div></form></Modal>;}
function AccountForm({profile:p,account,onClose,onSave,seed}:{seed?:Record<string,string>;profile:Profile;account?:BankAccount;onClose:()=>void;onSave:(a:BankAccount)=>void}){const [error,setError]=useState('');return <Modal title={account?'Editar conta':'Adicionar conta'} onClose={onClose}><form onSubmit={e=>{e.preventDefault();try{const data=new FormData(e.currentTarget),name=String(data.get('name')).trim(),lastFour=String(data.get('lastFour')??''),currency=(account?.currency??data.get('currency')) as Currency;onSave(buildPaymentAccount(p,{name,lastFour,currency},account));}catch(e){setError((e as Error).message);}}}><Field label="Banco / nome da conta"><input name="name" autoFocus required maxLength={80} defaultValue={account?.name??seed?.name??''}/></Field><div className="form-grid"><Field label="Últimos 4 dígitos do IBAN"><input name="lastFour" required inputMode="numeric" maxLength={4} pattern="[0-9]{4}" defaultValue={account?.lastFour??seed?.lastFour??''}/></Field><Field label="Moeda"><select name="currency" defaultValue={account?.currency??seed?.currency??'EUR'} disabled={!!account}>{CURRENCIES.map(c=><option key={c} value={c}>{flags[c]} {c}</option>)}</select></Field></div><p className="form-note">Não é necessário informar saldo nem o IBAN completo. O total a pagar vem dos lançamentos vinculados a esta conta no mês selecionado.</p>{error&&<p className="negative">{error}</p>}<div className="modal-actions"><button type="button" className="button" onClick={onClose}>Cancelar</button><button className="button primary">Salvar conta</button></div></form></Modal>;}
function PersonForm({profile:p,personId,onClose,onSave,seed}:{seed?:Record<string,string>;profile:Profile;personId?:string;onClose:()=>void;onSave:(name:string,id:string|undefined,accounts:Partial<Record<Currency,string>>)=>void}){
 const person=p.people.find(x=>x.id===personId),[error,setError]=useState('');const currencies=CURRENCIES.filter(c=>p.accounts.some(a=>a.currency===c)||person?.reimbursementAccounts?.[c]);
 return <Modal title={person?'Editar pessoa':'Nova pessoa compartilhada'} onClose={onClose}><form onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget),name=String(data.get('name')).trim();if(!name||name.length>80||['individual','casal'].includes(normalize(name))||p.people.some(x=>x.id!==person?.id&&normalize(x.name)===normalize(name))){setError('Escolha um nome único, diferente de Individual e Casal.');return;}const accounts:Partial<Record<Currency,string>>={};for(const c of currencies){const id=String(data.get('destination-'+c)??'');if(id){if(!p.accounts.some(a=>a.id===id&&a.currency===c)){setError('Escolha uma conta de destino válida em '+c+'.');return;}accounts[c]=id;}}onSave(name,person?.id,accounts);}}><Field label="Nome completo"><input name="name" autoFocus required maxLength={80} defaultValue={person?.name??seed?.name??''}/></Field><p className="form-note">Casal sugere 50% de reembolso; escolher o nome da pessoa sugere 100%. Você pode ajustar a porcentagem em cada lançamento.</p><h3 className="reimbursement-heading">Onde receber os reembolsos?</h3>{currencies.map(c=><Field key={c} label={'Conta de destino · '+c}><select name={'destination-'+c} defaultValue={person?.reimbursementAccounts?.[c]??(seed?.currency===c?seed.accountId??'':'')}><option value="">Conta que paga a despesa (se vinculada)</option>{person?.reimbursementAccounts?.[c]&&!p.accounts.some(a=>a.id===person.reimbursementAccounts?.[c])&&<option value={person.reimbursementAccounts[c]}>Conta excluída · selecione outra</option>}{p.accounts.filter(a=>a.currency===c).map(a=><option key={a.id} value={a.id}>{a.name}{a.lastFour?' • '+a.lastFour:''}</option>)}</select></Field>)}<p className="form-note">O valor previsto será considerado somente na conta de destino, na moeda do reembolso. Você pode mudar esse destino ao editar a pessoa.</p>{!currencies.length&&<p className="form-note">Cadastre uma conta bancária para escolher um destino específico.</p>}{error&&<p className="negative">{error}</p>}<div className="modal-actions"><button type="button" className="button" onClick={onClose}>Cancelar</button><button className="button primary">Salvar pessoa</button></div></form></Modal>;
}
function GoalForm({goal,onClose,onSave,seed}:{seed?:Record<string,string>;goal?:Goal;onClose:()=>void;onSave:(g:Goal)=>void}){const [error,setError]=useState('');return <Modal title={goal?'Editar objetivo':'Novo objetivo'} onClose={onClose}><form onSubmit={e=>{e.preventDefault();try{const data=new FormData(e.currentTarget),name=String(data.get('name')).trim(),target=parseMoney(String(data.get('target'))),deadline=isoDate(String(data.get('deadline')));if(!name||name.length>80||target===null||target<=0||!dateParts(deadline))throw new Error('Informe nome, valor e data de conquista.');onSave({id:goal?.id??uid(),name,target,currency:String(data.get('currency')) as Currency,deadline,createdAt:goal?.createdAt??today()});}catch(e){setError((e as Error).message);}}}><Field label="O que você quer conquistar?"><input name="name" required autoFocus defaultValue={goal?.name??seed?.name??''}/></Field><div className="form-grid"><Field label="Valor da meta"><input name="target" inputMode="decimal" required defaultValue={goal?inputMoney(goal.target):seed?.target??''} placeholder="0,00"/></Field><Field label="Moeda"><select name="currency" defaultValue={goal?.currency??seed?.currency??'EUR'}>{CURRENCIES.map(c=><option key={c}>{c}</option>)}</select></Field><Field label="Data para alcançar"><DateInput name="deadline" required defaultValue={goal?.deadline??seed?.deadline??''}/></Field></div><p className="form-note">O aplicativo calcula quanto falta e quanto guardar por mês até essa data. O progresso acompanha o dinheiro atribuído ao objetivo.</p>{error&&<p className="negative">{error}</p>}<div className="modal-actions"><button type="button" className="button" onClick={onClose}>Cancelar</button><button className="button primary">Salvar objetivo</button></div></form></Modal>;}
function SavingForm({profile:p,onClose,onSave,initialGoal='',seed}:{profile:Profile;onClose:()=>void;onSave:(s:Profile['savings'][number])=>void;initialGoal?:string;seed?:Record<string,string>}){const [goalId,setGoal]=useState(seed?.goalId??initialGoal),[currency,setCurrency]=useState<Currency>(p.goals.find(g=>g.id===(seed?.goalId??initialGoal))?.currency??(CURRENCIES.includes(seed?.currency as Currency)?seed!.currency as Currency:'EUR')),[error,setError]=useState('');return <Modal title="Guardar dinheiro" onClose={onClose}><form onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget),amount=parseMoney(String(data.get('amount'))),date=isoDate(String(data.get('date')));if(amount===null||amount<=0||!dateParts(date)){setError('Informe um valor maior que zero e uma data válida.');return;}onSave({id:uid(),amount,date,currency,goalId});}}><div className="form-grid"><Field label="Valor guardado"><input name="amount" autoFocus inputMode="decimal" required defaultValue={seed?.amount??''} placeholder="0,00"/></Field><Field label="Moeda"><select value={currency} disabled={!!goalId} onChange={e=>setCurrency(e.target.value as Currency)}>{CURRENCIES.map(c=><option key={c}>{c}</option>)}</select></Field><Field label="Objetivo"><select value={goalId} onChange={e=>{setGoal(e.target.value);const g=p.goals.find(g=>g.id===e.target.value);if(g)setCurrency(g.currency);}}><option value="">Reserva sem objetivo</option>{p.goals.map(g=><option key={g.id} value={g.id}>{g.name} · {g.currency}</option>)}</select></Field><Field label="Data"><DateInput name="date" required defaultValue={seed?seed.date??'':today()}/></Field></div><p className="form-note">Para atribuir dinheiro que você já guardou, altere o objetivo em Movimentos da poupança. Assim o total não é contado duas vezes.</p>{error&&<p className="negative">{error}</p>}<div className="modal-actions"><button type="button" className="button" onClick={onClose}>Cancelar</button><button className="button primary">Salvar movimento</button></div></form></Modal>;}
export function TypeForm({profile:p,initial,onClose,onSave,onDelete}:{profile:Profile;initial?:string;onClose:()=>void;onSave:(old:string|null,name:string,color:string)=>void;onDelete:(type:string)=>void}){
 const options=typeChoices(p),[old,setOld]=useState(initial??options[0]??''),[creating,setCreating]=useState(!initial),[name,setName]=useState(initial??''),[color,setColor]=useState(typeColor(p,initial??'')||'0071E3'),[enabled,setEnabled]=useState(!initial||!!typeColor(p,initial)),[error,setError]=useState(''),[confirmDelete,setConfirmDelete]=useState(false);const count=p.entries.filter(e=>normalize(e.values.type)===normalize(old)).length;
 return <Modal title="Personalizar tipos" onClose={onClose}><form onSubmit={e=>{e.preventDefault();try{if(creating)createType(p,name,enabled?color:'');else renameType(p,old,name,enabled?color:'');onSave(creating?null:old,name,enabled?color:'');}catch(e){setError((e as Error).message);}}}><div className="type-manager-mode"><button type="button" className={'button '+(creating?'selected':'')} onClick={()=>{setCreating(true);setName('');setEnabled(true);setConfirmDelete(false);setError('');}}><Plus size={14}/>Novo tipo</button>{options.length>0&&<button type="button" className={'button '+(!creating?'selected':'')} onClick={()=>{const next=options.includes(old)?old:options[0];setCreating(false);setOld(next);setName(next);setColor(typeColor(p,next)||'0071E3');setEnabled(!!typeColor(p,next));setConfirmDelete(false);}}>Editar tipo</button>}</div>{!creating&&<Field label="Tipo"><select value={old} onChange={e=>{const type=e.target.value;setOld(type);setName(type);setColor(typeColor(p,type)||'0071E3');setEnabled(!!typeColor(p,type));setConfirmDelete(false);setError('');}}>{options.map(t=><option key={t}>{t}</option>)}</select></Field>}<Field label="Nome"><input value={name} maxLength={60} required onChange={e=>setName(e.target.value)}/></Field><div className="color-field"><label>Cor da linha<input type="color" value={'#'+color} onChange={e=>{setColor(e.target.value.slice(1).toUpperCase());setEnabled(true);}}/></label><button type="button" className="text-button" onClick={()=>setEnabled(false)}>Sem cor</button></div><div className="type-preview" style={{background:rowBackground({...p,colors:{...p.colors,[normalize(name)]:enabled?color:''}},name)}}>{name||'Prévia da linha'}</div><p className="form-note">Tipos organizam os lançamentos sem mudar valores, datas ou cartões. A cor é aplicada em tom suave à linha inteira.</p>{!creating&&<div className="type-delete-area">{confirmDelete?<><p>Excluir “{old}”? {count} lançamento(s) ficarão em Sem tipo. As despesas serão mantidas.</p><button type="button" className="button danger" onClick={()=>onDelete(old)}>Confirmar exclusão do tipo</button><button type="button" className="button" onClick={()=>setConfirmDelete(false)}>Manter tipo</button></>:<button type="button" className="text-button negative" onClick={()=>setConfirmDelete(true)}><Trash2 size={14}/>Excluir tipo</button>}</div>}{error&&<p className="negative">{error}</p>}<div className="modal-actions"><button type="button" className="button" onClick={onClose}>Cancelar</button><button className="button primary">{creating?'Criar tipo':'Salvar'}</button></div></form></Modal>;
}
function PasteForm({onClose,onPaste}:{onClose:()=>void;onPaste:(text:string)=>void}){const [text,setText]=useState('');return <Modal title="Colar tabela do Excel" onClose={onClose} wide><p>Copie as células no Excel e cole abaixo, incluindo a linha de cabeçalhos.</p><textarea className="paste-area" autoFocus value={text} onChange={e=>setText(e.target.value)} placeholder="Descrição  |  Tipo  |  Modalidade  |  Valor  |  Moeda…"/><div className="modal-actions"><button className="button" onClick={onClose}>Cancelar</button><button className="button primary" disabled={!text.trim()} onClick={()=>onPaste(text)}>Conferir colunas</button></div></Modal>;}
function ImportDialog({profile:p,workbook,name,onClose,onSave}:{profile:Profile;workbook:WorkbookTable;name:string;onClose:()=>void;onSave:(entries:Entry[],info:Profile['imports'][number])=>void}){const [sheet,setSheet]=useState(0),[first,setFirst]=useState(1),[header,setHeader]=useState(true),[mapping,setMapping]=useState<Mapping>(detectMapping((workbook.sheets[0]?.rows[0]??[]).map(String))),[kind,setKind]=useState<'expense'|'income'>('expense'),[format,setFormat]=useState<'comma'|'dot'>('comma'),[card,setCard]=useState(''),[account,setAccount]=useState(''),[currency,setCurrency]=useState<Currency>('EUR'),[debitsOnly,setDebitsOnly]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');const source=workbook.sheets[sheet]?.rows.slice(Math.max(0,first-1))??[],headers=header?(source[0]??[]).map(String):Array.from({length:Math.max(0,...source.map(r=>r.length))},(_,i)=>'Coluna '+(i+1)),data=header?source.slice(1):source;const debitCounts=kind==='expense'&&debitsOnly?data.reduce((count,row)=>{if(row.some(cell=>String(cell).trim()))count[importDebit(row,mapping.amount,format)]++;return count;},{debit:0,review:0,skip:0}):null;const automatic=HEADERS.every((h,i)=>normalize(headers[i]??'')===normalize(h));useEffect(()=>{const m=detectMapping(headers);if(!header){m.description=0;m.amount=1;}setMapping(m);},[sheet,first,header]);return <Modal title="Importar Excel" onClose={onClose} wide><form onSubmit={async e=>{e.preventDefault();setBusy(true);try{const result=await mapImport(p,{headers,data,mapping,format,kind,defaultCard:card,defaultAccount:account,defaultCurrency:currency,name,debitsOnly:kind==='expense'&&debitsOnly});if(!result.entries.length)throw new Error('Nenhuma linha de dados encontrada.');onSave(result.entries,result.info);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}}><p className="import-filename"><Upload size={17}/>{name}<span>{data.length} linhas</span></p><div className="form-grid"><Field label="Aba"><select value={sheet} onChange={e=>setSheet(Number(e.target.value))}>{workbook.sheets.map((s,i)=><option key={i} value={i}>{s.name}</option>)}</select></Field><Field label="Primeira linha da tabela"><input type="number" min={1} max={1048576} value={first} onChange={e=>setFirst(Number(e.target.value))}/></Field></div><label className="checkbox-line"><input type="checkbox" checked={header} onChange={e=>setHeader(e.target.checked)}/>A primeira linha contém cabeçalhos</label>{automatic?<p className="import-recognized"><CheckCircle size={16}/>Colunas reconhecidas automaticamente.</p>:<details open><summary>Conferir colunas</summary><div className="mapping-grid">{COLS.map((key,i)=><Field key={key} label={HEADERS[i]}><select value={mapping[key]} onChange={e=>setMapping(m=>({...m,[key]:Number(e.target.value)}))}><option value={-1}>Não usar coluna</option>{headers.map((h,j)=><option key={j} value={j}>{j+1}. {h}</option>)}</select></Field>)}</div></details>}<details className="import-defaults"><summary>Opções da importação</summary><div className="form-grid"><Field label="Natureza padrão"><select value={kind} onChange={e=>setKind(e.target.value as 'expense'|'income')}><option value="expense">Despesa</option><option value="income">Entrada</option></select></Field><Field label="Separador decimal"><select value={format} onChange={e=>setFormat(e.target.value as 'comma'|'dot')}><option value="comma">Vírgula · 1.234,56</option><option value="dot">Ponto · 1,234.56</option></select></Field><Field label="Cartão padrão"><select value={card} onChange={e=>setCard(e.target.value)}><option value="">Sem cartão padrão</option>{p.cards.map(c=><option key={c.id} value={c.id}>{c.name} • {c.lastFour}</option>)}</select></Field><Field label="Conta padrão"><select value={account} onChange={e=>setAccount(e.target.value)}><option value="">Sem conta padrão</option>{p.accounts.map(a=><option key={a.id} value={a.id}>{a.name} • {a.currency}</option>)}</select></Field><Field label="Moeda padrão"><select value={currency} onChange={e=>setCurrency(e.target.value as Currency)}>{CURRENCIES.map(c=><option key={c}>{c}</option>)}</select></Field></div></details><div className="import-preview"><small>Prévia</small>{data.slice(0,3).map((row,i)=><div key={i}><span>{String(row[mapping.description]??'Descrição não associada')}</span><strong>{String(row[mapping.amount]??'')}</strong></div>)}</div>{workbook.missingFormulas>0&&<p className="negative">{workbook.missingFormulas} fórmula(s) sem resultado salvo. Abra e salve o arquivo no Excel para atualizar. Fórmulas e macros não são executadas.</p>}<p className="form-note">As linhas aparecem em Despesas para revisão. Os totais só mudam após Salvar lançamentos. Compras semelhantes são mantidas separadas.</p>{error&&<p className="negative">{error}</p>}{kind==='expense'&&<label className="checkbox-line"><input type="checkbox" checked={debitsOnly} onChange={e=>setDebitsOnly(e.target.checked)}/> Importar apenas débitos e linhas com valor a revisar</label>}{debitCounts&&<p className="form-note">{debitCounts.debit} débitos · {debitCounts.review} valores para revisar · {debitCounts.skip} créditos/zeros ignorados</p>}<p className="form-note">Cada linha do extrato fica separada. Contas com nomes repetidos exigem um vínculo claro pelo final e pela moeda.</p><div className="modal-actions"><button type="button" className="button" onClick={onClose} disabled={busy}>Cancelar</button><button className="button primary" disabled={busy||!data.length}>{busy?'Importando…':'Adicionar a Despesas'}</button></div></form></Modal>;}
function Guide({onClose,install}:{onClose:()=>void;install:(()=>Promise<void>)|null}){return <Modal title="Um guia para começar" onClose={onClose} wide dismissOutside><div className="guide-content"><p>Veja o que vence, em qual cartão ou conta e quanto precisa pagar.</p>{[['Cartões','Cadastre cartões com limite e vencimento.'],['Contas','No botão Contas do menu superior, cadastre o banco, a moeda e os últimos quatro dígitos do IBAN. O card mostra o total a pagar do mês; não é necessário informar saldo.'],['Despesas','Adicione compras ou importe um Excel. Edite as células, selecione várias de uma vez e salve as linhas válidas. Valor/Parcela mostra o valor da parcela no mês selecionado. Total mostra a soma das parcelas. Marque Pago para confirmar a cobrança no mês escolhido. A confirmação de reembolso aparece na mesma coluna.'],['Compartilhadas','Cadastre pessoas. Individual usa 0%, Casal sugere 50% e o nome de uma pessoa sugere 100% de reembolso. Você continua pagando o valor integral.'],['Entradas','Cadastre salário e outros recebimentos e escolha a conta de destino. Para salário, existe a opção de receber dois dias antes do fim do mês.'],['Poupança Objetiva','Defina o valor e a data de cada objetivo. Atribua o dinheiro guardado para acompanhar o progresso. Alterar o objetivo de um movimento não aumenta o total guardado.'],['Seu início','Consulte Próximos vencimentos e faturas em aberto. Escolha os widgets e use Organizar para mover dentro da grade. Ocultar um widget mantém os dados.'],['Seus dados','Os dados são salvos na nuvem da sua conta, com uma cópia local para uso offline. Em caso de conflito entre dispositivos, preserve seu backup antes de carregar a nuvem. Exporte backups completos em Perfis.'],['Câmbio','A cotação de referência vem do Banco Central Europeu. A última cotação fica disponível offline. A estimativa não inclui taxas de transferências. A integração Wise ainda não está ativa.'],['Sugestões Mágicas','Abra Poupança Objetiva → Sugestões Mágicas. Confira lançamentos incompletos, vencimentos sem confirmação e reembolsos em aberto.']].map(([title,text])=><section key={title}><h3>{title}</h3><p>{text}</p></section>)}<section><h3>Instalar como aplicativo</h3><p>Use a opção Instalar aplicativo do navegador para abrir o VR Finanças com seu próprio ícone e janela. Abra uma vez com conexão antes de usar offline.</p>{install&&<button className="button primary" onClick={install}><Download size={15}/>Instalar VR Finanças</button>}</section><p className="muted small">Logotipos dos bancos: catálogo local com fontes oficiais e licenças preservadas. <a href="/banks/THIRD_PARTY_LICENSE.txt" target="_blank" rel="noreferrer">Créditos</a></p></div><div className="modal-actions"><button className="button primary" onClick={onClose}>Entendi</button></div></Modal>;}
