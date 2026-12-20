export interface Quote {
	price: number;
	/** Data do pregão da cotação, YYYY-MM-DD (fuso da bolsa) */
	date: string;
}

/** Lê a resposta do endpoint de gráfico do Yahoo Finance. Lança erro se não houver cotação. */
export function parseYahooChart(json: unknown): Quote {
	const chart = (json as { chart?: { result?: { meta?: Record<string, number> }[] | null; error?: { description?: string } } })
		?.chart;
	const meta = chart?.result?.[0]?.meta;
	const price = meta?.regularMarketPrice;
	const time = meta?.regularMarketTime;
	if (!meta || !price || price <= 0 || !time) throw new Error(chart?.error?.description ?? 'Sem cotação na resposta');
	return { price, date: new Date((time + (meta.gmtoffset ?? 0)) * 1000).toISOString().slice(0, 10) };
}

export interface DividendEvent {
	/** Data ex (data com + 1 dia), YYYY-MM-DD */
	exDate: string;
	/** Valor bruto por cota */
	amount: number;
}

export function parseYahooDividends(json: unknown): DividendEvent[] {
	const result = (json as { chart?: { result?: { meta?: { gmtoffset?: number }; events?: { dividends?: Record<string, { amount: number; date: number }> } }[] | null } })
		?.chart?.result?.[0];
	const offset = result?.meta?.gmtoffset ?? 0;
	return Object.values(result?.events?.dividends ?? {})
		.filter((d) => d.amount > 0)
		.map((d) => ({ exDate: new Date((d.date + offset) * 1000).toISOString().slice(0, 10), amount: d.amount }));
}

interface ChartResult {
	meta?: { gmtoffset?: number };
	timestamp?: number[];
	indicators?: { quote?: { close?: (number | null)[] }[] };
	events?: { splits?: Record<string, { date: number; numerator: number; denominator: number }> };
}

const chartResult = (json: unknown) => (json as { chart?: { result?: ChartResult[] | null } })?.chart?.result?.[0];
const isoDate = (ts: number, offset: number) => new Date((ts + offset) * 1000).toISOString().slice(0, 10);

export interface MonthlyClose {
	/** YYYY-MM */
	ym: string;
	close: number;
}

/**
 * Fechamento mensal sem o ajuste de desdobramento/grupamento que o Yahoo aplica ao passado,
 * para casar com a quantidade que se tinha na época. A barra do mês corrente é parcial: vale o último preço.
 */
export function parseYahooMonthly(json: unknown): MonthlyClose[] {
	const r = chartResult(json);
	const offset = r?.meta?.gmtoffset ?? 0;
	const closes = r?.indicators?.quote?.[0]?.close ?? [];
	const splits = Object.values(r?.events?.splits ?? {}).map((s) => ({
		date: isoDate(s.date, offset),
		ratio: s.numerator / s.denominator
	}));
	const byMonth = new Map<string, number>();
	(r?.timestamp ?? []).forEach((ts, i) => {
		const close = closes[i];
		if (close == null || close <= 0) return;
		const date = isoDate(ts, offset);
		const ym = date.slice(0, 7);
		const monthEnd = `${ym}-31`;
		const factor = splits.filter((s) => s.date > monthEnd).reduce((f, s) => f * s.ratio, 1);
		byMonth.set(ym, close * factor);
	});
	return [...byMonth].map(([ym, close]) => ({ ym, close })).sort((a, b) => a.ym.localeCompare(b.ym));
}

/** Último fechamento diário até a data (a data pode ser feriado ou fim de semana). Sem pregão no período, null. */
export function parseYahooCloseOn(json: unknown, date: string): { date: string; close: number } | null {
	const r = chartResult(json);
	const offset = r?.meta?.gmtoffset ?? 0;
	const closes = r?.indicators?.quote?.[0]?.close ?? [];
	let found: { date: string; close: number } | null = null;
	(r?.timestamp ?? []).forEach((ts, i) => {
		const d = isoDate(ts, offset);
		const close = closes[i];
		if (d <= date && close != null && close > 0) found = { date: d, close };
	});
	return found;
}
