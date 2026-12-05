import test from 'node:test';
import assert from 'node:assert/strict';
import {newProfile, validateWorkspace} from '../lib/finance.ts';
import {parseCryptoQuantity, portfolioValue, pricesPerAsset, type CryptoPurchase} from '../lib/crypto-portfolio.ts';

const sample: CryptoPurchase = {
 id: 'one', marketId: '00000000-0000-0000-0000-000000000001', name: 'Example Coin', symbol: 'EX1',
 date: '2026-03-05', quantity: '0.001', paid: 2500, currency: 'EUR',
};

test('purchase quantities support comma and dot and preserve up to eighteen decimal places', () => {
 assert.equal(parseCryptoQuantity('000,00100'), '0.001');
 assert.equal(parseCryptoQuantity('0.000000000000000001'), '0.000000000000000001');
 for (const invalid of ['0','-0.01','1e-8','0.0000000000000000001','1.200,50','']) {
  assert.equal(parseCryptoQuantity(invalid), null);
 }
});

test('holdings sum each purchase, revalue in the requested currency and flag missing quotes', () => {
 const purchases: CryptoPurchase[] = [
  sample,
  {...sample, id:'two', quantity:'0.002', paid:90000, currency:'BRL'},
  {...sample, id:'three', marketId:'00000000-0000-0000-0000-000000000002', name:'Second Coin', symbol:'EX2', quantity:'2'},
 ];
 const inEuro = portfolioValue(purchases, {EX1:50000, EX2:100});
 assert.equal(inEuro.total, 35000);
 assert.equal(inEuro.holdings[0].quantity, '0.003');
 assert.equal(inEuro.unquoted, 0);
 const inReal = portfolioValue(purchases, {EX1:300000});
 assert.equal(inReal.total, 90000);
 assert.equal(inReal.holdings[1].value, null);
 assert.equal(inReal.unquoted, 1);
 assert.equal(portfolioValue(purchases, {}).total, null);
 assert.equal(portfolioValue([{...sample, quantity:'0.000000000000000001'}], {EX1:100}).total, 0);
});

test('public market unit rates are inverted and invalid rates skipped', () => {
 assert.deepEqual(pricesPerAsset({EX1:'0.00002', EX2:'2', EX3:'4e-2', BAD:'0', NAN:'NaN', 'has space':'1', NULL:null}), {
  EX1:1/0.00002, EX2:0.5, EX3:25,
 });
});

test('profile validation preserves valid purchases, accepts old profiles, and rejects duplicate or malformed lots', () => {
 const p = newProfile('Example');
 const workspace = {schemaVersion:1 as const, profiles:[p], activeId:p.id};
 assert.equal(validateWorkspace(workspace).profiles[0].cryptoPurchases, undefined);
 p.cryptoPurchases = [sample];
 assert.deepEqual(validateWorkspace(JSON.parse(JSON.stringify(workspace))).profiles[0].cryptoPurchases, [sample]);
 p.cryptoPurchases = [sample, sample];
 assert.throws(() => validateWorkspace(workspace), /Identificadores/);
 for (const invalid of [{...sample, date:'2026-02-31'}, {...sample, quantity:'1e-5'}, {...sample, paid:0}, {...sample, marketId:'invalid'}]) {
  p.cryptoPurchases = [invalid];
  assert.throws(() => validateWorkspace(workspace), /Compra de cryptoativo/);
 }
});
