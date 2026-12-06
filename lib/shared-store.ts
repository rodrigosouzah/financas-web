import {initializeOwnerLinks} from './unify-owner.ts';
import {buildSharedSchedule,connectionAppearance,inviteEmail,parseSharedSplit,projectSharedLine,sharedPaymentVersion,type ConnectionPayer,type SharedData,type SharedNotice,type SharedBill,type SharedLine,type SharedTerms,type SplitMode} from './shared-expenses.ts';
import {currentMonth,isoDate,monthIndex,monthString,parseMoney,registeredExpenseIds,removeExpenseEntries,validateWorkspace,type Profile,type Workspace} from './finance.ts';

export interface SharedIdentity {userId:string;email:string;displayName:string}

const TABLES=[
 `CREATE TABLE IF NOT EXISTS finance_share_connections (
  id TEXT PRIMARY KEY, inviter TEXT NOT NULL, inviter_email TEXT NOT NULL, inviter_name TEXT NOT NULL,
  invited_email TEXT NOT NULL, invitee TEXT, invitee_name TEXT, state TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
 `CREATE UNIQUE INDEX IF NOT EXISTS finance_share_active_invite
  ON finance_share_connections(inviter, invited_email) WHERE state IN ('pending','accepted')`,
 `CREATE UNIQUE INDEX IF NOT EXISTS finance_share_active_pair
  ON finance_share_connections(min(inviter,invitee),max(inviter,invitee)) WHERE state='accepted'`,
 `CREATE INDEX IF NOT EXISTS finance_share_email ON finance_share_connections(invited_email,state)`,
 `CREATE TABLE IF NOT EXISTS finance_share_appearance (
  connection TEXT NOT NULL, user_id TEXT NOT NULL, alias TEXT NOT NULL, color TEXT NOT NULL,
  PRIMARY KEY(connection,user_id))`,
 `CREATE TABLE IF NOT EXISTS finance_shared_bills (
  id TEXT PRIMARY KEY, connection TEXT NOT NULL, owner TEXT NOT NULL, debtor TEXT NOT NULL,
  profile TEXT NOT NULL, entry TEXT NOT NULL, title TEXT NOT NULL, currency TEXT NOT NULL,
  state TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
 `CREATE INDEX IF NOT EXISTS finance_shared_owner ON finance_shared_bills(owner,profile,entry,state)`,
 `CREATE INDEX IF NOT EXISTS finance_shared_debtor ON finance_shared_bills(debtor)`,
 `CREATE TABLE IF NOT EXISTS finance_shared_installments (
  bill TEXT NOT NULL, month TEXT NOT NULL, bill_day INTEGER NOT NULL, transfer_date TEXT NOT NULL,
  total INTEGER NOT NULL, share INTEGER NOT NULL, paid_at TEXT,
  PRIMARY KEY(bill,month))`,
 `CREATE TABLE IF NOT EXISTS finance_shared_terms (
  bill TEXT PRIMARY KEY, terms TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS finance_shared_receipts (
  bill TEXT NOT NULL, month TEXT NOT NULL, snapshot TEXT NOT NULL, PRIMARY KEY(bill,month))`,
 `CREATE TABLE IF NOT EXISTS finance_shared_edits (
  bill TEXT NOT NULL, month TEXT NOT NULL, share INTEGER NOT NULL, transfer_date TEXT NOT NULL,
  PRIMARY KEY(bill,month))`,
 `CREATE TABLE IF NOT EXISTS finance_deleted_connections (
  connection TEXT PRIMARY KEY, request_id TEXT NOT NULL)`,
 `CREATE TABLE IF NOT EXISTS finance_shared_notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT, recipient TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL)`,
 `CREATE INDEX IF NOT EXISTS finance_shared_notice_recipient ON finance_shared_notices(recipient,id DESC)`,
 `CREATE TRIGGER IF NOT EXISTS finance_shared_notice_workspace_edit AFTER UPDATE OF payload ON finance_workspaces
  WHEN OLD.payload<>NEW.payload
  BEGIN
   INSERT INTO finance_shared_notices(recipient,kind,title)
   SELECT b.debtor,'edited',substr(COALESCE(json_extract(currentEntry.value,'$.values.description'), b.title),1,200)
   FROM finance_shared_bills b
   JOIN json_each(OLD.payload,'$.profiles') previousProfile ON json_extract(previousProfile.value,'$.id')=b.profile
   JOIN json_each(NEW.payload,'$.profiles') currentProfile ON json_extract(currentProfile.value,'$.id')=b.profile
   JOIN json_each(previousProfile.value,'$.entries') previousEntry ON json_extract(previousEntry.value,'$.id')=b.entry
   JOIN json_each(currentProfile.value,'$.entries') currentEntry ON json_extract(currentEntry.value,'$.id')=b.entry
   WHERE b.owner=NEW.user_id AND b.state='accepted' AND previousEntry.value<>currentEntry.value
    AND NOT EXISTS(SELECT 1 FROM finance_deleted_connections d WHERE d.connection=b.connection)
   GROUP BY b.debtor,b.profile,b.entry;
  END`,
 `CREATE TRIGGER IF NOT EXISTS finance_shared_notice_new_bill AFTER INSERT ON finance_shared_bills
  WHEN NEW.state='accepted'
  BEGIN
   INSERT INTO finance_shared_notices(recipient,kind,title) VALUES(NEW.debtor,'shared',NEW.title);
  END`,
 `CREATE TRIGGER IF NOT EXISTS finance_shared_notice_promoted_bill AFTER UPDATE OF state ON finance_shared_bills
  WHEN OLD.state='pending' AND NEW.state='accepted'
  BEGIN
   INSERT INTO finance_shared_notices(recipient,kind,title) VALUES(NEW.debtor,'shared',NEW.title);
  END`,
 `CREATE TRIGGER IF NOT EXISTS finance_shared_notice_deleted_bill AFTER UPDATE OF state ON finance_shared_bills
  WHEN OLD.state IN ('pending','accepted') AND NEW.state='cancelled'
  BEGIN
   INSERT INTO finance_shared_notices(recipient,kind,title) VALUES(NEW.debtor,'removed',NEW.title);
  END`,
 `UPDATE finance_shared_bills SET state='accepted' WHERE state='pending' AND EXISTS(
   SELECT 1 FROM finance_share_connections c WHERE c.id=connection AND c.state='accepted')
   AND NOT EXISTS(SELECT 1 FROM finance_deleted_connections d WHERE d.connection=finance_shared_bills.connection)`,

];
const initialized=new WeakMap<D1Database,Promise<unknown>>();
export async function initializeShared(db:D1Database){
 let ready=initialized.get(db);
 if(!ready){
  ready=db.batch(TABLES.map(sql=>db.prepare(sql))).catch(error=>{initialized.delete(db);throw error;});
  initialized.set(db,ready);
 }
 await ready;
}

type ConnectionRow={id:string;inviter:string;inviter_email:string;inviter_name:string;invited_email:string;invitee:string|null;invitee_name:string|null;state:SharedData['connections'][number]['state']};
type BillRow={
 id:string;connection:string;owner:string;debtor:string;profile:string;entry:string;title:string;currency:SharedBill['currency'];state:SharedBill['state'];created_at:string;
 inviter:string;inviter_name:string;invitee_name:string;month:string;bill_day:number;transfer_date:string;total:number;share:number;paid_at:string|null;
 terms:string|null;snapshot:string|null;edited_share:number|null;edited_date:string|null;other_color:string|null;
};

type WorkspaceRow={user_id:string;revision:number;payload:string};
type EditRow={share:number;transfer_date:string};
type SharedReadOptions={month?:string; versions?:Map<string,number>; edits?:Map<string,EditRow>; projected?:Set<string>};

// Existing fixed agreements gain future occurrences without inventing historical debt.
const LEGACY_FIXED_PROJECTION_START=monthIndex('2026-12')!;

function sharedMonth(value:unknown){
 return typeof value==='string'&&/^\d{4}-\d{2}$/.test(value)&&value>='1900-01'&&value<='2200-12'&&monthIndex(value)!==null?value:undefined;
}

export async function readShared(db:D1Database,user:SharedIdentity,{month,versions,edits,projected}:SharedReadOptions={}):Promise<SharedData>{
 const email=user.email?inviteEmail(user.email):'';
 const connections=await db.prepare(`SELECT * FROM finance_share_connections WHERE inviter=? OR invitee=?
  OR (state='pending' AND invited_email=? AND ?<>'') ORDER BY updated_at DESC`)
  .bind(user.userId,user.userId,email,email).all<ConnectionRow>();
 const saved=await db.prepare('SELECT connection,alias,color FROM finance_share_appearance WHERE user_id=?')
  .bind(user.userId).all<{connection:string;alias:string;color:string}>();
 const appearance=new Map(saved.results.map(row=>[row.connection,row]));
 const [rows,sources]=await db.batch([
  db.prepare(`SELECT b.*, c.inviter, c.inviter_name, c.invitee_name,
  i.month,i.bill_day,i.transfer_date,i.total,i.share,i.paid_at,t.terms,r.snapshot,
  e.share AS edited_share,e.transfer_date AS edited_date,ownerAppearance.color AS other_color
  FROM finance_shared_bills b JOIN finance_share_connections c ON c.id=b.connection
  JOIN finance_shared_installments i ON i.bill=b.id
  LEFT JOIN finance_shared_terms t ON t.bill=b.id
  LEFT JOIN finance_shared_receipts r ON r.bill=b.id AND r.month=i.month
  LEFT JOIN finance_shared_edits e ON e.bill=b.id AND e.month=i.month
  LEFT JOIN finance_share_appearance ownerAppearance ON ownerAppearance.connection=b.connection AND ownerAppearance.user_id=b.owner
  WHERE (b.owner=? OR b.debtor=?)
   AND NOT EXISTS(SELECT 1 FROM finance_deleted_connections d WHERE d.connection=b.connection)
  ORDER BY b.created_at DESC,i.month`).bind(user.userId,user.userId),
  db.prepare(`SELECT user_id,revision,payload FROM finance_workspaces w
   WHERE user_id=? OR EXISTS(SELECT 1 FROM finance_shared_bills b WHERE b.owner=w.user_id AND b.debtor=? AND b.state IN ('pending','accepted')
    AND NOT EXISTS(SELECT 1 FROM finance_deleted_connections d WHERE d.connection=b.connection))`).bind(user.userId,user.userId),
 ]) as [D1Result<BillRow>,D1Result<WorkspaceRow>];
 const workspaces=new Map(sources.results.map(row=>{
  versions?.set(row.user_id,row.revision);
  return [row.user_id,validateWorkspace(JSON.parse(row.payload))];
 }));
 const bills=new Map<string,SharedBill>();
 const activeSchedules=new Map<string,{row:BillRow; profile:Profile; original:SharedLine; terms?:SharedTerms}>();
 const storedMonths=new Map<string,Set<string>>();
 const coveredDueMonths=new Map<string,Set<string>>();
 for(const row of rows.results){
  const profile=workspaces.get(row.owner)?.profiles.find(p=>p.id===row.profile);
  const original:SharedLine={month:row.month,billDay:row.bill_day,transferDate:row.transfer_date,total:row.total,share:row.share,paidAt:row.paid_at};
  const live=row.state==='accepted'||row.state==='pending';
  const terms=row.terms?JSON.parse(row.terms) as SharedTerms:undefined;
  const key=JSON.stringify([row.owner,row.profile,row.entry]);
  const months=storedMonths.get(row.id)??new Set<string>();
  months.add(row.month);
  storedMonths.set(row.id,months);
  if(months.size===1&&live&&profile){
   const previous=activeSchedules.get(key);
   if(!previous||row.month>previous.row.month||row.month===previous.row.month&&row.created_at>previous.row.created_at)activeSchedules.set(key,{row,profile,original,terms});
  }
  const line=row.paid_at
   ? {...(row.snapshot?JSON.parse(row.snapshot) as SharedLine:original),sourceMonth:row.month,paidAt:row.paid_at}
   : live&&profile
    ? projectSharedLine(profile,row.entry,original,terms)
    : live?null:original;
  if(line&&live&&!line.paidAt&&row.edited_share!==null&&row.edited_date){
   edits?.set(row.id+':'+row.month,{share:row.edited_share,transfer_date:row.edited_date});
   line.share=Math.min(line.total,row.edited_share);
   line.transferDate=row.edited_date;
  }
  const owns=row.owner===user.userId;
  const payer=terms?.payer==='other'?'other':'owner';
  const owes=payer==='other'?owns:!owns;
  let bill=bills.get(row.id);
  if(!bill){
   const other=owns?row.debtor:row.owner;
   const look=appearance.get(row.connection);
   const entry=live?profile?.entries.find(entry=>entry.id===row.entry):undefined;
   const mode=entry?.values.mode;
   const split=terms?.split??(terms?.mode?{mode:terms.mode,portion:terms.portion}:undefined);
   bill={id:row.id,connectionId:row.connection,title:entry?.values.description.slice(0,200)||row.title,
    expenseType:entry?.values.type,expenseMode:mode==='Avulsa'||mode==='Fixa'||mode==='Parcelada'?mode:undefined,person:look?.alias||(other===row.inviter?row.inviter_name:row.invitee_name),color:look?.color||(!owns?row.other_color??undefined:undefined),currency:row.currency,owes,connectionPayer:payer,split,
    state:row.state,ownEntryId:owns?row.entry:null,ownProfileId:owns?row.profile:null,createdAt:row.created_at,lines:[]};
   bills.set(row.id,bill);
  }
  if(line&&(row.state!=='cancelled'||line.paidAt))bill.lines.push(line);
  if(line&&live){
   const covered=coveredDueMonths.get(key)??new Set<string>();
   covered.add(line.month);
   coveredDueMonths.set(key,covered);
  }
 }
 const current=monthIndex(currentMonth())!;
 const selected=monthIndex(sharedMonth(month)??currentMonth())!;
 const selectedYear=selected-selected%12;
 for(const [key,{row,profile,original,terms}] of activeSchedules){
  const bill=bills.get(row.id)!;
  if(bill.expenseMode!=='Fixa'||terms?.recurs===false)continue;
  const first=monthIndex(row.month)!;
  const anchor=terms?.startMonth;
  const start=terms?.recurs===true?Number.NEGATIVE_INFINITY:LEGACY_FIXED_PROJECTION_START;
  const entry=profile.entries.find(entry=>entry.id===row.entry)!;
  const offset=anchor==null?0:(monthIndex(entry.values.date)??anchor)-anchor;
  const months=storedMonths.get(row.id)!;
  // Include the year displayed by the spending chart and nearby transfer dates.
  const dueMonths=new Set(Array.from({length:49},(_,index)=>current-36+index));
  for(let delta=-1;delta<=12;delta++)dueMonths.add(selectedYear+delta);
  for(const dueMonth of dueMonths){
   const sourceIndex=dueMonth-offset;
   if(sourceIndex<first||dueMonth<start)continue;
   const sourceMonth=monthString(sourceIndex);
   if(months.has(sourceMonth)||!sharedMonth(sourceMonth)||coveredDueMonths.get(key)?.has(monthString(dueMonth)))continue;
   const line=projectSharedLine(profile,row.entry,original,terms,sourceMonth);
   if(!line)continue;
   projected?.add(row.id+':'+sourceMonth);
   bill.lines.push(line);
  }
  bill.lines.sort((a,b)=>(a.sourceMonth??a.month).localeCompare(b.sourceMonth??b.month));
 }
 const notices=await db.prepare('SELECT id,kind,title FROM finance_shared_notices WHERE recipient=? ORDER BY id DESC LIMIT 100')
  .bind(user.userId).all<SharedNotice>();
 return {notices:notices.results,connections:connections.results.map(row=>{
  const incoming=row.inviter!==user.userId;
  const look=appearance.get(row.id);
  return {id:row.id,name:look?.alias||(incoming?row.inviter_name:row.invitee_name||row.invited_email),
   email:incoming?row.inviter_email:row.invited_email,alias:look?.alias??'',color:look?.color??'',state:row.state,incoming};
 }),bills:[...bills.values()]};
}

export async function saveSharedWorkspace(db:D1Database,actor:string,revision:number,state:Workspace,updatedAt:string){
 await initializeShared(db);
 await initializeOwnerLinks(db);
 const payload=JSON.stringify(state);
 if(revision===0){
  return db.prepare(`INSERT INTO finance_workspaces (user_id,revision,payload,updated_at)
   SELECT ?,1,?,? WHERE NOT EXISTS(SELECT 1 FROM finance_owner_link WHERE legacy_id=?) ON CONFLICT DO NOTHING RETURNING revision`).bind(actor,payload,updatedAt,actor).first<{revision:number}>();
 }
 const before=await db.prepare('SELECT payload FROM finance_workspaces WHERE user_id=? AND revision=?')
  .bind(actor,revision).first<{payload:string}>();
 if(!before)return null;
 for(const profile of validateWorkspace(JSON.parse(before.payload)).profiles){
  const updated=state.profiles.find(p=>p.id===profile.id);
  if(!updated)continue;
  const remainingPeople=new Set(updated.people.map(person=>person.id));
  const protectedIds=registeredExpenseIds({...profile,people:profile.people.filter(person=>remainingPeople.has(person.id))});
  const remainingEntries=new Set(updated.entries.map(entry=>entry.id));
  if([...protectedIds].some(id=>!remainingEntries.has(id)))throw Error('Existem despesas vinculadas a pessoas. Use a lixeira da linha para remover uma despesa.');
 }
 // Test the current links and workspace revision in the same statement as the write.
 const row=await db.prepare(`UPDATE finance_workspaces SET revision=revision+1,payload=?,updated_at=?
  WHERE user_id=? AND revision=? AND NOT EXISTS(SELECT 1 FROM finance_owner_link WHERE legacy_id=?) AND NOT EXISTS(
   SELECT 1 FROM finance_shared_bills b
   JOIN json_each(finance_workspaces.payload,'$.profiles') old ON json_extract(old.value,'$.id')=b.profile
   JOIN json_each(old.value,'$.entries') entry ON json_extract(entry.value,'$.id')=b.entry
   WHERE b.owner=? AND b.state IN ('pending','accepted')
    AND NOT EXISTS(SELECT 1 FROM finance_deleted_connections d WHERE d.connection=b.connection)
    AND NOT EXISTS(SELECT 1 FROM json_each(?,'$.profiles') p JOIN json_each(p.value,'$.entries') e
     WHERE json_extract(p.value,'$.id')=b.profile AND json_extract(e.value,'$.id')=b.entry)
  ) RETURNING revision`).bind(payload,updatedAt,actor,revision,actor,actor,payload).first<{revision:number}>();
 if(row)return row;
 const unchanged=await db.prepare('SELECT revision FROM finance_workspaces WHERE user_id=?').bind(actor).first<{revision:number}>();
 if(unchanged?.revision===revision)throw Error('Existem despesas compartilhadas nesta seleção. Use a lixeira da linha para removê-las.');
 return null;
}

function field(input:Record<string,unknown>,key:string,max=100){
 const value=input[key];
 if(typeof value!=='string'||value.length>max)throw Error('Confira os campos informados.');
 return value;
}
const conflict='Não foi possível aplicar esta ação. Atualize a lista e confira o status.';

function connectionPayer(value:unknown):ConnectionPayer{
 if(value==='owner'||value==='other')return value;
 throw Error('Escolha quem paga a despesa original.');
}
export async function writeShared(db:D1Database,user:SharedIdentity,input:Record<string,unknown>){
 const now=new Date().toISOString();
 const action=input.action,actor=user.userId;
 const id=action==='invite'||action==='share'||action==='deleteExpense'?'':field(input,'id');
 const name=user.displayName.trim().slice(0,80)||'Usuário VR';
 if(action==='invite'){
  if(!user.email)throw Error('Use a sessão web com e-mail verificado para enviar convites.');
  const from=inviteEmail(user.email),to=inviteEmail(input.email);
  if(from===to)throw Error('Informe o e-mail de outra pessoa.');
  const appearance=connectionAppearance(input),inviteId=crypto.randomUUID();
  const create=db.prepare(`INSERT INTO finance_share_connections
   (id,inviter,inviter_email,inviter_name,invited_email,state,created_at,updated_at)
   SELECT ?,?,?,?,?,'pending',?,?
   WHERE (SELECT COUNT(*) FROM finance_share_connections WHERE inviter=? AND state='pending')<20
    AND NOT EXISTS (SELECT 1 FROM finance_share_connections WHERE state IN ('pending','accepted')
     AND ((inviter=? AND invited_email=?) OR (inviter_email=? AND invited_email=?)))
   ON CONFLICT DO NOTHING RETURNING id`).bind(inviteId,actor,from,name,to,now,now,actor,actor,to,to,from);
  const preference=db.prepare(`INSERT INTO finance_share_appearance(connection,user_id,alias,color)
   SELECT id,?,?,? FROM finance_share_connections WHERE id=? AND inviter=?`)
   .bind(actor,appearance.alias,appearance.color,inviteId,actor);
  const [result]=await db.batch([create,preference]);
  if(!result.results.length)throw Error('Já existe um convite ou conexão com esse e-mail, ou você atingiu o limite de convites pendentes.');
  return;
 }
 if(action==='editConnection'){
  const appearance=connectionAppearance(input);
  const result=await db.prepare(`INSERT INTO finance_share_appearance(connection,user_id,alias,color)
   SELECT id,?,?,? FROM finance_share_connections WHERE id=? AND
   ((state='accepted' AND (inviter=? OR invitee=?)) OR (state='pending' AND inviter=?))
   ON CONFLICT(connection,user_id) DO UPDATE SET alias=excluded.alias,color=excluded.color RETURNING connection`)
   .bind(actor,appearance.alias,appearance.color,id,actor,actor,actor).first();
  if(!result)throw Error(conflict);
  return;
 }
 if(action==='acceptInvite'||action==='declineInvite'){
  if(!user.email)throw Error('Entre com o e-mail convidado para responder.');
  const email=inviteEmail(user.email),state=action==='acceptInvite'?'accepted':'declined';
  const result=await db.prepare(`UPDATE OR IGNORE finance_share_connections SET state=?,invitee=?,invitee_name=?,updated_at=?
   WHERE id=? AND invited_email=? AND inviter<>? AND state='pending' RETURNING id`).bind(state,actor,name,now,id,email,actor).first();
  if(!result)throw Error(conflict);
  return;
 }
 if(action==='endConnection'){
  const close=db.prepare(`UPDATE finance_share_connections SET state='ended',updated_at=?
   WHERE id=? AND ((state='pending' AND inviter=?) OR (state='accepted' AND (inviter=? OR invitee=?))) RETURNING id`)
   .bind(now,id,actor,actor,actor);
  const closeDrafts=db.prepare(`UPDATE finance_shared_bills SET state='cancelled',updated_at=?
   WHERE connection=? AND state='pending' AND EXISTS (SELECT 1 FROM finance_share_connections
    WHERE id=? AND state='ended' AND (inviter=? OR invitee=?))`).bind(now,id,id,actor,actor);
  const [result]=await db.batch([close,closeDrafts]);
  if(!result.results.length)throw Error(conflict);
  return;
 }
 if(action==='deleteConnection'){
  const found=await db.prepare(`SELECT revision,payload FROM finance_workspaces WHERE user_id=?`).bind(actor).first<WorkspaceRow>();
  const state=found?validateWorkspace(JSON.parse(found.payload)):null;
  const candidates=await db.prepare(`SELECT b.id,b.profile,b.entry,NOT EXISTS(
    SELECT 1 FROM finance_shared_bills other WHERE other.owner=b.owner AND other.profile=b.profile
     AND other.entry=b.entry AND other.connection<>b.connection AND other.state IN ('pending','accepted')
     AND NOT EXISTS(SELECT 1 FROM finance_deleted_connections d WHERE d.connection=other.connection)
   ) AS exclusive FROM finance_shared_bills b
   WHERE b.connection=? AND b.owner=? AND b.state IN ('pending','accepted')
   `).bind(id,actor).all<{id:string;profile:string;entry:string;exclusive:number}>();
  const billIds=candidates.results.map(row=>row.id);
  const removed:{profile:string;entry:string}[]=[];
  const next=state&&{...state,profiles:state.profiles.map(p=>{
   const registered=registeredExpenseIds(p);
   const ids=new Set(candidates.results.filter(row=>row.profile===p.id&&row.exclusive&&!registered.has(row.entry)).map(row=>row.entry));
   for(const entry of ids)removed.push({profile:p.id,entry});
   return removeExpenseEntries(p,ids);
  })};
  const requestId=crypto.randomUUID();
  const hide=db.prepare(`INSERT INTO finance_deleted_connections(connection,request_id)
   SELECT id,? FROM finance_share_connections WHERE id=?
   AND state='accepted' AND (inviter=? OR invitee=?)
   AND COALESCE((SELECT revision FROM finance_workspaces WHERE user_id=?),0)=?
   AND NOT EXISTS(SELECT 1 FROM finance_shared_bills WHERE owner=? AND connection=? AND state IN ('pending','accepted')
    AND id NOT IN (SELECT value FROM json_each(?)))
   AND NOT EXISTS(SELECT 1 FROM finance_shared_bills b JOIN json_each(?) r
    ON b.profile=json_extract(r.value,'$.profile') AND b.entry=json_extract(r.value,'$.entry')
    WHERE b.owner=? AND b.connection<>? AND b.state IN ('pending','accepted')
     AND NOT EXISTS(SELECT 1 FROM finance_deleted_connections d WHERE d.connection=b.connection))
   ON CONFLICT DO NOTHING RETURNING connection`).bind(requestId,id,actor,actor,actor,found?.revision??0,actor,id,JSON.stringify(billIds),JSON.stringify(removed),actor,id);
  const close=db.prepare(`UPDATE finance_share_connections SET state='ended',updated_at=? WHERE id=?
   AND EXISTS(SELECT 1 FROM finance_deleted_connections WHERE connection=? AND request_id=?)`).bind(now,id,id,requestId);
  const statements=[hide,close];
  if(found&&next&&next.profiles.some((p,i)=>p!==state!.profiles[i])){
   statements.push(db.prepare(`UPDATE finance_workspaces SET revision=revision+1,payload=?,updated_at=?
    WHERE user_id=? AND revision=? AND EXISTS(SELECT 1 FROM finance_deleted_connections WHERE connection=? AND request_id=?)`)
    .bind(JSON.stringify(next),now,actor,found.revision,id,requestId));
  }
  const [closed]=await db.batch(statements);
  if(!closed.results.length)throw Error(conflict);
  return;
 }

 if(action==='deleteExpense'){
  const profileId=field(input,'profileId');
  const entryId=field(input,'entryId');
  await initializeOwnerLinks(db);
  const found=await db.prepare('SELECT revision,payload FROM finance_workspaces WHERE user_id=?').bind(actor).first<WorkspaceRow>();
  if(!found)throw Error(conflict);
  const workspace=validateWorkspace(JSON.parse(found.payload));
  const profile=workspace.profiles.find(item=>item.id===profileId);
  if(!profile?.entries.some(entry=>entry.id===entryId&&entry.kind==='expense'))throw Error('Despesa não encontrada.');
  const updated=removeExpenseEntries(profile,new Set([entryId]));
  const payload=JSON.stringify({...workspace,profiles:workspace.profiles.map(item=>item.id===profileId?updated:item)});
  const save=db.prepare(`UPDATE finance_workspaces SET revision=revision+1,payload=?,updated_at=?
   WHERE user_id=? AND revision=? AND NOT EXISTS(SELECT 1 FROM finance_owner_link WHERE legacy_id=?)
   RETURNING revision`).bind(payload,now,actor,found.revision,actor);
  const close=db.prepare(`UPDATE finance_shared_bills SET state='cancelled',updated_at=?
   WHERE changes()=1 AND owner=? AND profile=? AND entry=? AND state IN ('pending','accepted')`)
   .bind(now,actor,profileId,entryId);
  const [result]=await db.batch([save,close]);
  if(!result.results.length)throw Error(conflict);
  return;
 }
 if(action==='share'){
  const link=field(input,'connectionId'),profileId=field(input,'profileId'),entryId=field(input,'entryId');
  const privateData=await db.prepare('SELECT revision,payload FROM finance_workspaces WHERE user_id=?').bind(actor).first<{revision:number;payload:string}>();
  if(!privateData)throw Error('Salve o perfil antes de compartilhar.');
  const p=validateWorkspace(JSON.parse(privateData.payload)).profiles.find(profile=>profile.id===profileId);
  if(!p)throw Error('Perfil não encontrado.');
  const leadDays=input.leadDays;
  if((typeof leadDays!=='number'&&typeof leadDays!=='string')||!/^\d{1,2}$/.test(String(leadDays)))throw Error('Informe os dias de antecedência.');
  const payer=connectionPayer(input.payer??'owner');
  const fixed=p.entries.find(entry=>entry.id===entryId)?.values.mode==='Fixa';
  const recurs=fixed&&input.recurs===true;
  const proposal=buildSharedSchedule(p,entryId,field(input,'first',7),field(input,'last',7),field(input,'mode',10) as SplitMode,field(input,'portion',32),Number(leadDays));
  const sharedId=crypto.randomUUID();
  const first=proposal.lines[0].month,last=proposal.lines.at(-1)!.month;
  const create=db.prepare(`INSERT INTO finance_shared_bills (id,connection,owner,debtor,profile,entry,title,currency,state,created_at,updated_at)
   SELECT ?,id,?,CASE WHEN inviter=? THEN invitee ELSE inviter END,?,?,?,?,'accepted',?,?
   FROM finance_share_connections WHERE id=? AND state='accepted' AND (inviter=? OR invitee=?)
   AND EXISTS(SELECT 1 FROM finance_workspaces WHERE user_id=? AND revision=?)
   AND NOT EXISTS(SELECT 1 FROM finance_shared_bills b JOIN finance_shared_installments i ON i.bill=b.id
    WHERE b.owner=? AND b.profile=? AND b.entry=? AND b.state IN ('pending','accepted') AND i.month BETWEEN ? AND ?
     AND NOT EXISTS(SELECT 1 FROM finance_deleted_connections d WHERE d.connection=b.connection))
   AND NOT EXISTS(SELECT 1 FROM finance_shared_bills b JOIN finance_shared_terms t ON t.bill=b.id
     WHERE b.owner=? AND b.profile=? AND b.entry=? AND b.state IN ('pending','accepted')
     AND json_extract(t.terms,'$.recurs')=1
     AND NOT EXISTS(SELECT 1 FROM finance_deleted_connections d WHERE d.connection=b.connection)
     AND (?=1 OR EXISTS(SELECT 1 FROM finance_shared_installments i WHERE i.bill=b.id AND i.month<=?)))
   RETURNING id`)
   .bind(sharedId,actor,actor,profileId,entryId,proposal.title,proposal.currency,now,now,link,actor,actor,actor,privateData.revision,actor,profileId,entryId,first,last,actor,profileId,entryId,Number(recurs),last);
  const lines=proposal.lines.map(line=>db.prepare(`INSERT INTO finance_shared_installments (bill,month,bill_day,transfer_date,total,share)
   SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM finance_shared_bills WHERE id=?)`)
   .bind(sharedId,line.month,line.billDay,line.transferDate,line.total,line.share,sharedId));
  const terms=db.prepare(`INSERT INTO finance_shared_terms (bill,terms)
   SELECT id,? FROM finance_shared_bills WHERE id=?`).bind(JSON.stringify({...proposal.terms,payer,...(fixed?{recurs}:{})}),sharedId);
  const [created]=await db.batch([create,terms,...lines]);
  if(!created.results.length)throw Error('A conexão precisa estar ativa. Atualize o perfil e confira se a despesa já foi compartilhada nesse período.');
  return;
 }
 if(action==='editSplit'||action==='editPayer'){
  const changesSplit=action==='editSplit';
  const split=changesSplit?parseSharedSplit(field(input,'mode',10),field(input,'portion',32)):null;
  const previousMode=changesSplit?field(input,'previousMode',10):'';
  const previousPortion=changesSplit?input.previousPortion:0;
  if(!Number.isSafeInteger(previousPortion)||Number(previousPortion)<0)throw Error(conflict);
  const payer=input.payer===undefined?null:connectionPayer(input.payer);
  const previousPayer=payer?connectionPayer(input.previousPayer):null;
  const changesPayer=payer!==null&&payer!==previousPayer;
  if(!changesSplit&&!changesPayer)return;
  const patch=JSON.stringify({...changesSplit&&{split},...changesPayer&&{payer}});
  const update=db.prepare(`INSERT INTO finance_shared_terms(bill,terms)
   SELECT b.id,? FROM finance_shared_bills b JOIN finance_share_connections c ON c.id=b.connection
   LEFT JOIN finance_shared_terms t ON t.bill=b.id
   WHERE b.id=? AND b.owner=? AND b.state='accepted' AND c.state='accepted'
    AND NOT EXISTS(SELECT 1 FROM finance_deleted_connections d WHERE d.connection=b.connection)
    AND (?=0 OR (
     COALESCE(json_extract(t.terms,'$.split.mode'),json_extract(t.terms,'$.mode'),'')=?
     AND COALESCE(json_extract(t.terms,'$.split.portion'),json_extract(t.terms,'$.portion'),0)=?
    ))
    AND (? IS NULL OR COALESCE(json_extract(t.terms,'$.payer'),'owner')=?)
    AND (?=0 OR NOT EXISTS(SELECT 1 FROM finance_shared_installments i WHERE i.bill=b.id AND i.paid_at IS NOT NULL))
   ON CONFLICT(bill) DO UPDATE SET terms=json_patch(terms,excluded.terms) RETURNING bill`)
   .bind(patch,id,actor,Number(changesSplit),previousMode,previousPortion,previousPayer,previousPayer,Number(changesPayer));
  const notify=db.prepare(`INSERT INTO finance_shared_notices(recipient,kind,title)
   SELECT debtor,'edited',title FROM finance_shared_bills WHERE id=? AND changes()=1`).bind(id);
  const [result]=await db.batch([update,notify]);
  if(!result.results.length)throw Error(changesPayer
   ?'Só quem compartilhou pode trocar quem paga, antes de registrar qualquer pagamento. Confira os dados atuais.'
   :'Somente quem compartilhou pode alterar a divisão de uma despesa ativa. Confira os dados atuais.');
  return;
 }
 if(action==='acceptBill'||action==='declineBill'||action==='cancelBill'){
  const cancel=action==='cancelBill';
  const state=action==='acceptBill'?'accepted':cancel?'cancelled':'declined';
  const active=action==='acceptBill'?" AND EXISTS (SELECT 1 FROM finance_share_connections WHERE id=connection AND state='accepted')":'';
  const result=await db.prepare(`UPDATE finance_shared_bills SET state=?,updated_at=?
   WHERE id=? AND state='pending' AND ${cancel?'owner':'debtor'}=?${active} RETURNING id`).bind(state,now,id,actor).first();
  if(!result)throw Error(conflict);
  return;
 }
 if(action==='markPaid'||action==='editLine'){
  const month=field(input,'month',7);
  const versions=new Map<string,number>();
  const edits=new Map<string,EditRow>();
  const projected=new Set<string>();
  const current=await readShared(db,user,{month:sharedMonth(input.viewMonth)??month,versions,edits,projected});
  const paying=action==='markPaid';
  const bill=current.bills.find(item=>item.id===id&&(!paying||item.owes)&&item.state==='accepted');
  const line=bill?.lines.find(item=>(item.sourceMonth??item.month)===month);
  if(!bill||!line)throw Error(conflict);
  if(!paying&&bill.ownEntryId===null)throw Error('Somente quem compartilhou pode editar esta parte.');
  if(line.paidAt){if(paying)return;throw Error('Esta parcela já foi marcada como paga.');}
  if(input.version!==sharedPaymentVersion(bill,line))throw Error('O valor, o vencimento ou o responsável pelo pagamento mudou. Confira a despesa novamente.');
  const owner=await db.prepare('SELECT owner FROM finance_shared_bills WHERE id=? AND (owner=? OR debtor=?)')
   .bind(id,actor,actor).first<{owner:string}>();
  const revision=owner&&versions.get(owner.owner);
  if(!owner||revision===undefined)throw Error(conflict);
  const previous=edits.get(id+':'+month);
  const editGuard=`AND ((? IS NULL AND NOT EXISTS(SELECT 1 FROM finance_shared_edits WHERE bill=? AND month=?))
   OR EXISTS(SELECT 1 FROM finance_shared_edits WHERE bill=? AND month=? AND share=? AND transfer_date=?))
   AND COALESCE((SELECT json_extract(terms,'$.payer') FROM finance_shared_terms WHERE bill=?),'owner')=?
   AND COALESCE((SELECT COALESCE(json_extract(terms,'$.split.mode'),json_extract(terms,'$.mode')) FROM finance_shared_terms WHERE bill=?),'')=?
   AND COALESCE((SELECT COALESCE(json_extract(terms,'$.split.portion'),json_extract(terms,'$.portion')) FROM finance_shared_terms WHERE bill=?),0)=?`;
  const editBindings=[previous?.share??null,id,month,id,month,previous?.share??null,previous?.transfer_date??null,id,bill.connectionPayer??'owner',id,bill.split?.mode??'',id,bill.split?.portion??0];
  const materialize=projected.has(id+':'+month)?[db.prepare(`INSERT INTO finance_shared_installments
   (bill,month,bill_day,transfer_date,total,share)
   SELECT b.id,?,?,?,?,? FROM finance_shared_bills b
   WHERE b.id=? AND b.state='accepted' AND (b.owner=? OR b.debtor=?)
    AND EXISTS(SELECT 1 FROM finance_share_connections c WHERE c.id=b.connection AND c.state='accepted')
    AND NOT EXISTS(SELECT 1 FROM finance_deleted_connections d WHERE d.connection=b.connection)
    AND EXISTS(SELECT 1 FROM finance_workspaces WHERE user_id=? AND revision=?) ${editGuard}
   ON CONFLICT DO NOTHING`).bind(month,line.billDay,line.transferDate,line.total,line.share,
    id,actor,actor,owner.owner,revision,...editBindings)]:[];
  if(!paying){
   const share=parseMoney(field(input,'share',32));
   const date=field(input,'date',10);
   if(share===null||share<1||share>line.total||!date||isoDate(date)!==date)throw Error('Informe uma data válida e um valor entre zero e o total da despesa.');
   if(share===line.share&&date===line.transferDate)return;
   const update=db.prepare(`INSERT INTO finance_shared_edits (bill,month,share,transfer_date)
    SELECT i.bill,i.month,?,? FROM finance_shared_installments i JOIN finance_shared_bills b ON b.id=i.bill
    WHERE i.bill=? AND i.month=? AND i.paid_at IS NULL AND b.state='accepted' AND b.owner=?
     AND EXISTS(SELECT 1 FROM finance_share_connections c WHERE c.id=b.connection AND c.state='accepted')
     AND NOT EXISTS(SELECT 1 FROM finance_deleted_connections d WHERE d.connection=b.connection)
     AND EXISTS(SELECT 1 FROM finance_workspaces WHERE user_id=? AND revision=?) ${editGuard}
    ON CONFLICT(bill,month) DO UPDATE SET share=excluded.share,transfer_date=excluded.transfer_date RETURNING bill`)
    .bind(share,date,id,month,actor,owner.owner,revision,...editBindings);
   const notify=db.prepare(`INSERT INTO finance_shared_notices(recipient,kind,title)
    SELECT CASE WHEN owner=? THEN debtor ELSE owner END,'edited',? FROM finance_shared_bills
    WHERE id=? AND changes()=1`).bind(actor,bill.title,id);
   const results=await db.batch([...materialize,update,notify]);
   if(!results[materialize.length].results.length)throw Error(conflict);
   return;
  }
  const mark=db.prepare(`UPDATE finance_shared_installments SET paid_at=?
   WHERE bill=? AND month=? AND paid_at IS NULL
   AND EXISTS (SELECT 1 FROM finance_shared_bills b WHERE id=? AND (CASE WHEN ?='other' THEN b.owner ELSE b.debtor END)=? AND state='accepted'
    AND NOT EXISTS(SELECT 1 FROM finance_deleted_connections d WHERE d.connection=b.connection))
   AND EXISTS(SELECT 1 FROM finance_workspaces WHERE user_id=? AND revision=?) ${editGuard}
   RETURNING bill`).bind(now,id,month,id,bill.connectionPayer??'owner',actor,owner.owner,revision,...editBindings);
  const snapshot=db.prepare(`INSERT INTO finance_shared_receipts(bill,month,snapshot)
   SELECT bill,month,? FROM finance_shared_installments WHERE bill=? AND month=? AND paid_at=?
   ON CONFLICT DO NOTHING`).bind(JSON.stringify(line),id,month,now);
  const marked=(await db.batch([...materialize,mark,snapshot]))[materialize.length];
  if(!marked.results.length){
   const latest=await readShared(db,user,{month:sharedMonth(input.viewMonth)??month});
   if(!latest.bills.find(item=>item.id===id&&item.owes)?.lines.find(item=>(item.sourceMonth??item.month)===month&&item.paidAt))throw Error(conflict);
  }
  return;
 }
 throw Error('Ação desconhecida.');
}
