import { formatDate } from './utils/format';

export const ASSET_TYPES = {
	acao: 'Ações',
	fii: 'FIIs',
	cripto: 'Criptomoedas',
	etf_intern: 'ETFs Intern.',
	stock: 'Stocks',
	etf: 'ETFs',
	renda_fixa: 'Renda fixa',
	tesouro: 'Tesouro Direto'
} as const;
export type AssetType = keyof typeof ASSET_TYPES;

export const OPERATION_TYPES = ['buy', 'sell', 'adjust'] as const;
export type OperationType = (typeof OPERATION_TYPES)[number];

export const DIVIDEND_KINDS = {
	dividendo: 'Dividendo',
	jcp: 'JCP',
	rendimento: 'Rendimento'
} as const;

// Frações de cripto: abaixo disso a posição é considerada zerada
const QTY_EPSILON = 1e-9;

export interface Operation {
	ticker: string;
	assetType: string;
	// adjust: bonificação, desdobramento, grupamento. quantity com sinal, custo total intacto
	type: 'buy' | 'sell' | 'adjust';
	date: string;
	quantity: number;
	price: number;
}

export interface Position {
	ticker: string;
	assetType: string;
	quantity: number;
	/** Custo da posição pelo preço médio (o que foi investido no que ainda está em carteira) */
	cost: number;
	avgPrice: number;
}

/** Posição por ticker com preço médio. Venda não altera o preço médio. Espera ops em ordem cronológica. */
export function calcPositions(ops: Operation[]): Position[] {
	const byTicker = new Map<string, Position>();
	for (const op of ops) {
		const p = byTicker.get(op.ticker) ?? {
			ticker: op.ticker,
			assetType: op.assetType,
			quantity: 0,
			cost: 0,
			avgPrice: 0
		};
		p.assetType = op.assetType;
		if (op.type === 'adjust') {
			if (p.quantity + op.quantity < -QTY_EPSILON) {
				throw new Error(`Ajuste de ${op.ticker} em ${formatDate(op.date)} maior que a quantidade em carteira`);
			}
			p.quantity += op.quantity;
		} else if (op.type === 'buy') {
			p.quantity += op.quantity;
			p.cost += op.quantity * op.price;
		} else {
			if (op.quantity > p.quantity + QTY_EPSILON) {
				throw new Error(`Venda de ${op.ticker} em ${formatDate(op.date)} maior que a quantidade em carteira`);
			}
			p.cost -= op.quantity * p.avgPrice;
			p.quantity -= op.quantity;
		}
		if (p.quantity < QTY_EPSILON) {
			p.quantity = 0;
			p.cost = 0;
		}
		p.avgPrice = p.quantity ? p.cost / p.quantity : 0;
		byTicker.set(op.ticker, p);
	}
	return [...byTicker.values()].filter((p) => p.quantity > 0);
}

export interface Dividend {
	ticker: string;
	payDate: string;
	netAmount: number;
}

function ymOf(date: string) {
	return date.slice(0, 7);
}

function addMonths(ym: string, n: number) {
	const [y, m] = ym.split('-').map(Number);
	const d = new Date(y, m - 1 + n, 1);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Resumo dos proventos: recebido = pago até hoje; a receber = pagamento futuro. */
export function summarizeDividends(rows: Dividend[], today: string) {
	const currentYM = ymOf(today);
	const fromYM = addMonths(currentYM, -11);
	const received = rows.filter((r) => r.payDate <= today);
	const toReceive = rows.filter((r) => r.payDate > today);

	const total = received.reduce((s, r) => s + r.netAmount, 0);
	const last12 = received.filter((r) => ymOf(r.payDate) >= fromYM);
	const total12m = last12.reduce((s, r) => s + r.netAmount, 0);

	const byTicker12m = new Map<string, number>();
	for (const r of last12) byTicker12m.set(r.ticker, (byTicker12m.get(r.ticker) ?? 0) + r.netAmount);

	// Histórico: média do ano corrente só pelos meses já passados
	const [cy, cm] = currentYM.split('-').map(Number);
	const years = [...new Set(received.map((r) => Number(r.payDate.slice(0, 4))))].sort((a, b) => b - a);
	const history = years.map((year) => {
		const byMonth = Array.from({ length: 12 }, (_, i) =>
			received
				.filter((r) => r.payDate.startsWith(`${year}-${String(i + 1).padStart(2, '0')}`))
				.reduce((s, r) => s + r.netAmount, 0)
		);
		const yearTotal = byMonth.reduce((s, v) => s + v, 0);
		return { year, byMonth, total: yearTotal, average: yearTotal / (year === cy ? cm : 12) };
	});

	return {
		total,
		total12m,
		average12m: total12m / 12,
		toReceive: toReceive.reduce((s, r) => s + r.netAmount, 0),
		byTicker12m: [...byTicker12m].map(([ticker, value]) => ({ ticker, value })).sort((a, b) => b.value - a.value),
		chart: dividendSeries(rows, today, 12),
		history
	};
}

/**
 * Série do gráfico de proventos: os últimos `months` meses mais os futuros com valor a receber.
 * Com yearly, agrupa por ano, do primeiro provento até o último ano com pagamento.
 */
export function dividendSeries(rows: Dividend[], today: string, months: number, yearly = false) {
	const currentYM = ymOf(today);
	const lastYM = rows.reduce((max, r) => (ymOf(r.payDate) > max ? ymOf(r.payDate) : max), currentYM);
	const keyOf = yearly ? (d: string) => d.slice(0, 4) : ymOf;
	const first = yearly
		? (rows.map((r) => r.payDate.slice(0, 4)).sort()[0] ?? currentYM.slice(0, 4))
		: addMonths(currentYM, -(months - 1));
	const keys: string[] = [];
	if (yearly) for (let y = Number(first); y <= Number(lastYM.slice(0, 4)); y++) keys.push(String(y));
	else for (let ym = first; ym <= lastYM; ym = addMonths(ym, 1)) keys.push(ym);
	const sumBy = (list: Dividend[]) =>
		keys.map((k) => list.filter((r) => keyOf(r.payDate) === k).reduce((s, r) => s + r.netAmount, 0));
	return {
		months: keys,
		received: sumBy(rows.filter((r) => r.payDate <= today)),
		toReceive: sumBy(rows.filter((r) => r.payDate > today))
	};
}

/**
 * Valor investido (custo pelo preço médio) no fim de cada mês, da primeira operação até currentYM.
 * Com assetType, só daquela classe; os meses seguem os da carteira toda para as séries se alinharem.
 */
export function investedByMonth(ops: Operation[], currentYM: string, assetType?: string) {
	if (!ops.length) return { months: [] as string[], invested: [] as number[] };
	const scoped = assetType ? ops.filter((o) => o.assetType === assetType) : ops;
	const months: string[] = [];
	for (let ym = ymOf(ops[0].date); ym <= currentYM; ym = addMonths(ym, 1)) months.push(ym);
	const invested = months.map((ym) =>
		calcPositions(scoped.filter((o) => ymOf(o.date) <= ym)).reduce((s, p) => s + p.cost, 0)
	);
	return { months, invested };
}

/** Fechamentos mensais por ticker: ticker -> (YYYY-MM -> preço) */
export type PriceHistory = Record<string, Record<string, number>>;

/**
 * Patrimônio (quantidade do fim do mês x fechamento) no fim de cada mês, alinhado a investedByMonth.
 * Mês sem fechamento usa o último anterior; ativo sem histórico vale o custo. No mês corrente vale a cotação atual.
 */
export function worthByMonth(
	ops: Operation[],
	history: PriceHistory,
	currentPrices: Record<string, number>,
	currentYM: string,
	assetType?: string
) {
	if (!ops.length) return [] as number[];
	const scoped = assetType ? ops.filter((o) => o.assetType === assetType) : ops;
	const months: string[] = [];
	for (let ym = ymOf(ops[0].date); ym <= currentYM; ym = addMonths(ym, 1)) months.push(ym);
	const priceAt = (ticker: string, ym: string) => {
		if (ym === currentYM && currentPrices[ticker] != null) return currentPrices[ticker];
		const h = history[ticker];
		if (!h) return null;
		const last = Object.keys(h).filter((k) => k <= ym).sort().at(-1);
		return last ? h[last] : null;
	};
	return months.map((ym) =>
		calcPositions(scoped.filter((o) => ymOf(o.date) <= ym)).reduce((sum, p) => {
			const price = priceAt(p.ticker, ym);
			return sum + (price == null ? p.cost : p.quantity * price);
		}, 0)
	);
}

export interface OperationFilter {
	ticker?: string;
	assetType?: string;
	type?: string;
	from?: string;
	to?: string;
}

/** Filtra por trecho do ticker (sem diferenciar maiúsculas), classe, operação e período (datas YYYY-MM-DD inclusivas) */
export function filterOperations<T extends Operation>(rows: T[], f: OperationFilter): T[] {
	const q = f.ticker?.trim().toUpperCase();
	return rows.filter(
		(r) =>
			(!q || r.ticker.toUpperCase().includes(q)) &&
			(!f.assetType || r.assetType === f.assetType) &&
			(!f.type || r.type === f.type) &&
			(!f.from || r.date >= f.from) &&
			(!f.to || r.date <= f.to)
	);
}

/** Totais em R$ de compras e vendas. Ajuste não movimenta dinheiro, só conta no total de lançamentos. */
export function operationTotals(rows: Operation[]) {
	let bought = 0;
	let sold = 0;
	for (const r of rows) {
		if (r.type === 'buy') bought += r.quantity * r.price;
		else if (r.type === 'sell') sold += r.quantity * r.price;
	}
	return { bought, sold, count: rows.length };
}

/** Dias corridos sem atualizar a cotação a partir dos quais ela é dada como velha (cobre fim de semana e feriado) */
export const STALE_PRICE_DAYS = 4;

export function isStalePrice(priceDate: string, today: string, days = STALE_PRICE_DAYS) {
	return (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${priceDate}T00:00:00Z`)) / 86400000 > days;
}

export interface PricedPosition extends Position {
	/** null: sem cotação informada, o valor atual cai para o custo */
	price: number | null;
	value: number;
	gain: number;
	gainPct: number | null;
}

export function withPrices(positions: Position[], prices: Record<string, number>): PricedPosition[] {
	return positions.map((p) => {
		const price = prices[p.ticker] ?? null;
		const value = price == null ? p.cost : p.quantity * price;
		const gain = value - p.cost;
		return { ...p, price, value, gain, gainPct: p.cost ? (gain / p.cost) * 100 : null };
	});
}

// IR retido na fonte sobre JCP (Lei 9.249/1995, art. 9º). Confira se a alíquota vigente mudou
const JCP_IR_RATE = 0.15;
// Janela para dar o provento como já lançado: do ex até este prazo, contado a partir do ex
const COVERED_WINDOW_DAYS = 45;
const LOOKBACK_DAYS = 90;
// shortcut: o Yahoo não traz a data de pagamento, estimo pelo costume (FII ~dia 14 do mês seguinte); confirme editando
const PAY_LAG_DAYS = { fii: 14, other: 30 };

function addDays(date: string, n: number) {
	const d = new Date(`${date}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

export interface TickerEvents {
	ticker: string;
	assetType: string;
	events: { exDate: string; amount: number }[];
}

export interface EstimatedDividend {
	ticker: string;
	assetType: string;
	kind: 'dividendo' | 'jcp' | 'rendimento';
	exDate: string;
	payDate: string;
	quantity: number;
	perShare: number;
	netAmount: number;
}

/**
 * Proventos dos últimos 90 dias que ainda não estão lançados, a partir dos eventos do Yahoo.
 * Tipo: FII é rendimento; ação repete o tipo mais comum do próprio ativo no último ano (padrão dividendo).
 * Quantidade: posição no fim do dia anterior à data ex.
 */
export function estimateDividends(
	input: TickerEvents[],
	ops: Operation[],
	existing: { ticker: string; kind: string; payDate: string; exDate?: string | null }[],
	today: string
): EstimatedDividend[] {
	const since = addDays(today, -LOOKBACK_DAYS);
	const yearAgo = addDays(today, -365);
	const out: EstimatedDividend[] = [];
	for (const { ticker, assetType, events } of input) {
		const own = existing.filter((e) => e.ticker === ticker);
		const kinds = own.filter((e) => e.payDate >= yearAgo).map((e) => e.kind);
		const usual = ['jcp', 'dividendo']
			.map((k) => ({ k, n: kinds.filter((x) => x === k).length }))
			.sort((a, b) => b.n - a.n)[0];
		const kind = assetType === 'fii' ? 'rendimento' : usual.n && usual.k === 'jcp' ? 'jcp' : 'dividendo';
		for (const { exDate, amount } of events) {
			if (exDate < since) continue;
			// Mesma data ex: a própria busca já lançou (o pagamento estimado pode cair fora da janela)
			if (own.some((e) => e.exDate === exDate)) continue;
			if (own.some((e) => e.payDate >= exDate && e.payDate <= addDays(exDate, COVERED_WINDOW_DAYS))) continue;
			const quantity = calcPositions(ops.filter((o) => o.date < exDate)).find((p) => p.ticker === ticker)?.quantity;
			if (!quantity) continue;
			const gross = quantity * amount;
			out.push({
				ticker,
				assetType,
				kind,
				exDate,
				// Sem lançamento na B3 até agora, então ainda não foi pago: nunca estimo pagamento no passado
				payDate: [addDays(exDate, assetType === 'fii' ? PAY_LAG_DAYS.fii : PAY_LAG_DAYS.other), addDays(today, 1)].sort().at(-1)!,
				quantity,
				perShare: amount,
				netAmount: Math.round(gross * (kind === 'jcp' ? 1 - JCP_IR_RATE : 1) * 100) / 100
			});
		}
	}
	return out;
}
