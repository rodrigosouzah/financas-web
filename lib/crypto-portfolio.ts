export const CRYPTO_CURRENCIES = ['EUR', 'BRL'] as const;
export type CryptoCurrency = typeof CRYPTO_CURRENCIES[number];

export interface CryptoAsset {
 marketId: string;
 symbol: string;
 name: string;
}

export interface CryptoPurchase extends CryptoAsset {
 id: string;
 date: string;
 quantity: string;
 paid: number;
 currency: CryptoCurrency;
}

export interface CryptoQuotes {
 currency: CryptoCurrency;
 fetchedAt: string;
 prices: Record<string, number>;
}

export const CRYPTO_PURCHASE_LIMIT = 1000;
const QUANTITY_PRECISION = 18;
const ZERO = BigInt(0);
const QUANTITY_SCALE = BigInt(10) ** BigInt(QUANTITY_PRECISION);
const MARKET_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const SYMBOL = /^[A-Z0-9][A-Z0-9._-]{0,19}$/;

export function isCryptoMarketId(value: unknown): value is string {
 return typeof value === 'string' && MARKET_ID.test(value);
}

export function isCryptoSymbol(value: unknown): value is string {
 return typeof value === 'string' && SYMBOL.test(value);
}

export function parseCryptoQuantity(value: string) {
 const input = value.trim().replace(',', '.');
 if (!/^\d{1,15}(?:\.\d{1,18})?$/.test(input)) return null;
 const [whole, fraction = ''] = input.split('.');
 if (BigInt(whole + fraction) === ZERO) return null;
 const decimals = fraction.replace(/0+$/, '');
 return BigInt(whole).toString() + (decimals ? '.' + decimals : '');
}

function quantityUnits(quantity: string) {
 const [whole, fraction = ''] = quantity.split('.');
 return BigInt(whole + fraction.padEnd(QUANTITY_PRECISION, '0'));
}

export function formatCryptoQuantity(quantity: string) {
 return quantity.replace('.', ',');
}

export function portfolioValue(purchases: CryptoPurchase[], prices: Record<string, number>) {
 const byAsset = new Map<string, {asset: CryptoAsset; units: bigint}>();
 for (const {marketId, symbol, name, quantity} of purchases) {
  const holding = byAsset.get(symbol);
  const units = quantityUnits(quantity);
  if (holding) holding.units += units;
  else byAsset.set(symbol, {asset: {marketId, symbol, name}, units});
 }

 let total = 0;
 let quoted = 0;
 const holdings = [...byAsset.values()].map(({asset, units}) => {
  const whole = units / QUANTITY_SCALE;
  const fraction = String(units % QUANTITY_SCALE).padStart(QUANTITY_PRECISION, '0').replace(/0+$/, '');
  const quantity = String(whole) + (fraction ? '.' + fraction : '');
  const price = prices[asset.symbol];
  const cents = Math.round(Number(quantity) * price * 100);
  const value = Number.isFinite(price) && price > 0 && Number.isSafeInteger(cents) ? cents : null;
  if (value !== null) {
   total += value;
   quoted++;
  }
  return {...asset, quantity, price: value === null ? null : price, value};
 }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

 return {
  holdings,
  total: quoted && Number.isSafeInteger(total) ? total : null,
  unquoted: holdings.length - quoted,
 };
}

export function pricesPerAsset(rates: Record<string, unknown>) {
 const prices: Record<string, number> = {};
 for (const [symbol, raw] of Object.entries(rates)) {
  if (!isCryptoSymbol(symbol) || typeof raw !== 'string' || !/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(raw)) continue;
  const price = 1 / Number(raw);
  if (Number.isFinite(price) && price > 0) prices[symbol] = price;
 }
 return prices;
}
