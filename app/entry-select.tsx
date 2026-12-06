'use client';
import {ChevronsUpDown} from 'lucide-react';
import {type Profile} from '../lib/finance';
import {entryOptions,type EntryChoiceColumn} from '../lib/entry-options';

const labels:Record<EntryChoiceColumn,string>={type:'Tipo do gasto',mode:'Modalidade',currency:'Moeda',category:'Categoria de compartilhamento',cardId:'Cartão',accountId:'Conta'};

export function EntrySelect({profile,column,value,onChange,onPersonalize,disabled,wrapLabel=false}:{
 profile:Profile;column:EntryChoiceColumn;value:string;onChange:(value:string)=>void;onPersonalize?:()=>void;disabled?:boolean;wrapLabel?:boolean;
}){
 const options=entryOptions(profile,column,value);
 const select=<select disabled={disabled} aria-label={labels[column]} value={value}
  onChange={event=>event.target.value==='__personalizar'?onPersonalize?.():onChange(event.target.value)}>
  {options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
  {column==='type'&&onPersonalize&&<option value="__personalizar">Personalizar</option>}
 </select>;
 if(!wrapLabel)return select;
 return <span className="entry-select-wrap">
  <span aria-hidden="true">{options.find(option=>option.value===value)?.label}</span>
  <ChevronsUpDown aria-hidden="true" size={13}/>
  {select}
 </span>;
}
