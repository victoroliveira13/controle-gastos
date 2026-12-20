import type { PageServerLoad, Actions } from './$types';
import { db } from '$lib/server/db/index';
import { assetOperations } from '$lib/server/db/schema';
import { desc, eq } from 'drizzle-orm';
import { fail } from '@sveltejs/kit';
import { parseBRLAmount } from '$lib/utils/format';
import { ASSET_TYPES, OPERATION_TYPES, type OperationType } from '$lib/investimentos';
import { loadPositions } from '$lib/server/investimentos';

function readOperation(fd: FormData) {
	const op = {
		ticker: String(fd.get('ticker') ?? '').trim().toUpperCase(),
		assetType: String(fd.get('assetType') ?? ''),
		type: OPERATION_TYPES.includes(String(fd.get('type')) as OperationType)
			? (String(fd.get('type')) as OperationType)
			: ('buy' as const),
		date: String(fd.get('date') ?? ''),
		quantity: parseBRLAmount(String(fd.get('quantity') ?? '')) || 0,
		price: parseBRLAmount(String(fd.get('price') ?? '')) || 0
	};
	if (op.type === 'adjust') op.price = 0;
	if (!op.ticker) return { error: 'Ativo obrigatório' };
	if (!(op.assetType in ASSET_TYPES)) return { error: 'Tipo de ativo inválido' };
	if (!/^\d{4}-\d{2}-\d{2}$/.test(op.date)) return { error: 'Data inválida' };
	if (op.type === 'adjust' ? op.quantity === 0 : op.quantity <= 0) return { error: 'Quantidade inválida' };
	if (op.type !== 'adjust' && op.price <= 0) return { error: 'Preço inválido' };
	return { op };
}

// Grava e recalcula as posições na mesma transação: venda acima da posição desfaz a gravação
function writeChecked(write: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => void) {
	try {
		db.transaction((tx) => {
			write(tx);
			loadPositions(tx);
		});
	} catch (e) {
		return fail(400, { error: (e as Error).message });
	}
	return { success: true };
}

export const load: PageServerLoad = () => {
	const rows = db
		.select()
		.from(assetOperations)
		.orderBy(desc(assetOperations.date), desc(assetOperations.id))
		.all();
	return { rows };
};

export const actions: Actions = {
	create: async ({ request }) => {
		const { op, error } = readOperation(await request.formData());
		if (!op) return fail(400, { error });
		return writeChecked((tx) => tx.insert(assetOperations).values(op).run());
	},

	update: async ({ request }) => {
		const fd = await request.formData();
		const id = Number(fd.get('id'));
		if (!id) return fail(400, { error: 'ID inválido' });
		const { op, error } = readOperation(fd);
		if (!op) return fail(400, { error });
		return writeChecked((tx) => tx.update(assetOperations).set(op).where(eq(assetOperations.id, id)).run());
	},

	delete: async ({ request }) => {
		const id = Number((await request.formData()).get('id'));
		if (!id) return fail(400, { error: 'ID inválido' });
		// Apagar uma compra pode deixar uma venda posterior sem lastro
		return writeChecked((tx) => tx.delete(assetOperations).where(eq(assetOperations.id, id)).run());
	}
};
