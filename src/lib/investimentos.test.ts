import { describe, it, expect } from 'vitest';
import { calcPositions, dividendSeries, worthByMonth, estimateDividends, isStalePrice, filterOperations, investedByMonth, operationTotals, summarizeDividends, withPrices, type Operation } from './investimentos';

const op = (o: Partial<Operation>): Operation => ({
	ticker: 'ITSA4',
	assetType: 'acao',
	type: 'buy',
	date: '2026-01-10',
	quantity: 10,
	price: 10,
	...o
});

describe('calcPositions', () => {
	it('preço médio pondera as compras', () => {
		const [p] = calcPositions([op({ quantity: 10, price: 10 }), op({ quantity: 30, price: 14 })]);
		expect(p.quantity).toBe(40);
		expect(p.cost).toBe(520);
		expect(p.avgPrice).toBe(13);
	});

	it('venda mantém o preço médio e reduz o custo', () => {
		const [p] = calcPositions([
			op({ quantity: 10, price: 10 }),
			op({ quantity: 10, price: 20 }),
			op({ type: 'sell', quantity: 5, price: 50 })
		]);
		expect(p.quantity).toBe(15);
		expect(p.avgPrice).toBe(15);
		expect(p.cost).toBe(225);
	});

	it('posição zerada some e recompra começa novo preço médio', () => {
		expect(calcPositions([op({}), op({ type: 'sell' })])).toEqual([]);
		const [p] = calcPositions([op({}), op({ type: 'sell' }), op({ quantity: 2, price: 30 })]);
		expect(p.avgPrice).toBe(30);
	});

	it('recusa venda maior que a posição', () => {
		expect(() => calcPositions([op({ quantity: 5 }), op({ type: 'sell', quantity: 6 })])).toThrow();
	});
});

describe('summarizeDividends', () => {
	const rows = [
		{ ticker: 'HGLG11', payDate: '2025-12-15', netAmount: 100 }, // fora dos 12 meses
		{ ticker: 'HGLG11', payDate: '2026-01-15', netAmount: 50 },
		{ ticker: 'ITSA4', payDate: '2026-03-01', netAmount: 30 },
		{ ticker: 'ITSA4', payDate: '2027-01-02', netAmount: 20 } // a receber
	];
	const s = summarizeDividends(rows, '2026-12-20');

	it('separa recebido, 12 meses e a receber', () => {
		expect(s.total).toBe(180);
		expect(s.total12m).toBe(80);
		expect(s.average12m).toBeCloseTo(80 / 12);
		expect(s.toReceive).toBe(20);
	});

	it('gráfico vai de 12 meses atrás até o último mês a receber', () => {
		expect(s.chart.months[0]).toBe('2026-01');
		expect(s.chart.months.at(-1)).toBe('2027-01');
		expect(s.chart.toReceive.at(-1)).toBe(20);
	});

	it('média do ano corrente divide pelos meses já passados', () => {
		const y2026 = s.history.find((h) => h.year === 2026)!;
		expect(y2026.total).toBe(80);
		expect(y2026.average).toBeCloseTo(80 / 12);
		expect(summarizeDividends(rows, '2026-03-10').history[0].average).toBeCloseTo(80 / 3);
	});
});

describe('investedByMonth', () => {
	it('acumula o custo mês a mês e desconta a venda', () => {
		const r = investedByMonth(
			[
				op({ date: '2026-01-10', quantity: 10, price: 10 }),
				op({ date: '2026-03-05', quantity: 10, price: 20 }),
				op({ date: '2026-03-20', type: 'sell', quantity: 10, price: 30 })
			],
			'2026-04'
		);
		expect(r.months).toEqual(['2026-01', '2026-02', '2026-03', '2026-04']);
		expect(r.invested).toEqual([100, 100, 150, 150]);
	});

	it('sem operações não tem meses', () => {
		expect(investedByMonth([], '2026-04').months).toEqual([]);
	});
});

describe('ajuste (bonificação, desdobramento, grupamento)', () => {
	it('desdobramento aumenta a quantidade e baixa o preço médio sem mudar o custo', () => {
		const [p] = calcPositions([op({ quantity: 10, price: 10 }), op({ type: 'adjust', quantity: 10, price: 0 })]);
		expect(p.quantity).toBe(20);
		expect(p.cost).toBe(100);
		expect(p.avgPrice).toBe(5);
	});

	it('grupamento reduz a quantidade e sobe o preço médio', () => {
		const [p] = calcPositions([op({ quantity: 10, price: 10 }), op({ type: 'adjust', quantity: -9, price: 0 })]);
		expect(p.quantity).toBe(1);
		expect(p.avgPrice).toBe(100);
	});

	it('ajuste negativo não passa da posição', () => {
		expect(() => calcPositions([op({ quantity: 5 }), op({ type: 'adjust', quantity: -6, price: 0 })])).toThrow();
	});
});

describe('withPrices', () => {
	const [p] = calcPositions([op({ quantity: 10, price: 10 })]);

	it('valor atual é quantidade x cotação e a variação é sobre o custo', () => {
		const [r] = withPrices([p], { ITSA4: 12 });
		expect(r.value).toBe(120);
		expect(r.gain).toBe(20);
		expect(r.gainPct).toBe(20);
	});

	it('sem cotação o valor cai para o custo', () => {
		const [r] = withPrices([p], {});
		expect(r.price).toBeNull();
		expect(r.value).toBe(100);
		expect(r.gain).toBe(0);
	});
});

describe('estimateDividends', () => {
	const ops = [
		op({ ticker: 'HGLG11', assetType: 'fii', date: '2026-01-10', quantity: 10, price: 100 }),
		op({ ticker: 'ITUB4', date: '2026-01-10', quantity: 100, price: 30 }),
		op({ ticker: 'ITUB4', date: '2026-12-01', quantity: 50, price: 30 }) // comprada na data ex: sem direito
	];
	const events = [
		{ ticker: 'HGLG11', assetType: 'fii', events: [{ exDate: '2026-12-01', amount: 1.1 }] },
		{ ticker: 'ITUB4', assetType: 'acao', events: [{ exDate: '2026-12-01', amount: 0.1 }] }
	];

	it('FII vira rendimento sem IR e a quantidade é a do dia anterior à data ex', () => {
		const r = estimateDividends(events, ops, [], '2026-12-10');
		const fii = r.find((x) => x.ticker === 'HGLG11')!;
		expect(fii).toMatchObject({ kind: 'rendimento', quantity: 10, netAmount: 11, payDate: '2026-12-15' });
		expect(r.find((x) => x.ticker === 'ITUB4')!.quantity).toBe(100);
	});

	it('pagamento estimado nunca fica no passado: sem lançamento na B3, é a receber', () => {
		const late = [{ ticker: 'ITUB4', assetType: 'acao', events: [{ exDate: '2026-09-23', amount: 0.1 }] }];
		expect(estimateDividends(late, ops, [], '2026-12-20')[0].payDate).toBe('2026-12-21');
	});

	it('buscar de novo não duplica o que a própria busca já lançou', () => {
		const late = [{ ticker: 'ITUB4', assetType: 'acao', events: [{ exDate: '2026-09-23', amount: 0.1 }] }];
		const first = estimateDividends(late, ops, [], '2026-12-20');
		expect(first).toHaveLength(1);
		const saved = first.map((r) => ({ ticker: r.ticker, kind: r.kind, payDate: r.payDate, exDate: r.exDate }));
		expect(estimateDividends(late, ops, saved, '2026-12-20')).toEqual([]);
	});

	it('ação que costuma pagar JCP é estimada líquida de 15%', () => {
		const existing = [{ ticker: 'ITUB4', kind: 'jcp', payDate: '2026-06-01' }];
		const r = estimateDividends(events, ops, existing, '2026-12-20');
		expect(r.find((x) => x.ticker === 'ITUB4')).toMatchObject({ kind: 'jcp', netAmount: 8.5 });
	});

	it('não repete o que já foi lançado numa janela de 45 dias depois da data ex', () => {
		const existing = [{ ticker: 'HGLG11', kind: 'rendimento', payDate: '2026-12-15' }];
		const r = estimateDividends(events, ops, existing, '2026-12-20');
		expect(r.find((x) => x.ticker === 'HGLG11')).toBeUndefined();
	});

	it('ignora eventos antigos e ativos que não tinha na data ex', () => {
		const old = [{ ticker: 'HGLG11', assetType: 'fii', events: [{ exDate: '2026-01-05', amount: 1 }] }];
		expect(estimateDividends(old, ops, [], '2026-12-20')).toEqual([]);
		const before = [{ ticker: 'HGLG11', assetType: 'fii', events: [{ exDate: '2026-12-05', amount: 1 }] }];
		expect(estimateDividends(before, [], [], '2026-12-20')).toEqual([]);
	});
});

describe('investedByMonth por classe', () => {
	const ops = [
		op({ date: '2026-01-10', quantity: 10, price: 10 }),
		op({ ticker: 'HGLG11', assetType: 'fii', date: '2026-02-10', quantity: 1, price: 200 })
	];

	it('filtra pela classe mantendo os meses da carteira toda', () => {
		const all = investedByMonth(ops, '2026-02');
		const fii = investedByMonth(ops, '2026-02', 'fii');
		expect(all.invested).toEqual([100, 300]);
		expect(fii.months).toEqual(all.months);
		expect(fii.invested).toEqual([0, 200]);
	});
});

describe('filterOperations e operationTotals', () => {
	const rows = [
		op({ ticker: 'ITSA4', date: '2026-01-10', quantity: 10, price: 10 }),
		op({ ticker: 'ITUB4', date: '2026-02-10', type: 'sell', quantity: 2, price: 30 }),
		op({ ticker: 'HGLG11', assetType: 'fii', date: '2026-03-10', quantity: 1, price: 200 }),
		op({ ticker: 'ITSA4', date: '2026-03-15', type: 'adjust', quantity: 10, price: 0 })
	];

	it('busca o ticker por trecho, sem diferenciar maiúsculas', () => {
		expect(filterOperations(rows, { ticker: 'it' })).toHaveLength(3);
		expect(filterOperations(rows, { ticker: 'itsa' })).toHaveLength(2);
	});

	it('combina classe, operação e período com datas inclusivas', () => {
		expect(filterOperations(rows, { assetType: 'fii' })).toHaveLength(1);
		expect(filterOperations(rows, { type: 'sell' })).toHaveLength(1);
		expect(filterOperations(rows, { from: '2026-02-10', to: '2026-03-10' })).toHaveLength(2);
		expect(filterOperations(rows, {})).toHaveLength(4);
	});

	it('totaliza compras e vendas em R$ e ignora o ajuste no dinheiro', () => {
		expect(operationTotals(rows)).toEqual({ bought: 300, sold: 60, count: 4 });
	});
});

describe('dividendSeries', () => {
	const rows = [
		{ ticker: 'A', payDate: '2024-03-10', netAmount: 5 },
		{ ticker: 'A', payDate: '2026-11-10', netAmount: 7 },
		{ ticker: 'B', payDate: '2027-01-10', netAmount: 3 }
	];

	it('mensal: janela de N meses até o último mês a receber', () => {
		const r = dividendSeries(rows, '2026-12-20', 24);
		expect(r.months[0]).toBe('2025-01');
		expect(r.months.at(-1)).toBe('2027-01');
		expect(r.received[r.months.indexOf('2026-11')]).toBe(7);
		expect(r.toReceive.at(-1)).toBe(3);
	});

	it('anual: do primeiro ano com provento até o último, ignorando a janela', () => {
		const r = dividendSeries(rows, '2026-12-20', 12, true);
		expect(r.months).toEqual(['2024', '2025', '2026', '2027']);
		expect(r.received).toEqual([5, 0, 7, 0]);
		expect(r.toReceive).toEqual([0, 0, 0, 3]);
	});
});

describe('isStalePrice', () => {
	it('tolera fim de semana e dá como velha acima de 4 dias', () => {
		expect(isStalePrice('2026-12-18', '2026-12-21')).toBe(false);
		expect(isStalePrice('2026-12-16', '2026-12-21')).toBe(true);
	});
});

describe('worthByMonth', () => {
	const ops = [
		op({ date: '2026-01-10', quantity: 10, price: 10 }),
		op({ date: '2026-03-10', quantity: 10, price: 20 })
	];
	const history = { ITSA4: { '2026-01': 12, '2026-02': 15, '2026-03': 18 } };

	it('quantidade do mês x fechamento, com cotação atual no mês corrente', () => {
		expect(worthByMonth(ops, history, { ITSA4: 25 }, '2026-04')).toEqual([120, 150, 360, 500]);
	});

	it('mês sem fechamento usa o último anterior; sem histórico vale o custo', () => {
		const h = { ITSA4: { '2026-01': 12 } };
		expect(worthByMonth(ops, h, {}, '2026-03')).toEqual([120, 120, 240]);
		expect(worthByMonth(ops, {}, {}, '2026-03')).toEqual([100, 100, 300]);
	});
});
