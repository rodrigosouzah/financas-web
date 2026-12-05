import test from 'node:test';
import assert from 'node:assert/strict';
import {DOMParser} from '@xmldom/xmldom';
import {zipSync,strToU8} from 'fflate';
import {readWorkbook,exportExcel,mapImport,detectMapping,parseDelimited} from '../lib/excel.ts';
import {newProfile,emptyValues,HEADERS,monthIndex,type Entry} from '../lib/finance.ts';
class Adapter extends DOMParser{parseFromString(...args:Parameters<DOMParser['parseFromString']>){const doc=super.parseFromString(...args);function walk(node:any){Object.defineProperty(node,'children',{get(){return Array.from(this.childNodes??[]).filter((c:any)=>c.nodeType===1);}});for(const c of Array.from(node.childNodes??[]))walk(c);}walk(doc);return doc;}}
Object.assign(globalThis,{DOMParser:Adapter});
const file=(bytes:Uint8Array)=>new File([bytes as BlobPart],'test.xlsx');
const options=(headers:string[],data:(string|number)[][])=>({headers,data,mapping:detectMapping(headers),format:'comma' as const,kind:'expense' as const,defaultCard:'',defaultAccount:'',defaultCurrency:'EUR' as const,name:'In-memory test'});
test('clipboard handles quotes, semicolons and embedded line breaks',()=>{assert.deepEqual(parseDelimited('Descrição;Valor\n"A; B";10,50\n"Two\nlines";20,00'),[['Descrição','Valor'],['A; B','10,50'],['Two\nlines','20,00']]);assert.throws(()=>parseDelimited('"unterminated'));});
test('actual XLSX round-trip preserves cells, income and confirmed installment history',async()=>{const p=newProfile('Export test');const e:Entry={id:'e',posted:true,kind:'income',values:{...emptyValues(),description:'Special & <text>',date:'01/11/2026',amount:'100,00',mode:'Parcelada',finalDate:'01/12/2026'},legacy:{start:monthIndex('2026-11')!,final:monthIndex('2026-12'),count:3,paid:1,remaining:2,monthly:5000,debt:10000,reference:monthIndex('2026-11')!}};p.entries=[e];const book=await readWorkbook(file(exportExcel(p)));const [head,...data]=book.sheets[0].rows;const mapped=await mapImport(p,options(head.map(String),data));assert.equal(mapped.entries[0].kind,'income');assert.equal(mapped.entries[0].values.description,e.values.description);assert.equal(mapped.entries[0].values.cardId,'');assert.deepEqual(mapped.entries[0].legacy,e.legacy);assert.equal(mapped.entries[0].posted,false);});
test('duplicate transaction rows are retained; duplicate whole import blocked',async()=>{const p=newProfile('Import test');const o=options(HEADERS,[['Same','Mercado','Avulsa',-12.34,'EUR','Individual','0','01/11/2026','','',''],['Same','Mercado','Avulsa',-12.34,'EUR','Individual','0','01/11/2026','','','']]);const result=await mapImport(p,o);assert.equal(result.entries.length,2);assert.notEqual(result.entries[0].id,result.entries[1].id);assert.equal(result.entries[0].values.amount,'12,34');p.imports=[result.info];await assert.rejects(mapImport(p,o),/já foi importada/);});
test('Excel round-trip keeps the custom monthly installment and payment account',async()=>{
 const p=newProfile('Expense export test');
 p.accounts=[{id:'bank',name:'Test bank',currency:'EUR',balance:0,balanceDate:'2026-11-01'}];
 p.entries=[{id:'expense',posted:true,kind:'expense',values:{
  ...emptyValues(),description:'Installment',mode:'Parcelada',amount:'100,00',monthlyInstallment:'33,00',
  date:'12/11/2026',finalDate:'12/01/2027',accountId:'bank'
 }}];
 const {sheets}=await readWorkbook(file(exportExcel(p)));
 const [head,...data]=sheets[0].rows;
 const {entries:[restored]}=await mapImport(p,options(head.map(String),data));
 assert.equal(restored.values.monthlyInstallment,'33,00');
 assert.equal(restored.values.accountId,'bank');
 assert.equal(restored.values.cardId,'');
 assert.equal(restored.legacy,undefined);
});
test('Excel dates, shared text and percent styles read without executing formulas',async()=>{const parts={
 'xl/workbook.xml':'<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Test" r:id="r1"/></sheets></workbook>',
 'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
 'xl/sharedStrings.xml':'<sst><si><t>Test text</t></si></sst>',
 'xl/styles.xml':'<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="9"/></cellXfs></styleSheet>',
 'xl/worksheets/sheet1.xml':'<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="1"><v>46327</v></c><c r="C1" s="2"><v>0.5</v></c><c r="D1"><f>HYPERLINK("bad")</f></c></row></sheetData></worksheet>'};const zip=zipSync(Object.fromEntries(Object.entries(parts).map(([k,v])=>[k,strToU8(v)])));const b=await readWorkbook(file(zip));assert.equal(b.sheets[0].rows[0][0],'Test text');assert.equal(b.sheets[0].rows[0][2],'50%');assert.equal(b.missingFormulas,1);assert.equal(b.sheets[0].rows[0][3],'');assert.match(String(b.sheets[0].rows[0][1]),/^\d{2}\/\d{2}\/\d{4}$/);});
