import type { PageServerLoad, Actions } from './$types';
import { db } from '$lib/server/db/index';
import { assetPrices, dividends } from '$lib/server/db/schema';
import { fail } from '@sveltejs/kit';
import { currentYearMonth, parseBRLAmount, todayISO } from '$lib/utils/format';
import { calcPositions, investedByMonth, summarizeDividends, withPrices } from '$lib/investimentos';
import { fetchQuote, loadOperations, quotableTickers } from '$lib/server/investimentos';

// Série da carteira toda e uma por classe, para o filtro do gráfico trocar sem nova busca
function evolution(ops: ReturnType<typeof loadOperations>) {
	const ym = currentYearMonth();
	const all = investedByMonth(ops, ym);
	const types = [...new Set(ops.map((o) => o.assetType))];
	return {
		months: all.months,
		invested: all.invested,
		byType: Object.fromEntries(types.map((t) => [t, investedByMonth(ops, ym, t).invested]))
	};
}

export const load: PageServerLoad = () => {
	const ops = loadOperations();
	const rows = db
		.select({ ticker: dividends.ticker, payDate: dividends.payDate, netAmount: dividends.netAmount })
		.from(dividends)
		.all();
	const { total, total12m } = summarizeDividends(rows, todayISO());
	const prices = db.select().from(assetPrices).all();
	return {
		positions: withPrices(
			calcPositions(ops),
			Object.fromEntries(prices.map((p) => [p.ticker, p.price]))
		),
		pricesDate: prices.map((p) => p.updatedAt).sort()[0] ?? null,
		priceDates: Object.fromEntries(prices.map((p) => [p.ticker, p.updatedAt])),
		today: todayISO(),
		evolution: evolution(ops),
		dividendsTotal: total,
		dividends12m: total12m
	};
};

export const actions: Actions = {
	// Busca no Yahoo só os tickers; falha de um ativo mantém a cotação anterior
	refresh: async () => {
		const tickers = quotableTickers(calcPositions(loadOperations()));
		const results = await Promise.allSettled(tickers.map(fetchQuote));
		const failed: string[] = [];
		results.forEach((r, i) => {
			if (r.status === 'rejected') return failed.push(tickers[i]);
			const { price, date: updatedAt } = r.value;
			db.insert(assetPrices)
				.values({ ticker: tickers[i], price, updatedAt })
				.onConflictDoUpdate({ target: assetPrices.ticker, set: { price, updatedAt } })
				.run();
		});
		return { refreshed: tickers.length - failed.length, failed };
	},

	price: async ({ request }) => {
		const fd = await request.formData();
		const ticker = String(fd.get('ticker') ?? '');
		const price = parseBRLAmount(String(fd.get('price') ?? ''));
		if (!ticker || !(price > 0)) return fail(400, { error: 'Cotação inválida' });
		const updatedAt = todayISO();
		db.insert(assetPrices)
			.values({ ticker, price, updatedAt })
			.onConflictDoUpdate({ target: assetPrices.ticker, set: { price, updatedAt } })
			.run();
		return { success: true };
	}
};
