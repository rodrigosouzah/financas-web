type ProviderLimit = 'quota'|'rate';

async function providerLimit(response:Response):Promise<ProviderLimit>{
 const body=await response.json().catch(()=>null) as {error?:{code?:string;type?:string}}|null;
 return body?.error?.code==='insufficient_quota'||body?.error?.type==='insufficient_quota'?'quota':'rate';
}

function retryDelay(response:Response, attempt:number){
 const after=response.headers.get('Retry-After');
 const seconds=after===null?NaN:Number(after);
 const limit=Number.isFinite(seconds)?seconds*1000:after?Date.parse(after)-Date.now():NaN;
 return Math.max(1000*2**attempt,Number.isFinite(limit)?limit:0);
}

export async function requestAssistant(init:RequestInit){
 for(let attempt=0;;attempt++){
  const response=await fetch('https://api.openai.com/v1/responses',init);
  if(response.status!==429)return {response};
  const limit=await providerLimit(response);
  if(limit==='quota')return {response,limit};
  const delay=retryDelay(response,attempt);
  if(attempt>=2||delay>4000)return {response,limit};
  await new Promise(resolve=>setTimeout(resolve,delay));
  init.signal?.throwIfAborted();
 }
}
