import {CRYPTO_CURRENCIES, isCryptoMarketId, isCryptoSymbol, type CryptoCurrency, pricesPerAsset, type CryptoAsset, type CryptoQuotes} from '../../../lib/crypto-portfolio.ts';

export const dynamic = 'force-dynamic';

const MARKET = 'https://api.coinbase.com/v2/';
const QUOTE_TTL = 60_000;
const CATALOG_TTL = 86_400_000;
type Cache<T> = {until: number; data: Promise<T>};
let catalog: Cache<CryptoAsset[]> | undefined;
const quotes = new Map<CryptoCurrency, Cache<CryptoQuotes>>();

async function coinbase(path: string) {
 const response = await fetch(MARKET + path, {signal: AbortSignal.timeout(8_000)});
 if (!response.ok) throw new Error('Mercado indisponível.');
 return (await response.json() as {data?: unknown}).data;
}

function assetCatalog() {
 if (catalog && catalog.until > Date.now()) return catalog.data;
 const data = (async () => {
  const rows: unknown = await coinbase('currencies/crypto');
  if (!Array.isArray(rows)) throw new Error('Catálogo indisponível.');
  const assets = new Map<string, CryptoAsset>();
  for (const row of rows) {
   if (isCryptoMarketId(row?.asset_id) && isCryptoSymbol(row.code) && typeof row.name === 'string' && row.name.trim() && row.name.length <= 100) {
    assets.set(row.code, {marketId: row.asset_id, symbol: row.code, name: row.name.trim()});
   }
  }
  if (!assets.size) throw new Error('Catálogo vazio.');
  return [...assets.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
 })().catch(error => {
  if (catalog?.data === data) catalog = undefined;
  throw error;
 });
 catalog = {data, until: Date.now() + CATALOG_TTL};
 return data;
}

function marketQuotes(currency: CryptoCurrency) {
 const saved = quotes.get(currency);
 if (saved && saved.until > Date.now()) return saved.data;
 const data = (async () => {
  const result = await coinbase('exchange-rates?currency=' + currency) as {currency?: unknown; rates?: Record<string, unknown>};
  if (result?.currency !== currency || !result.rates || typeof result.rates !== 'object' || Array.isArray(result.rates)) {
   throw new Error('Cotação inválida.');
  }
  const prices = pricesPerAsset(result.rates);
  if (!Object.keys(prices).length) throw new Error('Cotação indisponível.');
  return {currency, fetchedAt: new Date().toISOString(), prices};
 })().catch(error => {
  if (quotes.get(currency)?.data === data) quotes.delete(currency);
  throw error;
 });
 quotes.set(currency, {data, until: Date.now() + QUOTE_TTL});
 return data;
}

export async function GET(request: Request) {
 const params = new URL(request.url).searchParams;
 try {
  const logo = params.get('logo');
  if (logo !== null) {
   if (!isCryptoMarketId(logo)) return new Response(null, {status: 400});
   const asset = (await assetCatalog()).find(asset => asset.marketId === logo);
   if (!asset) return new Response(null, {status: 404});
   const details = await coinbase('assets/info/' + asset.marketId) as {id?: unknown; image_url?: unknown};
   if (details?.id !== asset.marketId || typeof details.image_url !== 'string') return new Response(null, {status: 404});
   const image = new URL(details.image_url);
   const logoHosts = ['https://dynamic-assets.coinbase.com', 'https://asset-metadata-service-production.s3.amazonaws.com'];
   if (!logoHosts.includes(image.origin) || image.username || image.password || !/\/asset_icons\/[a-f0-9]+\.(png|webp|svg|jpe?g)$/i.test(image.pathname)) {
    return new Response(null, {status: 404});
   }
   return new Response(null, {status: 302, headers: {Location: image.href, 'Cache-Control': 'public, max-age=86400'}});
  }
  if (params.get('catalog') === '1') {
   return Response.json({assets: await assetCatalog()}, {headers: {'Cache-Control': 'public, max-age=3600'}});
  }
  const currency = params.get('currency') as CryptoCurrency;
  if (!CRYPTO_CURRENCIES.includes(currency)) return Response.json({error: 'Moeda inválida.'}, {status: 400});
  return Response.json(await marketQuotes(currency), {headers: {'Cache-Control': 'public, max-age=30'}});
 } catch {
  return Response.json({error: 'Cotação de criptoativos indisponível.'}, {status: 503, headers: {'Cache-Control': 'no-store'}});
 }
}
