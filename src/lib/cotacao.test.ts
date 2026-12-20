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

import { parseYahooDividends } from './cotacao';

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
