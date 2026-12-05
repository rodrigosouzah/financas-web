import test from 'node:test';
import assert from 'node:assert/strict';
import {dateEditRange,dateMask,dateMaskValue,editDateMask} from '../lib/date-mask.ts';

function nativeChange(mask:string,next:string,caret:number,type='insertText'){
 const range=dateEditRange(mask,next,caret,type);
 return editDateMask(mask,range.start,range.end,range.input);
}

test('date editing starts with both separators and fills one digit at a time',()=>{
 let mask=dateMask('');
 assert.equal(mask,'__/__/____');
 assert.equal(dateMaskValue(mask),'');
 let caret=0;
 for(const digit of '29022028'){
  const updated=nativeChange(mask,mask.slice(0,caret)+digit+mask.slice(caret),caret+1);
  ({mask,caret}=updated);
 }
 assert.equal(mask,'29/02/2028');
 assert.equal(caret,10);
});

test('date edits overwrite the digit at the caret and delete without moving other digits',()=>{
 const date='12/04/2027';
 assert.deepEqual(nativeChange(date,'132/04/2027',2),{mask:'13/04/2027',caret:3});
 assert.equal(nativeChange(date,'12/094/2027',5).mask,'12/09/2027');
 assert.equal(nativeChange(date,'12/04/20287',10).mask,'12/04/2028');
 assert.equal(nativeChange(date,'12/04/22027',7).mask,date);
 assert.equal(nativeChange(date,'1204/2027',2,'deleteContentBackward').mask,'1_/04/2027');
 assert.equal(nativeChange(date,'1204/2027',2,'deleteContentForward').mask,'12/_4/2027');
 assert.equal(nativeChange(date,'',''.length,'deleteContentBackward').mask,'__/__/____');
 assert.equal(editDateMask(date,0,10,'2028-02-29').mask,'29/02/2028');
 assert.equal(editDateMask(date,3,5,'11').mask,'12/11/2027');
});
