import { asc } from 'drizzle-orm';
import { db } from './db/index';
import { assetOperations } from './db/schema';
import { calcPositions } from '$lib/investimentos';
import { parseYahooChart, parseYahooDividends } from '$lib/cotacao';

type Db = Pick<typeof db, 'select'>;

/** Operações em ordem cronológica, como calcPositions espera */
export function loadOperations(conn: Db = db) {
	return conn
		.select()
		.from(assetOperations)
		.orderBy(asc(assetOperations.date), asc(assetOperations.id))
		.all();
}

export function loadPositions(conn: Db = db) {
	return calcPositions(loadOperations(conn));
}

// Só o que a bolsa brasileira cota; cripto, stocks e renda fixa seguem manuais
const QUOTED_TYPES = ['acao', 'fii', 'etf'];

export function quotableTickers(positions: { ticker: string; assetType: string }[]) {
	return positions.filter((p) => QUOTED_TYPES.includes(p.assetType)).map((p) => p.ticker);
}

// Endpoint não oficial do Yahoo Finance, sem chave. Pode mudar ou limitar sem aviso
async function fetchChart(ticker: string, query: string) {
	const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}.SA?${query}`;
	const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) });
	if (!res.ok && res.status !== 404) throw new Error(`Yahoo respondeu ${res.status}`);
	return res.json();
}

export async function fetchQuote(ticker: string) {
	return parseYahooChart(await fetchChart(ticker, 'range=1d&interval=1d'));
}

export async function fetchDividendEvents(ticker: string) {
	return parseYahooDividends(await fetchChart(ticker, 'range=1y&interval=1d&events=div'));
}
