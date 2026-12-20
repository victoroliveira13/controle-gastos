import type { PageServerLoad, Actions } from './$types';
import { db } from '$lib/server/db/index';
import { dividends } from '$lib/server/db/schema';
import { desc, eq } from 'drizzle-orm';
import { fail } from '@sveltejs/kit';
import { parseBRLAmount, todayISO } from '$lib/utils/format';
import { ASSET_TYPES, DIVIDEND_KINDS, estimateDividends, summarizeDividends } from '$lib/investimentos';
import { fetchDividendEvents, loadOperations, quotableTickers } from '$lib/server/investimentos';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function optionalNumber(raw: FormDataEntryValue | null) {
	const s = String(raw ?? '').trim();
	return s ? parseBRLAmount(s) || null : null;
}

function readDividend(fd: FormData) {
	const d = {
		ticker: String(fd.get('ticker') ?? '').trim().toUpperCase(),
		assetType: String(fd.get('assetType') ?? ''),
		kind: String(fd.get('kind') ?? ''),
		exDate: String(fd.get('exDate') ?? '') || null,
		payDate: String(fd.get('payDate') ?? ''),
		quantity: optionalNumber(fd.get('quantity')),
		perShare: optionalNumber(fd.get('perShare')),
		netAmount: parseBRLAmount(String(fd.get('netAmount') ?? '')) || 0
	};
	if (!d.ticker) return { error: 'Ativo obrigatório' };
	if (!(d.assetType in ASSET_TYPES)) return { error: 'Tipo de ativo inválido' };
	if (!(d.kind in DIVIDEND_KINDS)) return { error: 'Tipo de pagamento inválido' };
	if (!ISO_DATE.test(d.payDate)) return { error: 'Data de pagamento inválida' };
	if (d.exDate && !ISO_DATE.test(d.exDate)) return { error: 'Data com inválida' };
	if (d.netAmount <= 0) return { error: 'Valor líquido inválido' };
	return { d };
}

export const load: PageServerLoad = () => {
	const rows = db
		.select()
		.from(dividends)
		.orderBy(desc(dividends.payDate), desc(dividends.id))
		.all();
	const today = todayISO();
	return { rows, today, summary: summarizeDividends(rows, today) };
};

export const actions: Actions = {
	// Estima no Yahoo o que ainda não foi lançado; falha de um ativo não bloqueia os demais
	estimate: async () => {
		const ops = loadOperations();
		const types = new Map(ops.map((o) => [o.ticker, o.assetType]));
		const tickers = quotableTickers([...types].map(([ticker, assetType]) => ({ ticker, assetType })));
		const results = await Promise.allSettled(tickers.map(fetchDividendEvents));
		const failed = tickers.filter((_, i) => results[i].status === 'rejected');
		const input = tickers.flatMap((ticker, i) => {
			const r = results[i];
			return r.status === 'fulfilled' ? [{ ticker, assetType: types.get(ticker)!, events: r.value }] : [];
		});
		const existing = db
			.select({
				ticker: dividends.ticker,
				kind: dividends.kind,
				payDate: dividends.payDate,
				exDate: dividends.exDate
			})
			.from(dividends)
			.all();
		const rows = estimateDividends(input, ops, existing, todayISO());
		if (rows.length) db.insert(dividends).values(rows.map((r) => ({ ...r, estimated: true }))).run();
		return { added: rows.length, total: rows.reduce((s, r) => s + r.netAmount, 0), failed };
	},

	create: async ({ request }) => {
		const { d, error } = readDividend(await request.formData());
		if (!d) return fail(400, { error });
		db.insert(dividends).values(d).run();
		return { success: true };
	},

	update: async ({ request }) => {
		const fd = await request.formData();
		const id = Number(fd.get('id'));
		if (!id) return fail(400, { error: 'ID inválido' });
		const { d, error } = readDividend(fd);
		if (!d) return fail(400, { error });
		// Editar é confirmar o valor: deixa de ser estimado
		db.update(dividends).set({ ...d, estimated: false }).where(eq(dividends.id, id)).run();
		return { success: true };
	},

	delete: async ({ request }) => {
		const id = Number((await request.formData()).get('id'));
		if (!id) return fail(400, { error: 'ID inválido' });
		db.delete(dividends).where(eq(dividends.id, id)).run();
		return { success: true };
	}
};
