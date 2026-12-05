import {env} from 'cloudflare:workers';
import type {ChatGPTUser} from './chatgpt-auth';
import {resolveSuperuser} from '../lib/assistant-role';
import {initializeShared} from '../lib/shared-store';
import {initializeReports} from '../lib/assistant-reports';
import {OWNER_EMAIL,unifyOwner} from '../lib/unify-owner';

export async function canonicalOwnerIdentity(user:ChatGPTUser):Promise<ChatGPTUser>{
 const legacy=(env as unknown as Record<string,string|undefined>).VR_LEGACY_OWNER_ID;
 if(!legacy||!env.DB)return user;
 const verifiedEmail=user.authProvider==='email'&&user.email.trim().toLowerCase()===OWNER_EMAIL;
 const verifiedLegacy=user.authProvider==='chatgpt'&&user.userId===legacy&&user.email.trim().toLowerCase()===OWNER_EMAIL;
 if(!verifiedEmail&&!verifiedLegacy)return user;

 if(verifiedEmail)await resolveSuperuser(env.DB,user);
 const owner=await env.DB.prepare("SELECT user_id FROM finance_roles WHERE bootstrap_key='initial-owner' AND role='superuser'").first<{user_id:string}>();
 if(!owner||verifiedEmail&&owner.user_id!==user.userId)return user;
 // Read the completed link before running any migration work.
 await initializeShared(env.DB);
 await initializeReports(env.DB);
 const merged=await unifyOwner(env.DB,owner.user_id,legacy);
 return merged?{...user,userId:owner.user_id}:user;
}
