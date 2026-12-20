import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { fetchCloseOn, quotableTickers } from '$lib/server/investimentos';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Sugestão de preço ao lançar: fechamento do Yahoo; sem sugestão (null) não é erro para a tela
export const GET: RequestHandler = async ({ url }) => {
	const ticker = (url.searchParams.get('ticker') ?? '').trim().toUpperCase();
	const assetType = url.searchParams.get('assetType') ?? '';
	const date = url.searchParams.get('date') ?? '';
	if (!ticker || !ISO_DATE.test(date) || !quotableTickers([{ ticker, assetType }]).length) return json(null);
	try {
		return json(await fetchCloseOn(ticker, date));
	} catch {
		return json(null);
	}
};
