import {displayDate,isoDate} from './finance.ts';

const slots=[0,1,3,4,6,7,8,9];
const template='__/__/____';

export function dateMask(value:string){
 const text=displayDate(value).trim();
 if(/^([0-9_]{2}\/){2}[0-9_]{4}$/.test(text))return text;
 const digits=text.replace(/\D/g,'').slice(0,8);
 return [...template].map((c,i)=>c==='/'?c:digits[slots.indexOf(i)]??'_').join('');
}

export function editDateMask(mask:string,start:number,end:number,input:string){
 const chars=[...mask];
 for(const position of slots)if(position>=start&&position<end)chars[position]='_';
 const canonical=isoDate(input);
 const digits=(canonical?displayDate(canonical):input).replace(/\D/g,'');
 const editable=slots.filter(position=>position>=start);
 const written=Math.min(editable.length,digits.length);
 for(let i=0;i<written;i++)chars[editable[i]]=digits[i];
 return {mask:chars.join(''),caret:written?editable[written]??template.length:start};
}

export function dateMaskValue(mask:string){
 return /\d/.test(mask)?mask:'';
}

export function dateEditRange(mask:string,next:string,caret:number,inputType:string){
 // Match the untouched characters to recover the selection from native/IME input.
 let start=0,end=mask.length,insertEnd=next.length;
 const bound=inputType.startsWith('delete')?caret:Math.max(0,caret-1);
 while(start<Math.min(end,insertEnd,bound)&&mask[start]===next[start])start++;
 while(end>start&&insertEnd>Math.max(caret,start)&&mask[end-1]===next[insertEnd-1]){end--;insertEnd--;}
 if(start===end&&inputType.startsWith('delete')){
  const slot=inputType.endsWith('Backward')?slots.filter(i=>i<start).at(-1):slots.find(i=>i>=start);
  if(slot!==undefined){start=slot;end=slot+1;}
 }
 if(inputType.startsWith('delete')&&mask.slice(start,end)==='/'){
  const slot=inputType.endsWith('Backward')?slots.filter(i=>i<start).at(-1):slots.find(i=>i>=end);
  if(slot!==undefined){start=slot;end=slot+1;}
 }
 return {start,end,input:inputType.startsWith('delete')?'':next.slice(Math.min(start,insertEnd),insertEnd)};
}
