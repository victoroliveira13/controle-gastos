import { describe, it, expect } from 'vitest';
import { parseYahooChart } from './cotacao';

describe('parseYahooChart', () => {
	it('pega o preço e a data do pregão no fuso da bolsa', () => {
		// 2026-12-18 17:30 BRT = 20:30 UTC
		const json = { chart: { result: [{ meta: { regularMarketPrice: 40.69, regularMarketTime: 1797628200, gmtoffset: -10800 } }] } };
		expect(parseYahooChart(json)).toEqual({ price: 40.69, date: '2026-12-18' });
	});

	it('ticker inexistente (result nulo) vira erro com a mensagem do Yahoo', () => {
		const json = { chart: { result: null, error: { description: 'No data found, symbol may be delisted' } } };
		expect(() => parseYahooChart(json)).toThrow('No data found');
	});

	it('preço zerado ou ausente vira erro', () => {
		expect(() => parseYahooChart({ chart: { result: [{ meta: { regularMarketPrice: 0, regularMarketTime: 1 } }] } })).toThrow();
		expect(() => parseYahooChart({})).toThrow();
	});
});

import { parseYahooCloseOn, parseYahooDividends, parseYahooMonthly } from './cotacao';

describe('parseYahooDividends', () => {
	it('converte os eventos para data ex e valor por cota', () => {
		const json = { chart: { result: [{ meta: { gmtoffset: -10800 }, events: { dividends: { '1796130000': { amount: 1.17, date: 1796130000 } } } }] } };
		expect(parseYahooDividends(json)).toEqual([{ exDate: '2026-12-01', amount: 1.17 }]);
	});

	it('ativo sem proventos ou resposta vazia devolve lista vazia', () => {
		expect(parseYahooDividends({ chart: { result: [{ meta: {} }] } })).toEqual([]);
		expect(parseYahooDividends({})).toEqual([]);
	});
});

describe('parseYahooMonthly', () => {
	// 2024-03-01, 2024-05-01 e 2024-06-01 (00:00 BRT); desdobramento 2:1 em 2024-04-16
	const base = { meta: { gmtoffset: -10800 }, timestamp: [1709262000, 1714532400, 1717210800], indicators: { quote: [{ close: [10, 12, 13] }] } };
	const withSplit = { ...base, events: { splits: { a: { date: 1713272400, numerator: 2, denominator: 1 } } } };

	it('devolve o ajuste do desdobramento nos meses anteriores a ele', () => {
		const r = parseYahooMonthly({ chart: { result: [withSplit] } });
		expect(r).toEqual([
			{ ym: '2024-03', close: 20 },
			{ ym: '2024-05', close: 12 },
			{ ym: '2024-06', close: 13 }
		]);
	});

	it('com barra parcial do mês corrente repetida, vale a última', () => {
		const dup = { ...base, timestamp: [1717210800, 1718000000], indicators: { quote: [{ close: [13, 14] }] } };
		expect(parseYahooMonthly({ chart: { result: [dup] } })).toEqual([{ ym: '2024-06', close: 14 }]);
	});

	it('ignora fechamento nulo e resposta vazia', () => {
		const nulo = { ...base, indicators: { quote: [{ close: [null, 12, 13] }] } };
		expect(parseYahooMonthly({ chart: { result: [nulo] } })).toHaveLength(2);
		expect(parseYahooMonthly({})).toEqual([]);
	});
});

describe('parseYahooCloseOn', () => {
	// 2026-01-02, 2026-01-05, 2026-01-06 (00:00 BRT... horário de pregão em UTC)
	const json = { chart: { result: [{ meta: { gmtoffset: -10800 }, timestamp: [1767358800, 1767618000, 1767704400], indicators: { quote: [{ close: [39.15, 39.72, 39.96] }] } }] } };

	it('data de pregão devolve o próprio fechamento', () => {
		expect(parseYahooCloseOn(json, '2026-01-05')).toEqual({ date: '2026-01-05', close: 39.72 });
	});

	it('fim de semana ou feriado usa o último pregão anterior', () => {
		expect(parseYahooCloseOn(json, '2026-01-04')).toEqual({ date: '2026-01-02', close: 39.15 });
	});

	it('data anterior a qualquer pregão devolve null', () => {
		expect(parseYahooCloseOn(json, '2025-12-01')).toBeNull();
	});
});
