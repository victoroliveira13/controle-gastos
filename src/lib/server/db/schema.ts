import { integer, sqliteTable, text, real } from 'drizzle-orm/sqlite-core';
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

