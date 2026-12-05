'use client';
import {useEffect, useMemo, useState, type FormEvent} from 'react';
import {Bitcoin, Coins, Pencil, Plus, RefreshCw, Trash2} from 'lucide-react';
import {displayDate, inputMoney, isoDate, money, normalize, parseMoney, sumCurrency, today, uid} from '../lib/finance';
import {CRYPTO_CURRENCIES, CRYPTO_PURCHASE_LIMIT, formatCryptoQuantity, parseCryptoQuantity, portfolioValue, type CryptoAsset, type CryptoCurrency, type CryptoPurchase, type CryptoQuotes} from '../lib/crypto-portfolio';
import {DateInput} from './date-input';

type Draft = {symbol: string; date: string; quantity: string; paid: string; currency: CryptoCurrency};
const emptyDraft = (): Draft => ({symbol: '', date: today(), quantity: '', paid: '', currency: 'EUR'});
const marketPrice = (price: number, currency: CryptoCurrency) => new Intl.NumberFormat('pt-PT', {
 style: 'currency', currency, maximumFractionDigits: 12,
}).format(price);

async function marketData<T>(path: string, signal: AbortSignal): Promise<T> {
 const response = await fetch('/api/crypto-quotes?' + path, {signal});
 if (!response.ok) throw new Error('Dados do mercado indisponíveis.');
 return response.json();
}

function CoinLogo({marketId}: {marketId: string}) {
 const [failed, setFailed] = useState(false);
 if (failed) return <Coins className="crypto-logo fallback" size={22} aria-hidden="true"/>;
 return <img className="crypto-logo" src={'/api/crypto-quotes?logo=' + marketId}
  alt="" width={24} height={24} loading="lazy" decoding="async" onError={() => setFailed(true)}/>;
}

function CoinLabel({asset}: {asset: CryptoAsset}) {
 return <span className="crypto-coin"><CoinLogo key={asset.marketId} marketId={asset.marketId}/>
  <span>{asset.name} <small>{asset.symbol}</small></span>
 </span>;
}

export function CryptoPortfolio({purchases, onSave, onDelete}: {
 purchases: CryptoPurchase[];
 onSave: (purchase: CryptoPurchase) => void;
 onDelete: (purchase: CryptoPurchase) => void;
}) {
 const [currency, setCryptoCurrency] = useState<CryptoCurrency>('EUR');
 const [catalog, setCatalog] = useState<CryptoAsset[]>([]);
 const [catalogState, setCatalogState] = useState<'loading'|'ready'|'error'>('loading');
 const [catalogRetry, setCatalogRetry] = useState(0);
 const [quotes, setQuotes] = useState<Partial<Record<CryptoCurrency,CryptoQuotes>>>({});
 const [quoteError, setQuoteError] = useState<CryptoCurrency|null>(null);
 const [refresh, setRefresh] = useState(0);
 const [editing, setEditing] = useState<string|null>(null);
 const [draft, setDraft] = useState<Draft|null>(null);
 const [search, setSearch] = useState('');
 const [error, setError] = useState('');
 const assetOptions = useMemo(() => {
  const assets = new Map(catalog.map(asset => [asset.symbol, asset]));
  for (const purchase of purchases) {
   if (!assets.has(purchase.symbol)) assets.set(purchase.symbol, {marketId: purchase.marketId, symbol: purchase.symbol, name: purchase.name});
  }
  return [...assets.values()];
 }, [catalog, purchases]);
 const query = normalize(search);
 const selectedAsset = assetOptions.find(asset => asset.symbol === draft?.symbol);
 const matchingAssets = query ? assetOptions
  .filter(asset => normalize(asset.name + ' ' + asset.symbol).includes(query))
  .sort((a,b) => Number(normalize(b.symbol)===query)-Number(normalize(a.symbol)===query))
  .slice(0, 6) : [];
 const hasPurchases = purchases.length > 0;
 const quote = quotes[currency];
 const portfolio = useMemo(() => portfolioValue(purchases, quote?.prices ?? {}), [purchases, quote]);
 const invested = sumCurrency(purchases.map(purchase => ({currency: purchase.currency, amount: purchase.paid})));

 useEffect(() => {
  const controller = new AbortController();
  setCatalogState('loading');
  marketData<{assets: CryptoAsset[]}>('catalog=1', controller.signal).then(result => {
   if (controller.signal.aborted) return;
   setCatalog(result.assets);
   setCatalogState('ready');
  }).catch(() => {
   if (!controller.signal.aborted) setCatalogState('error');
  });
  return () => controller.abort();
 }, [catalogRetry]);

 useEffect(() => {
  if (!hasPurchases) return;
  const controller = new AbortController();
  let inFlight = false;
  setQuoteError(null);
  async function load() {
   if (inFlight || document.hidden) return;
   inFlight = true;
   try {
    const next = await marketData<CryptoQuotes>('currency=' + currency, controller.signal);
    if (!controller.signal.aborted) {
     setQuotes(current => ({...current, [currency]: next}));
     setQuoteError(null);
    }
   } catch {
    if (!controller.signal.aborted) setQuoteError(currency);
   } finally {
    inFlight = false;
   }
  }
  void load();
  const interval = window.setInterval(load, 60_000);
  document.addEventListener('visibilitychange', load);
  return () => {
   controller.abort();
   window.clearInterval(interval);
   document.removeEventListener('visibilitychange', load);
  };
 }, [currency, hasPurchases, refresh]);

 function start(purchase?: CryptoPurchase) {
  setSearch('');
  setError('');
  setEditing(purchase?.id ?? null);
  setDraft(purchase ? {
   symbol: purchase.symbol, date: purchase.date, quantity: formatCryptoQuantity(purchase.quantity),
   paid: inputMoney(purchase.paid), currency: purchase.currency,
  } : emptyDraft());
 }

 function save(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  if (!draft) return;
  const asset = assetOptions.find(item => item.symbol === draft.symbol);
  const quantity = parseCryptoQuantity(draft.quantity);
  const paid = parseMoney(draft.paid);
  const date = isoDate(draft.date);
  if (!asset || !quantity || paid === null || paid <= 0 || !date || date > today()) {
   setError('Selecione uma criptomoeda e confira a quantidade, o valor pago e a data da compra.');
   return;
  }
  onSave({...asset, id: editing ?? uid(), date, quantity, paid, currency: draft.currency});
  setDraft(null);
  setEditing(null);
  setError('');
 }

 return <div className="crypto-portfolio">
  <div className="page-heading heading-actions">
   <h1>Cryptoativos</h1>
   <button type="button" className="button primary" disabled={purchases.length >= CRYPTO_PURCHASE_LIMIT} onClick={() => start()}>
    <Plus size={16}/>Registrar compra
   </button>
  </div>

  {draft&&<section className="surface" aria-label="Registro de compra">
   <h2>{editing?'Editar compra':'Nova compra'}</h2>
   <form onSubmit={save}>
    <div className="form-grid">
     <div className="crypto-picker">
      <label className="field">
       <span>Criptomoeda</span>
       <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar por nome ou símbolo" autoFocus maxLength={100}/>
      </label>
      {selectedAsset&&<div className="crypto-selection">
       <CoinLabel asset={selectedAsset}/>
       <button type="button" className="text-button" onClick={() => setDraft({...draft,symbol:''})}>Limpar seleção</button>
      </div>}
      {query&&<div className="crypto-results" aria-label="Resultados da busca">
       {matchingAssets.map(asset => <button type="button" key={asset.symbol} onClick={() => {
        setDraft({...draft,symbol:asset.symbol});
        setSearch('');
       }}><CoinLabel asset={asset}/></button>)}
       {!matchingAssets.length&&<p className="muted small">{catalogState==='loading'?'Buscando criptomoedas…':'Nenhuma criptomoeda encontrada.'}</p>}
      </div>}
     </div>
     <label className="field">
      <span>Quantidade comprada</span>
      <input value={draft.quantity} onChange={event => setDraft({...draft, quantity: event.target.value})} inputMode="decimal" placeholder="0,001" maxLength={34} required/>
     </label>
     <label className="field">
      <span>Total pago na compra</span>
      <input value={draft.paid} onChange={event => setDraft({...draft, paid: event.target.value})} inputMode="decimal" placeholder="0,00" maxLength={30} required/>
     </label>
     <label className="field">
      <span>Moeda do pagamento</span>
      <select value={draft.currency} onChange={event => setDraft({...draft, currency: event.target.value as CryptoCurrency})}>
       {CRYPTO_CURRENCIES.map(code => <option key={code}>{code}</option>)}
      </select>
     </label>
     <label className="field">
      <span>Data da compra</span>
      <DateInput value={draft.date} onValueChange={date => setDraft({...draft,date})} required/>
     </label>
    </div>
    {catalogState==='error'&&<p role="status" className="muted small">Catálogo indisponível. <button type="button" className="text-button" onClick={() => setCatalogRetry(value => value + 1)}>Tentar novamente</button></p>}
    {error&&<p role="alert" className="negative small">{error}</p>}
    <div className="modal-actions">
     <button type="button" className="button" onClick={() => setDraft(null)}>Cancelar</button>
     <button type="submit" className="button primary">Salvar compra</button>
    </div>
   </form>
  </section>}

  {hasPurchases ? <>
   <div className="crypto-summaries">
    <article className="surface crypto-total">
     <small>{portfolio.unquoted && portfolio.total !== null ? 'Valor atual parcial' : 'Valor atual da carteira'}</small>
     <strong className="money large">{portfolio.total===null?'—':money(portfolio.total,currency)}</strong>
     <div className="crypto-quote-controls">
      <label>Exibir em <select value={currency} onChange={event => setCryptoCurrency(event.target.value as CryptoCurrency)} aria-label="Moeda da cotação">
       {CRYPTO_CURRENCIES.map(code => <option key={code}>{code}</option>)}
      </select></label>
      <button className="text-button" type="button" onClick={() => setRefresh(value => value + 1)}><RefreshCw size={14}/> Atualizar</button>
     </div>
     <p className="muted small" role="status">
      {quoteError===currency
       ? quote ? 'Cotação indisponível. Exibindo a última atualização.' : 'Cotação indisponível.'
       : quote ? 'Coinbase · '+new Date(quote.fetchedAt).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}) : 'Buscando cotação…'}
      {portfolio.unquoted>0&&quote&&' · '+portfolio.unquoted+' ativo(s) sem cotação'}
     </p>
    </article>
    <article className="surface crypto-total">
     <small>Total investido</small>
     {CRYPTO_CURRENCIES.filter(code => invested[code]).map(code => <strong key={code} className="money large">{money(invested[code],code)}</strong>)}
    </article>
   </div>
   <section className="surface crypto-table" aria-label="Posições em cryptoativos">
    <h2>Posições</h2>
    <div className="table-scroll">
     <table>
      <thead><tr><th scope="col">Criptomoeda</th><th scope="col">Quantidade</th><th scope="col">Cotação por unidade</th><th scope="col">Valor atual</th></tr></thead>
      <tbody>{portfolio.holdings.map(holding => <tr key={holding.symbol}>
       <th scope="row"><CoinLabel asset={holding}/></th>
       <td>{formatCryptoQuantity(holding.quantity)}</td>
       <td>{holding.price===null?'—':marketPrice(holding.price,currency)}</td>
       <td>{holding.value===null?'Sem cotação':money(holding.value,currency)}</td>
      </tr>)}</tbody>
     </table>
    </div>
   </section>
   <section className="surface crypto-table" aria-label="Histórico de compras">
    <h2>Compras</h2>
    <div className="table-scroll">
     <table>
      <thead><tr><th scope="col">Data</th><th scope="col">Criptomoeda</th><th scope="col">Quantidade</th><th scope="col">Total pago</th><th scope="col">Ações</th></tr></thead>
      <tbody>{[...purchases].reverse().sort((a,b) => b.date.localeCompare(a.date)).map(purchase => <tr key={purchase.id}>
       <td><time dateTime={purchase.date}>{displayDate(purchase.date)}</time></td>
       <th scope="row"><CoinLabel asset={purchase}/></th>
       <td>{formatCryptoQuantity(purchase.quantity)}</td>
       <td>{money(purchase.paid,purchase.currency)}</td>
       <td><div className="crypto-row-actions">
        <button type="button" className="icon" aria-label={'Editar compra de '+purchase.symbol} onClick={() => start(purchase)}><Pencil size={15}/></button>
        <button type="button" className="icon delete" aria-label={'Excluir compra de '+purchase.symbol} onClick={() => onDelete(purchase)}><Trash2 size={15}/></button>
       </div></td>
      </tr>)}</tbody>
     </table>
    </div>
   </section>
  </> : !draft&&<div className="surface widget-empty crypto-empty">
   <Bitcoin size={24}/><span>Registre uma compra para acompanhar o valor da sua carteira.</span>
  </div>}
 </div>;
}
