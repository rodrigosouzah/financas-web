'use client';
import {useLayoutEffect,useRef,useState,type InputHTMLAttributes} from 'react';
import {dateEditRange,dateMask,dateMaskValue,editDateMask} from '../lib/date-mask';

type Props=Omit<InputHTMLAttributes<HTMLInputElement>,'value'|'defaultValue'|'type'|'onChange'> & {
 value?:string;
 defaultValue?:string;
 onValueChange?:(value:string)=>void;
};

export function DateInput({value,defaultValue='',onValueChange,required,...props}:Props){
 const [local,setLocal]=useState(defaultValue);
 const [revision,setRevision]=useState(0);
 const ref=useRef<HTMLInputElement>(null);
 const cursor=useRef<number|null>(null);
 const mask=dateMask(value??local);
 const apply=(start:number,end:number,input:string)=>{
  const change=editDateMask(mask,start,end,input);
  cursor.current=change.caret;
  const next=dateMaskValue(change.mask);
  if(value===undefined)setLocal(next);
  onValueChange?.(next);
  setRevision(n=>n+1);
 };
 useLayoutEffect(()=>{
  if(cursor.current!==null){ref.current?.setSelectionRange(cursor.current,cursor.current);cursor.current=null;}
 },[revision,mask]);
 return <input {...props} ref={ref} type="text" inputMode="numeric" autoComplete="off"
  value={mask} required={required}
  pattern={required?'[0-9]{2}/[0-9]{2}/[0-9]{4}':'([0-9]{2}/[0-9]{2}/[0-9]{4}|__/__/____)'}
  title={props.title??'dd/mm/aaaa'}
  onChange={event=>{
   const input=event.currentTarget;
   const operation=dateEditRange(mask,input.value,input.selectionEnd??input.value.length,(event.nativeEvent as InputEvent).inputType??'');
   apply(operation.start,operation.end,operation.input);
  }}
  onPaste={event=>{
   const input=event.clipboardData.getData('text').trim();
   if(!/^[0-9/\-]+$/.test(input))return;
   event.preventDefault();
   const target=event.currentTarget;
   apply(target.selectionStart??0,target.selectionEnd??0,input);
  }}/>;
}
