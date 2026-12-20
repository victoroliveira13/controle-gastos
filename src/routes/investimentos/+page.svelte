<script lang="ts">
	import type { EChartsOption } from 'echarts';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import EChart from '$lib/components/EChart.svelte';
	import { formatBRL, formatDate, monthLabel } from '$lib/utils/format';
	import { display } from '$lib/display.svelte';
	import { ASSET_TYPES, isStalePrice, type PricedPosition } from '$lib/investimentos';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const TYPE_COLORS = ['#2552cc', '#157a00', '#d1a44a', '#b23a4e', '#1f6f8c', '#7a4b8f', '#8a4b2a', '#5e7a1e'];

	const fmt = $derived((v: number) => (display.hidden ? '••••••' : formatBRL(v)));
	const fmtQty = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 8 });
	const fmtPct = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

	const fmtSigned = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v));
	const fmtPctSigned = (v: number | null) =>
		v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtPct(Math.abs(v))}`;
	const gainCls = (v: number) => (v > 0 ? 'text-emerald-600' : v < 0 ? 'text-red-600' : 'text-slate-500');
	const priceInput = (v: number | null) =>
		v == null ? '' : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

	let refreshing = $state(false);
	let refreshMsg = $state('');

	const PERIODS = [
		{ label: '6 meses', months: 6 },
		{ label: '12 meses', months: 12 },
		{ label: 'Tudo', months: 0 }
	];
	let evoPeriod = $state(12);
	let evoType = $state('todos');
	let allocType = $state('todos');
	let collapsed = $state<string[]>([]);

	type SortKey = 'ticker' | 'quantity' | 'avgPrice' | 'price' | 'value' | 'gainPct';
	let sortKey = $state<SortKey>('value');
	let sortDir = $state<1 | -1>(-1);

	function sortBy(key: SortKey) {
		if (sortKey === key) sortDir = sortDir === 1 ? -1 : 1;
		else {
			sortKey = key;
			sortDir = key === 'ticker' ? 1 : -1;
		}
	}

	function toggleAll() {
		collapsed = collapsed.length >= byType.length ? [] : byType.map((t) => t.key);
	}

	function toggleClass(key: string) {
		collapsed = collapsed.includes(key) ? collapsed.filter((k) => k !== key) : [...collapsed, key];
	}

	// Sem cotação (price/gainPct nulos) vai para o fim em qualquer sentido
	function compare(a: PricedPosition, b: PricedPosition) {
		const x = a[sortKey];
		const y = b[sortKey];
		if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
		return (typeof x === 'string' ? x.localeCompare(y as string) : x - (y as number)) * sortDir;
	}

	const invested = $derived(data.positions.reduce((s, p) => s + p.cost, 0));
	const worth = $derived(data.positions.reduce((s, p) => s + p.value, 0));
	const gain = $derived(worth - invested);
	// Rentabilidade soma os proventos já recebidos ao ganho de preço
	const totalReturn = $derived(invested ? ((gain + data.dividendsTotal) / invested) * 100 : null);
	// Só os tipos com posição, do maior para o menor
	const byType = $derived(
		Object.entries(ASSET_TYPES)
			.map(([key, label], i) => {
				const positions = data.positions
					.filter((p) => p.assetType === key)
					.sort(compare);
				const cost = positions.reduce((s, p) => s + p.cost, 0);
				const value = positions.reduce((s, p) => s + p.value, 0);
				return { key, label, color: TYPE_COLORS[i], positions, cost, value };
			})
			.filter((t) => t.positions.length)
			.sort((a, b) => b.value - a.value)
	);

	const allCollapsed = $derived(byType.length > 0 && collapsed.length >= byType.length);
	const typeOptions = $derived(byType.map((t) => ({ key: t.key, label: t.label })));

	const evoStart = $derived(evoPeriod ? Math.max(data.evolution.months.length - evoPeriod, 0) : 0);
	const evoSeries = $derived(
		evoType === 'todos'
			? { invested: data.evolution.invested, worth: data.evolution.worth }
			: (data.evolution.byType[evoType] ?? { invested: [], worth: [] })
	);

	const evolutionOption = $derived<EChartsOption>({
		tooltip: { trigger: 'axis', valueFormatter: (v) => (typeof v === 'number' ? formatBRL(v) : '—') },
		grid: { left: 64, right: 16, top: 16, bottom: 44 },
		xAxis: { type: 'category', data: data.evolution.months.slice(evoStart).map(monthLabel), axisLabel: { fontSize: 11 } },
		yAxis: { type: 'value', axisLabel: { formatter: (v: number) => `R$${v.toFixed(0)}`, fontSize: 11 } },
		legend: { data: ['Valor investido', 'Patrimônio'], bottom: 0 },
		series: [
			{
				name: 'Valor investido',
				type: 'bar',
				data: evoSeries.invested.slice(evoStart),
				itemStyle: { color: '#157a00' },
				barMaxWidth: 28
			},
			{
				name: 'Patrimônio',
				type: 'line',
				data: evoSeries.worth.slice(evoStart),
				itemStyle: { color: '#2552cc' },
				showSymbol: false
			}
		]
	});

	// Todas as classes, ou os ativos da classe escolhida
	const allocSlices = $derived(
		allocType === 'todos'
			? byType.map((t) => ({ name: t.label, value: t.value, color: t.color }))
			: (byType.find((t) => t.key === allocType)?.positions ?? []).map((p, i) => ({
					name: p.ticker,
					value: p.value,
					color: TYPE_COLORS[i % TYPE_COLORS.length]
				}))
	);

	const pieOption = $derived<EChartsOption>({
		tooltip: {
			trigger: 'item',
			formatter: (params) => {
				const p = params as { name: string; value: number; percent: number };
				return `${p.name}<br/>${formatBRL(p.value)} (${p.percent.toFixed(1)}%)`;
			}
		},
		legend: { bottom: 0 },
		series: [
			{
				type: 'pie',
				radius: ['42%', '70%'],
				center: ['50%', '45%'],
				data: allocSlices.map((t) => ({ name: t.name, value: t.value, itemStyle: { color: t.color } })),
				label: { show: false },
				emphasis: { label: { show: false } }
			}
		]
	});
</script>

<div class="p-8">
	<div class="mb-7 flex items-center justify-between">
		<h1 class="text-2xl font-bold text-slate-900">Resumo</h1>
		<div class="flex items-center gap-3">
			{#if refreshMsg}
				<span class="text-xs text-slate-500">{refreshMsg}</span>
			{/if}
			<form
				method="POST"
				action="?/refresh"
				use:enhance={() => {
					refreshing = true;
					refreshMsg = '';
					return async ({ result, update }) => {
						refreshing = false;
						if (result.type === 'success') {
							const d = result.data as { refreshed: number; failed: string[] };
							refreshMsg = d.failed.length
								? `${d.refreshed} atualizadas; falhou: ${d.failed.join(', ')}`
								: `${d.refreshed} cotações atualizadas`;
						} else refreshMsg = 'Erro ao atualizar';
						await update({ reset: false });
					};
				}}
			>
				<button
					disabled={refreshing}
					class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
				>
					{refreshing ? 'Atualizando…' : 'Atualizar cotações'}
				</button>
			</form>
			<a
				href={resolve('/investimentos/lancamentos')}
				class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
			>
				+ Novo lançamento
			</a>
		</div>
	</div>

	<div class="mb-7 grid grid-cols-3 gap-5">
		<div class="rounded-xl border border-slate-100 bg-white p-5 shadow-sm">
			<div class="mb-1 text-sm font-medium text-slate-500">Patrimônio</div>
			<div class="text-2xl font-bold text-slate-800">{fmt(worth)}</div>
			<div class="mt-1 text-xs text-slate-400">
				{data.positions.length} ativos em {byType.length} classes{data.pricesDate
					? ` · cotações de ${formatDate(data.pricesDate)}`
					: ''}
			</div>
		</div>
		<div class="rounded-xl border border-slate-100 bg-white p-5 shadow-sm">
			<div class="mb-1 text-sm font-medium text-slate-500">Variação sobre o investido</div>
			<div class="text-2xl font-bold {gainCls(gain)}">
				{fmtSigned(gain)}
				<span class="text-base">({fmtPctSigned(invested ? (gain / invested) * 100 : null)})</span>
			</div>
			<div class="mt-1 text-xs text-slate-400">investido {fmt(invested)} · pelo preço médio</div>
			<div class="mt-0.5 text-xs text-slate-500">
				Rentabilidade com proventos: <span class="font-semibold {gainCls(totalReturn ?? 0)}">{fmtPctSigned(totalReturn)}</span>
			</div>
		</div>
		<div class="rounded-xl border border-slate-100 bg-white p-5 shadow-sm">
			<div class="mb-1 text-sm font-medium text-slate-500">Proventos (12 meses)</div>
			<div class="text-2xl font-bold text-emerald-600">{fmt(data.dividends12m)}</div>
			<div class="mt-1 text-xs text-slate-400">
				média {fmt(data.dividends12m / 12)}/mês · {fmt(data.dividendsTotal)} desde o início
			</div>
		</div>
	</div>

	{#if data.positions.length === 0}
		<div class="rounded-xl border border-slate-100 bg-white py-16 text-center text-sm text-slate-400 shadow-sm">
			Nenhum ativo na carteira.
			<a href={resolve('/investimentos/lancamentos')} class="ml-1 text-indigo-600 hover:underline">Lançar →</a>
		</div>
	{:else}
		<div class="mb-7 grid grid-cols-[3fr_2fr] gap-5">
			<section class="rounded-xl border border-slate-100 bg-white shadow-sm">
				<div class="flex items-center justify-between border-b border-slate-100 px-5 py-2.5">
						<h2 class="font-semibold text-slate-800">Evolução do patrimônio</h2>
						<div class="flex gap-2">
							<select bind:value={evoPeriod} aria-label="Período" class="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 focus:border-indigo-500 focus:outline-none">
								{#each PERIODS as p (p.months)}
									<option value={p.months}>{p.label}</option>
								{/each}
							</select>
							<select bind:value={evoType} aria-label="Classe" class="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 focus:border-indigo-500 focus:outline-none">
								<option value="todos">Todas as classes</option>
								{#each typeOptions as t (t.key)}
									<option value={t.key}>{t.label}</option>
								{/each}
							</select>
						</div>
					</div>
				<div class="p-4"><EChart option={evolutionOption} height="260px" /></div>
			</section>
			<section class="rounded-xl border border-slate-100 bg-white shadow-sm">
				<div class="flex items-center justify-between border-b border-slate-100 px-5 py-2.5">
						<h2 class="font-semibold text-slate-800">
							{allocType === 'todos' ? 'Alocação por classe' : 'Alocação por ativo'}
						</h2>
						<select bind:value={allocType} aria-label="Classe" class="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 focus:border-indigo-500 focus:outline-none">
							<option value="todos">Todas as classes</option>
							{#each typeOptions as t (t.key)}
								<option value={t.key}>{t.label}</option>
							{/each}
						</select>
					</div>
				<div class="p-4"><EChart option={pieOption} height="260px" /></div>
			</section>
		</div>

		<section class="overflow-x-auto rounded-xl border border-slate-100 bg-white shadow-sm">
			<h2 class="flex items-center gap-2 px-5 py-3 font-semibold text-slate-800">
					Meus ativos <span class="text-slate-400">({data.positions.length})</span>
					<button
						type="button"
						onclick={toggleAll}
						title={allCollapsed ? 'Expandir todas as classes' : 'Recolher todas as classes'}
						aria-label={allCollapsed ? 'Expandir todas as classes' : 'Recolher todas as classes'}
						class="ml-auto grid h-7 w-7 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
					>
						<svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
							{#if allCollapsed}
								<path d="m7 15 5 5 5-5M7 9l5-5 5 5" />
							{:else}
								<path d="m7 20 5-5 5 5M7 4l5 5 5-5" />
							{/if}
						</svg>
					</button>
				</h2>
			<table class="w-full text-sm">
				<thead class="bg-slate-50 text-xs text-slate-500">
						<tr>
							{#each [['ticker', 'Ativo', 'left'], ['quantity', 'Quantidade', 'right'], ['avgPrice', 'Preço médio', 'right'], ['price', 'Cotação', 'right'], ['value', 'Valor atual', 'right'], ['gainPct', 'Variação', 'right'], ['value', '% na carteira', 'right']] as [key, label, align], i (i)}
								<th class="px-5 py-2 font-medium {align === 'left' ? 'text-left' : 'text-right'}">
									<button
										type="button"
										onclick={() => sortBy(key as SortKey)}
										class="inline-flex items-center gap-1 hover:text-slate-800"
										aria-label="Ordenar por {label}"
									>
										{label}<span class="text-[10px] {sortKey === key ? 'text-indigo-600' : 'text-transparent'}"
											>{sortDir === 1 ? '▲' : '▼'}</span
										>
									</button>
								</th>
							{/each}
						</tr>
					</thead>
				<tbody>
					{#each byType as t (t.key)}
						<tr class="border-t border-slate-200 bg-slate-50/60">
							<td class="p-0 font-semibold text-slate-700" colspan="4">
									<button
										type="button"
										onclick={() => toggleClass(t.key)}
										aria-expanded={!collapsed.includes(t.key)}
										class="flex w-full cursor-pointer items-center gap-2 px-5 py-2 text-left font-semibold hover:bg-slate-100"
									>
										<span class="w-3 text-xs text-slate-400">{collapsed.includes(t.key) ? '▸' : '▾'}</span>
										<span class="inline-block h-2.5 w-2.5 rounded-sm" style="background: {t.color}"></span>{t.label}
										<span class="text-xs font-normal text-slate-400">({t.positions.length})</span>
									</button>
								</td>
							<td class="px-5 py-2 text-right font-semibold text-slate-700">{fmt(t.value)}</td>
							<td class="px-5 py-2 text-right font-semibold {gainCls(t.value - t.cost)}">
									{fmtPctSigned(t.cost ? ((t.value - t.cost) / t.cost) * 100 : null)}
									<div class="text-xs font-normal">{fmtSigned(t.value - t.cost)}</div>
								</td>
							<td class="px-5 py-2 text-right font-semibold text-slate-700">{fmtPct((t.value / worth) * 100)}</td>
						</tr>
						{#each collapsed.includes(t.key) ? [] : t.positions as p (p.ticker)}
							<tr class="border-t border-slate-100">
								<td class="px-5 py-2 pl-10 font-medium text-slate-800">{p.ticker}</td>
								<td class="px-5 py-2 text-right text-slate-600">{fmtQty(p.quantity)}</td>
								<td class="px-5 py-2 text-right text-slate-600">{fmt(p.avgPrice)}</td>
								<td class="px-5 py-1 text-right">
									{#if display.hidden}
										<span class="text-slate-600">••••••</span>
									{:else}
										<form method="POST" action="?/price" use:enhance={() => async ({ update }) => update({ reset: false })}>
											<input type="hidden" name="ticker" value={p.ticker} />
											<input
												name="price"
												inputmode="decimal"
												placeholder="informar"
												value={priceInput(p.price)}
												onchange={(e) => e.currentTarget.form?.requestSubmit()}
												class="w-24 rounded border border-transparent bg-transparent px-2 py-1 text-right text-sm text-slate-600 hover:border-slate-200 focus:border-indigo-500 focus:bg-white focus:outline-none"
											/>
										</form>
											{#if data.priceDates[p.ticker]}
												{@const stale = isStalePrice(data.priceDates[p.ticker], data.today)}
												<div
													class="pr-2 text-right text-[10px] {stale ? 'font-medium text-amber-600' : 'text-slate-400'}"
													title={stale ? 'Cotação desatualizada: use Atualizar cotações' : ''}
												>
													{stale ? '⚠ ' : ''}{formatDate(data.priceDates[p.ticker])}
												</div>
											{/if}
										{/if}
									</td>
								<td class="px-5 py-2 text-right text-slate-800">{fmt(p.value)}</td>
								<td class="px-5 py-2 text-right {gainCls(p.gain)}">
										{fmtPctSigned(p.gainPct)}
										<div class="text-xs">{fmtSigned(p.gain)}</div>
									</td>
								<td class="px-5 py-2 text-right text-slate-600">{fmtPct((p.value / worth) * 100)}</td>
							</tr>
						{/each}
					{/each}
				</tbody>
			</table>
		</section>
	{/if}
</div>
