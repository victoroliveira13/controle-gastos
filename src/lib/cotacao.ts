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
