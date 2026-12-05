import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_MASCOT,effectiveMascotPreferences,setMascotEnabled,validMascot} from '../lib/mascot.ts';
import {newProfile,emptyValues,validateWorkspace} from '../lib/finance.ts';

test('new profiles and legacy enabled profiles start with the mascot disabled without changing stored data',()=>{
 assert.equal(DEFAULT_MASCOT.enabled,false);
 assert.equal(effectiveMascotPreferences(newProfile('New').mascot).enabled,false);
 for(const character of ['rodrigo','victoria'] as const){
  const p=newProfile('Legacy');
  p.mascot={character,enabled:true,animated:false,autonomous:true,extraSassy:true};
  p.entries=[{id:'preserve',kind:'expense',posted:true,values:{...emptyValues(),description:'Synthetic expense',amount:'125,90',date:'05/12/2026'}}];
  const before=JSON.stringify(p);
  const workspace=validateWorkspace({schemaVersion:1,profiles:[p],activeId:p.id});
  const resolved=effectiveMascotPreferences(workspace.profiles[0].mascot);
  assert.equal(resolved.enabled,false);
  assert.equal(resolved.character,character);
  assert.equal(resolved.animated,false);
  assert.equal(resolved.extraSassy,true);
  assert.equal(JSON.stringify(p),before);
  assert.equal(JSON.stringify(workspace.profiles[0]),before);
 }
});

test('explicit settings opt-in survives backup/cloud round-trips and can be turned off again',()=>{
 const p=newProfile('Opt-in');p.mascot={...DEFAULT_MASCOT,character:'victoria'};
 const old=JSON.stringify(p);
 const enabled=setMascotEnabled(effectiveMascotPreferences(p.mascot),true);
 assert.equal(enabled.optInVersion,1);
 assert.equal(effectiveMascotPreferences(enabled).enabled,true);
 assert.equal(JSON.stringify(p),old);
 const restored=validateWorkspace(JSON.parse(JSON.stringify({schemaVersion:1,profiles:[{...p,mascot:enabled}],activeId:p.id})));
 assert.equal(effectiveMascotPreferences(restored.profiles[0].mascot).enabled,true);
 assert.deepEqual(restored.profiles[0].entries,p.entries);
 const disabled=setMascotEnabled(enabled,false);
 assert.equal(effectiveMascotPreferences(disabled).enabled,false);
 assert.equal(effectiveMascotPreferences(enabled).enabled,true);
 assert.equal(disabled.character,'victoria');
});

test('opt-in marker is strict while old backups remain valid',()=>{
 assert.equal(validMascot({...DEFAULT_MASCOT,enabled:true}),true);
 assert.equal(validMascot(setMascotEnabled(DEFAULT_MASCOT,true)),true);
 for(const marker of ['1',true,null,-1,0,2])assert.equal(validMascot({...DEFAULT_MASCOT,optInVersion:marker}),false);
 assert.equal(effectiveMascotPreferences({...DEFAULT_MASCOT,enabled:true,optInVersion:2}).enabled,false);
});
