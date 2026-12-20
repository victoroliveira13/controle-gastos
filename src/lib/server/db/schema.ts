import { integer, primaryKey, sqliteTable, text, real } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const categoryGroups = sqliteTable('category_groups', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	code: text('code').notNull().unique(),
	name: text('name').notNull(),
	isIncome: integer('is_income', { mode: 'boolean' }).notNull().default(false)
});

export const categories = sqliteTable('categories', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	groupId: integer('group_id')
		.notNull()
		.references(() => categoryGroups.id),
	code: text('code').notNull().unique(),
	name: text('name').notNull(),
	isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
	isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true)
});

export const budgets = sqliteTable('budgets', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	categoryId: integer('category_id')
		.notNull()
		.references(() => categories.id),
	month: text('month').notNull(), // YYYY-MM
	amount: real('amount').notNull().default(0),
	createdAt: text('created_at')
		.notNull()
		.default(sql`(datetime('now'))`)
});

export const settings = sqliteTable('settings', {
	key: text('key').primaryKey(),
	value: text('value').notNull()
});

export const monthlyNotes = sqliteTable('monthly_notes', {
	month: text('month').primaryKey(), // YYYY-MM
	imprevisto: text('imprevisto').default(''),
	superfluous: text('superfluous').default(''),
	coverage: text('coverage').default(''),
	observations: text('observations').default(''),
	updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`)
});

export const transactions = sqliteTable('transactions', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	categoryId: integer('category_id')
		.notNull()
		.references(() => categories.id),
	amount: real('amount').notNull(),
	type: text('type', { enum: ['income', 'expense'] }).notNull(),
	date: text('date').notNull(), // YYYY-MM-DD
	description: text('description'),
	// Parcela quitada (YYYY-MM), quando difere do mês do pagamento (adiantamento/amortização). Não move o gasto de mês.
	refMonth: text('ref_month'),
	// Desconto obtido por pagar antes do vencimento (R$). Informativo: amount já é o valor pago.
	discount: real('discount').notNull().default(0),
	// Meta para onde vai o dinheiro guardado (só em lançamentos de investimento). Soma no guardado da meta.
	goalId: integer('goal_id').references(() => goals.id),
	createdAt: text('created_at')
		.notNull()
		.default(sql`(datetime('now'))`)
});

// Metas financeiras (reserva, compras, casamento, imóvel...)
export const goals = sqliteTable('goals', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	name: text('name').notNull(),
	targetAmount: real('target_amount').notNull(),
	savedAmount: real('saved_amount').notNull().default(0),
	targetDate: text('target_date'), // YYYY-MM
	priority: integer('priority').notNull().default(1),
	notes: text('notes'),
	createdAt: text('created_at')
		.notNull()
		.default(sql`(datetime('now'))`)
});


// Investimentos: sem cadastro de ativo; ticker e tipo vêm de cada operação
export const assetOperations = sqliteTable('asset_operations', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	ticker: text('ticker').notNull(),
	assetType: text('asset_type').notNull(), // chave de ASSET_TYPES
	type: text('type', { enum: ['buy', 'sell', 'adjust'] }).notNull(),
	date: text('date').notNull(), // YYYY-MM-DD
	quantity: real('quantity').notNull(), // negativa só em ajuste (grupamento)
	price: real('price').notNull(), // 0 em ajuste
	createdAt: text('created_at')
		.notNull()
		.default(sql`(datetime('now'))`)
});

export const dividends = sqliteTable('dividends', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	ticker: text('ticker').notNull(),
	assetType: text('asset_type').notNull(), // chave de ASSET_TYPES
	kind: text('kind').notNull(), // chave de DIVIDEND_KINDS
	exDate: text('ex_date'), // data com, YYYY-MM-DD
	payDate: text('pay_date').notNull(), // YYYY-MM-DD; futura = a receber
	quantity: real('quantity'),
	perShare: real('per_share'),
	// Valor que caiu na conta (JCP já com IR descontado)
	netAmount: real('net_amount').notNull(),
	// Calculado a partir do Yahoo (valor bruto, data de pagamento aproximada); some ao confirmar editando
	estimated: integer('estimated', { mode: 'boolean' }).notNull().default(false),
	createdAt: text('created_at')
		.notNull()
		.default(sql`(datetime('now'))`)
});

// Cotação atual informada à mão (sem integração com cotação)
export const assetPrices = sqliteTable('asset_prices', {
	ticker: text('ticker').primaryKey(),
	price: real('price').notNull(),
	updatedAt: text('updated_at').notNull() // YYYY-MM-DD
});

// Fechamento mensal do Yahoo, usado só para o patrimônio histórico do Resumo
export const assetPriceHistory = sqliteTable(
	'asset_price_history',
	{
		ticker: text('ticker').notNull(),
		ym: text('ym').notNull(), // YYYY-MM
		close: real('close').notNull()
	},
	(t) => [primaryKey({ columns: [t.ticker, t.ym] })]
);
