import type {AccessDB} from './account-access.ts';
export const REPORT_LIMIT=10;
export interface AssistantReport {id:string;question:string;answer:string;createdAt:string;version:string;state:string}
export function reportText(raw:unknown){
 if(!raw||typeof raw!=='object')throw Error('Relato inválido.');
 const value=raw as Record<string,unknown>;
 const field=(key:string,max:number)=>{const s=value[key];if(typeof s!=='string'||!s.trim()||s.length>max)throw Error('Confira '+key+'.');return s.trim();};
 return {id:field('id',80),question:field('question',5000),answer:field('answer',5000),version:field('version',40)};
}
export async function initializeReports(db:AccessDB){
 await db.prepare(`CREATE TABLE IF NOT EXISTS finance_assistant_reports (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,question TEXT NOT NULL,answer TEXT NOT NULL,version TEXT NOT NULL,created_at TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'open')`).run();
 await db.prepare(`CREATE TABLE IF NOT EXISTS finance_assistant_dispatch (token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,packet TEXT NOT NULL,expires_at INTEGER NOT NULL,state TEXT NOT NULL DEFAULT 'pending')`).run();
}
export async function ticketHash(ticket:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ticket))),x=>x.toString(16).padStart(2,'0')).join('');}
