import {validateWorkspace,type Workspace} from './finance.ts';

export const OWNER_EMAIL='rodrigosouzah'+'@hotmail.com';

export function combineOwnerWorkspaces(canonical:Workspace,legacy:Workspace){
 // The original login was the active workspace. Keep its IDs and selection.
 const profiles=[...legacy.profiles];
 const used=new Set(profiles.map(profile=>profile.id));
 for(const profile of canonical.profiles){
  const existing=legacy.profiles.find(item=>item.id===profile.id);
  if(existing&&JSON.stringify(existing)===JSON.stringify(profile))continue;
  if(!existing){profiles.push(profile);used.add(profile.id);continue;}
  let id:string;
  do{id=crypto.randomUUID();}while(used.has(id));
  used.add(id);
  profiles.push({...profile,id,name:profile.name.slice(0,68)+' (e-mail)'});
 }
 return validateWorkspace({
  schemaVersion:1,profiles,
  activeId:legacy.activeId??canonical.activeId??profiles[0]?.id??null
 });
}

type Snapshot={revision:number;payload:string};

const linkTable='CREATE TABLE IF NOT EXISTS finance_owner_link (legacy_id TEXT PRIMARY KEY, canonical_id TEXT NOT NULL, operation TEXT NOT NULL)';
const backupTable='CREATE TABLE IF NOT EXISTS finance_owner_merge_backup (operation TEXT NOT NULL, user_id TEXT NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL, updated_at TEXT, PRIMARY KEY(operation,user_id))';
export async function initializeOwnerLinks(db:Pick<D1Database,'prepare'>){
 await db.prepare(linkTable).run();
}

export async function unifyOwner(db:Pick<D1Database,'prepare'|'batch'>,canonical:string,legacy:string){
 if(canonical===legacy)return true;
 await initializeOwnerLinks(db);
 await db.prepare(backupTable).run();
 const linked=()=>db.prepare('SELECT canonical_id FROM finance_owner_link WHERE legacy_id=? AND canonical_id=?')
  .bind(legacy,canonical).first<{canonical_id:string}>();
 if(await linked())return true;

 // Require the already-approved legacy Superuser with the owner's recorded email.
 const authorized=await db.prepare(`SELECT a.user_id FROM finance_access a
  JOIN finance_roles r ON r.user_id=a.user_id AND r.role='superuser'
  WHERE a.user_id=? AND a.status='approved' AND lower(trim(a.email))=?`)
  .bind(legacy,OWNER_EMAIL).first();
 if(!authorized)return false;

 for(let attempt=0;attempt<3;attempt++){
  const read=(id:string)=>db.prepare('SELECT revision,payload FROM finance_workspaces WHERE user_id=?').bind(id).first<Snapshot>();
  const [current,original]=await Promise.all([read(canonical),read(legacy)]);
  if(!current||!original)return !!await linked();
  const result=combineOwnerWorkspaces(validateWorkspace(JSON.parse(current.payload)),validateWorkspace(JSON.parse(original.payload)));
  const payload=JSON.stringify(result);
  if(new TextEncoder().encode(payload).length>2_000_000)throw Error('O perfil combinado excede o limite de armazenamento.');
  const operation=crypto.randomUUID();
  const guard='EXISTS(SELECT 1 FROM finance_owner_link WHERE legacy_id=? AND canonical_id=? AND operation=?)';
  const after=(sql:string,...args:unknown[])=>db.prepare(sql+' AND '+guard).bind(...args,legacy,canonical,operation);
  // A fresh operation marker gates every write. D1 batch is atomic, and a
  // competing workspace write invalidates the revision guard before changes.
  await db.batch([
   db.prepare(`INSERT INTO finance_owner_link(legacy_id,canonical_id,operation)
    SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM finance_workspaces WHERE user_id=? AND revision=?)
    AND EXISTS(SELECT 1 FROM finance_workspaces WHERE user_id=? AND revision=?)
    ON CONFLICT(legacy_id) DO NOTHING`)
    .bind(legacy,canonical,operation,canonical,current.revision,legacy,original.revision),
   after('INSERT INTO finance_owner_merge_backup(operation,user_id,revision,payload,updated_at) SELECT ?,user_id,revision,payload,updated_at FROM finance_workspaces WHERE user_id IN (?,?)',operation,canonical,legacy),
   after('UPDATE finance_workspaces SET payload=?,revision=?,updated_at=? WHERE user_id=?',payload,Math.max(current.revision,original.revision)+1,new Date().toISOString(),canonical),
   after('UPDATE finance_share_connections SET inviter=CASE WHEN inviter=? THEN ? ELSE inviter END, invitee=CASE WHEN invitee=? THEN ? ELSE invitee END WHERE (inviter=? OR invitee=?)',legacy,canonical,legacy,canonical,legacy,legacy),
   after('UPDATE finance_share_appearance SET user_id=? WHERE user_id=?',canonical,legacy),
   after('UPDATE finance_shared_bills SET owner=CASE WHEN owner=? THEN ? ELSE owner END, debtor=CASE WHEN debtor=? THEN ? ELSE debtor END WHERE (owner=? OR debtor=?)',legacy,canonical,legacy,canonical,legacy,legacy),
   after('UPDATE finance_native_devices SET user_id=? WHERE user_id=?',canonical,legacy),
   after('UPDATE finance_assistant_reports SET user_id=? WHERE user_id=?',canonical,legacy),
   after("UPDATE finance_roles SET role='user' WHERE user_id=? AND bootstrap_key IS NULL",legacy),
  ]);
  if(await linked())return true;
 }
 return false;
}
