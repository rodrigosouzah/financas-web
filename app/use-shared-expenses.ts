'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {SharedData} from '../lib/shared-expenses';

type SharedResponse=SharedData&{userId?:string;error?:string};
const EMPTY:SharedData={connections:[],bills:[]};
export function useSharedExpenses(owner:string|undefined,month:string|undefined){
 const [snapshot,setSnapshot]=useState<{owner:string;data:SharedData}>();
 const [error,setError]=useState('');
 const current=useRef(owner);
 const currentMonth=useRef(month);
 const writeVersion=useRef(0);
 current.current=owner;
 currentMonth.current=month;

 const refresh=useCallback(async(signal?:AbortSignal)=>{
  if(!owner)return;
  const version=writeVersion.current;
  try{
   const response=await fetch('/api/shared-expenses'+(month?'?month='+encodeURIComponent(month):''),{cache:'no-store',signal});
   const value=await response.json() as SharedResponse;
   if(current.current!==owner||currentMonth.current!==month||version!==writeVersion.current||signal?.aborted)return;
   if(!response.ok||value.userId!==owner)throw Error(value.error??'Não foi possível carregar as despesas compartilhadas.');
   setSnapshot({owner,data:value});setError('');
  }catch(error){
   if(current.current===owner&&currentMonth.current===month&&version===writeVersion.current&&!signal?.aborted)setError((error as Error).message);
  }
 },[owner,month]);
 useEffect(()=>{
  if(!owner)return;
  const abort=new AbortController();
  const check=()=>{if(!document.hidden)void refresh(abort.signal);};
  const timer=window.setInterval(check,12000);
  window.addEventListener('focus',check);
  document.addEventListener('visibilitychange',check);
  check();
  return()=>{abort.abort();window.clearInterval(timer);window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check);};
 },[owner,refresh]);
 const submit=useCallback(async(input:Record<string,unknown>)=>{
  if(!owner)throw Error('Entre na sua conta.');
  ++writeVersion.current;
  const response=await fetch('/api/shared-expenses',{method:'POST',
   headers:{'Content-Type':'application/json','X-Financas-Owner':owner},body:JSON.stringify({...input,viewMonth:month})});
  const value=await response.json() as SharedResponse;
  if(!response.ok||value.userId!==owner)throw Error(value.error??'Não foi possível salvar.');
  if(current.current===owner){
   ++writeVersion.current;
   if(currentMonth.current===month){setSnapshot({owner,data:value});setError('');}
  }
 },[owner,month]);
 const ready=!!owner&&snapshot?.owner===owner;
 return {data:ready?snapshot.data:EMPTY,ready,error,submit,refresh};
}
