import type {PlanCommand} from './assistant-plan.ts';
export interface PlanReceipt {
 source?:'local'; userId:string; profileId:string; revision:number; nonce:string; date:string; expiresAt:number; commands:PlanCommand[];
}
const encode = (value:string)=>new TextEncoder().encode(value);
const hex = (bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');

function key(secret:string) {
 return crypto.subtle.importKey('raw',encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
const signedContent = (receipt:PlanReceipt)=>encode('VR-financas:assistant-review:v1:'+JSON.stringify(receipt));
export async function signReceipt(secret:string, receipt:PlanReceipt) {
 return hex(new Uint8Array(await crypto.subtle.sign('HMAC',await key(secret),signedContent(receipt))));
}
export async function verifyReceipt(secret:string, receipt:PlanReceipt, signature:unknown, time=Date.now()) {
 if(typeof signature!=='string'||!/^([a-f0-9]{64})$/.test(signature)||!Number.isSafeInteger(receipt.expiresAt)||receipt.expiresAt<time) return false;
 const bytes=Uint8Array.from(signature.match(/../g)!,x=>parseInt(x,16));
 return crypto.subtle.verify('HMAC',await key(secret),bytes,signedContent(receipt));
}
