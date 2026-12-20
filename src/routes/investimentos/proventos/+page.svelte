<script lang="ts">
	import { enhance } from '$app/forms';
	import type { EChartsOption } from 'echarts';
	import EChart from '$lib/components/EChart.svelte';
	import { formatBRL, formatDate, monthLabel } from '$lib/utils/format';
	import { display } from '$lib/display.svelte';
	import { ASSET_TYPES, DIVIDEND_KINDS, dividendSeries, summarizeDividends } from '$lib/investimentos';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const fmt = $derived((v: number) => (display.hidden ? '••••••' : formatBRL(v)));
	const fmtNum = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 8 });
	const toInput = (v: number | null) => (v == null ? '' : String(v).replace('.', ','));
	const typeLabel = (t: string) => ASSET_TYPES[t as keyof typeof ASSET_TYPES] ?? t;
	const kindLabel = (k: string) => DIVIDEND_KINDS[k as keyof typeof DIVIDEND_KINDS] ?? k;

	const meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
	let fType = $state('');
	let fTicker = $state('');

	const types = $derived(Object.entries(ASSET_TYPES).filter(([key]) => data.rows.some((r) => r.assetType === key)));
	const tickers = $derived(
		[...new Set(data.rows.filter((r) => !fType || r.assetType === fType).map((r) => r.ticker))].sort()
	);
	const rows = $derived(
		data.rows.filter((r) => (!fType || r.assetType === fType) && (!fTicker || r.ticker === fTicker))
	);
	const s = $derived(summarizeDividends(rows, data.today));

	let chartMonths = $state(12);
	let yearly = $state(false);
	let showAllTickers = $state(false);
	const chart = $derived(dividendSeries(rows, data.today, chartMonths, yearly));
	const chartLabel = (k: string) => (yearly ? k : monthLabel(k));
	const PIE_COLORS = ['#2552cc', '#157a00', '#d1a44a', '#b23a4e', '#1f6f8c', '#7a4b8f', '#8a4b2a', '#5e7a1e'];

	const labelValor = (p: { value?: unknown }) =>
		typeof p.value === 'number' && p.value > 0 ? p.value.toFixed(2).replace('.', ',') : '';

	const evolutionOption = $derived<EChartsOption>({
		tooltip: { trigger: 'axis', valueFormatter: (v) => (typeof v === 'number' ? formatBRL(v) : '—') },
		legend: { data: ['Recebidos', 'A receber'], bottom: 0 },
		grid: { left: 60, right: 16, top: 16, bottom: 40 },
		xAxis: { type: 'category', data: chart.months.map(chartLabel), axisLabel: { fontSize: 11 } },
		yAxis: { type: 'value', axisLabel: { formatter: (v: number) => `R$${v.toFixed(0)}`, fontSize: 11 } },
		series: [
			{ name: 'Recebidos', type: 'bar', stack: 'p', data: chart.received, itemStyle: { color: '#2552cc' }, barMaxWidth: 28, label: { show: !display.hidden, position: 'top', fontSize: 10, formatter: labelValor }, },
			{
				name: 'A receber',
				type: 'bar',
				stack: 'p',
				data: chart.toReceive,
				itemStyle: { color: '#2552cc', opacity: 0.3 },
				barMaxWidth: 28,
				label: { show: !display.hidden, position: 'top', fontSize: 10, formatter: labelValor },
			}
		]
	});

	const pieOption = $derived<EChartsOption>({
		tooltip: {
			trigger: 'item',
			formatter: (params) => {
				const p = params as { name: string; value: number; percent: number };
				return `${p.name}<br/>${formatBRL(p.value)} (${p.percent.toFixed(1)}%)`;
			}
		},
		series: [
			{
				type: 'pie',
				radius: ['42%', '70%'],
				data: s.byTicker12m.map((t, i) => ({
					name: t.ticker,
					value: t.value,
					itemStyle: { color: PIE_COLORS[i % PIE_COLORS.length] }
				})),
				label: { show: false },
				emphasis: { label: { show: false } }
			}
		]
	});

	type Row = (typeof data.rows)[0];

	let tab = $state<'todos' | 'recebidos' | 'a_receber'>('recebidos');

	function monthLong(ym: string) {
		const [y, m] = ym.split('-').map(Number);
		return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
	}

	// Mais recente primeiro nos recebidos; mais próximo primeiro nos a receber
	const groups = $derived.by(() => {
		const byMonth: Record<string, Row[]> = {};
		for (const r of rows) {
			if (tab !== 'todos' && (r.payDate <= data.today) !== (tab === 'recebidos')) continue;
			(byMonth[r.payDate.slice(0, 7)] ??= []).push(r);
		}
		const list = Object.entries(byMonth).map(([ym, rows]) => ({
			ym,
			rows,
			total: rows.reduce((sum, r) => sum + r.netAmount, 0)
		}));
		list.sort((a, b) => b.ym.localeCompare(a.ym));
		return tab === 'a_receber' ? list.reverse() : list;
	});

	let modalOpen = $state(false);
	let editing = $state<Row | null>(null);
	let deleting = $state<Row | null>(null);
	let error = $state('');
	let estimating = $state(false);
	let estimateMsg = $state('');

	function openCreate() {
		editing = null;
		error = '';
		modalOpen = true;
	}

	function openEdit(r: Row) {
		editing = r;
		error = '';
		modalOpen = true;
	}

	const inputCls =
		'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none';
</script>

<div class="p-8">
	<div class="mb-7 flex items-center justify-between">
		<h1 class="text-2xl font-bold text-slate-900">Proventos</h1>
		<div class="flex items-center gap-3">
			{#if estimateMsg}
				<span class="text-xs text-slate-500">{estimateMsg}</span>
			{/if}
			<form
				method="POST"
				action="?/estimate"
				use:enhance={() => {
					estimating = true;
					estimateMsg = '';
					return async ({ result, update }) => {
						estimating = false;
						if (result.type === 'success') {
							const d = result.data as { added: number; total: number; failed: string[] };
							const base = d.added ? `${d.added} lançados (${formatBRL(d.total)})` : 'Nenhum provento novo';
							estimateMsg = d.failed.length ? `${base}; falhou: ${d.failed.join(', ')}` : base;
						} else estimateMsg = 'Erro ao buscar';
						await update({ reset: false });
					};
				}}
			>
				<button
					disabled={estimating}
					class="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
				>
					{estimating ? 'Buscando…' : 'Buscar proventos'}
				</button>
			</form>
			<button
				onclick={openCreate}
				class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
			>
				+ Novo provento
			</button>
		</div>
	</div>

	<div class="mb-4 flex flex-wrap items-center gap-3">
		<select bind:value={fType} onchange={() => (fTicker = '')} aria-label="Tipo de ativo" class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 focus:border-indigo-500 focus:outline-none">
			<option value="">Todos os tipos</option>
			{#each types as [key, label] (key)}
				<option value={key}>{label}</option>
			{/each}
		</select>
		<select bind:value={fTicker} aria-label="Ativo" class="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 focus:border-indigo-500 focus:outline-none">
			<option value="">Todos os ativos</option>
			{#each tickers as t (t)}
				<option value={t}>{t}</option>
			{/each}
		</select>
		{#if fType || fTicker}
			<button onclick={() => ((fType = ''), (fTicker = ''))} class="text-sm text-indigo-600 hover:underline">
				Limpar filtros
			</button>
		{/if}
	</div>

	<div class="mb-7 grid grid-cols-[1fr_3fr] gap-5">
		<section class="rounded-xl border border-slate-100 bg-white shadow-sm">
			<h2 class="px-5 pt-4 font-semibold text-slate-800">Resumo</h2>
			<div class="border-b border-slate-100 px-5 py-4">
				<div class="mb-1 text-sm font-medium text-slate-500">Média mensal (últ. 12 meses)</div>
				<div class="text-2xl font-bold text-slate-800">{fmt(s.average12m)}</div>
			</div>
			<div class="border-b border-slate-100 px-5 py-4">
				<div class="mb-1 text-sm font-medium text-slate-500">Total últimos 12 meses</div>
				<div class="text-2xl font-bold text-slate-800">{fmt(s.total12m)}</div>
			</div>
			<div class="border-b border-slate-100 px-5 py-4">
				<div class="mb-1 text-sm font-medium text-slate-500">Total da carteira</div>
				<div class="text-2xl font-bold text-slate-800">{fmt(s.total)}</div>
				{#if s.toReceive > 0}
					<div class="mt-1 text-xs text-slate-400">+ {fmt(s.toReceive)} a receber</div>
				{/if}
			</div>
			<div class="px-5 py-4">
				<div class="mb-1 text-sm font-medium text-slate-500">Distribuição por ativo (12 meses)</div>
				{#if s.byTicker12m.length}
					<EChart option={pieOption} height="160px" />
					<ul class="mt-2 space-y-1 text-xs">
						{#each showAllTickers ? s.byTicker12m : s.byTicker12m.slice(0, 3) as t, i (t.ticker)}
							<li class="flex items-center gap-2 text-slate-600">
								<span class="h-2.5 w-2.5 rounded-sm" style="background: {PIE_COLORS[i % PIE_COLORS.length]}"></span>
								<span class="font-semibold">{t.ticker}</span>
								<span class="ml-auto">{((t.value / s.total12m) * 100).toFixed(1)}%</span>
							</li>
						{/each}
					</ul>
						{#if s.byTicker12m.length > 3}
							<button onclick={() => (showAllTickers = !showAllTickers)} class="mt-2 text-xs text-indigo-600 hover:underline">
								{showAllTickers ? 'Ver menos' : `Ver todos (${s.byTicker12m.length})`}
							</button>
						{/if}
					{:else}
						<div class="grid h-40 place-items-center text-sm text-slate-400">Sem proventos ainda.</div>
				{/if}
			</div>
		</section>
		<section class="rounded-xl border border-slate-100 bg-white shadow-sm">
			<div class="flex items-center justify-between border-b border-slate-100 px-5 py-2.5">
					<h2 class="font-semibold text-slate-800">Evolução de proventos</h2>
					<div class="flex gap-2">
						<select bind:value={yearly} aria-label="Agrupamento" class="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 focus:border-indigo-500 focus:outline-none">
							<option value={false}>Mensal</option>
							<option value={true}>Anual</option>
						</select>
						{#if !yearly}
							<select bind:value={chartMonths} aria-label="Janela" class="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 focus:border-indigo-500 focus:outline-none">
								<option value={12}>12 meses</option>
								<option value={24}>24 meses</option>
								<option value={36}>36 meses</option>
							</select>
						{/if}
					</div>
				</div>
			{#if rows.length}
				<div class="p-4"><EChart option={evolutionOption} height="320px" /></div>
				<div class="flex gap-3 px-5 pb-4 text-sm">
					<div class="flex flex-1 justify-between rounded-lg border border-slate-200 px-3 py-2">
						<span class="text-slate-500">Total recebido (12 meses)</span>
						<span class="font-semibold text-slate-800">{fmt(s.total12m)}</span>
					</div>
					<div class="flex flex-1 justify-between rounded-lg border border-slate-200 px-3 py-2">
						<span class="text-slate-500">Total a receber</span>
						<span class="font-semibold text-slate-800">{fmt(s.toReceive)}</span>
					</div>
				</div>
			{:else}
				<div class="grid min-h-72 place-items-center text-sm text-slate-400">
					Nenhum provento recebido ainda.
				</div>
			{/if}
		</section>
	</div>

	<section class="mb-7 overflow-hidden rounded-xl border border-slate-100 bg-white shadow-sm">
		<h2 class="px-5 py-3 font-semibold text-slate-800">Histórico mensal (R$)</h2>
		<table class="w-full text-sm">
			<thead class="bg-slate-50 text-xs text-slate-500">
				<tr>
					<th class="px-3 py-2 text-left font-medium">Ano</th>
					{#each meses as m (m)}
						<th class="px-3 py-2 text-right font-medium">{m}</th>
					{/each}
					<th class="px-3 py-2 text-right font-medium">Média</th>
					<th class="px-3 py-2 text-right font-medium">Total</th>
				</tr>
			</thead>
			<tbody>
				{#each s.history as h (h.year)}
					<tr class="border-t border-slate-100">
						<td class="px-3 py-2 font-semibold text-slate-700">{h.year}</td>
						{#each h.byMonth as v, i (i)}
							<td class="px-3 py-2 text-right text-slate-600">{display.hidden ? '•••' : fmtNum(v)}</td>
						{/each}
						<td class="px-3 py-2 text-right font-medium text-slate-700">{fmt(h.average)}</td>
						<td class="px-3 py-2 text-right font-semibold text-slate-800">{fmt(h.total)}</td>
					</tr>
				{:else}
					<tr>
						<td colspan="15" class="px-3 py-6 text-center text-slate-400">Nenhum provento registrado.</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>

	<section class="overflow-hidden rounded-xl border border-slate-100 bg-white shadow-sm">
		<h2 class="px-5 pt-3 font-semibold text-slate-800">Proventos por ativo</h2>
		<div class="flex gap-6 border-b border-slate-100 px-5">
			{#each [['recebidos', 'Recebidos'], ['a_receber', 'A receber'], ['todos', 'Todos']] as [key, label] (key)}
				<button
					onclick={() => (tab = key as typeof tab)}
					class="-mb-px border-b-2 py-2.5 text-xs font-semibold tracking-wide uppercase transition-colors
					       {tab === key ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-slate-400 hover:text-slate-700'}"
				>
					{label}
				</button>
			{/each}
		</div>
		{#each groups as g (g.ym)}
			<div class="px-5 pt-5">
				<div class="flex items-baseline justify-between border-b-2 border-indigo-600 pb-1.5">
					<h3 class="text-sm font-bold text-slate-800 uppercase">{monthLong(g.ym)}</h3>
					<span class="text-sm font-bold text-slate-800">Total: {fmt(g.total)}</span>
				</div>
				<table class="w-full text-sm">
					<thead class="text-xs text-slate-500">
						<tr>
							<th class="py-2 text-left font-medium">Produto</th>
							<th class="py-2 text-left font-medium">Tipo de evento</th>
							<th class="py-2 text-left font-medium">Tipo de ativo</th>
							<th class="py-2 text-right font-medium">Quantidade</th>
							<th class="py-2 text-right font-medium">Valor por cota</th>
							<th class="py-2 text-right font-medium">Data com</th>
							<th class="py-2 text-right font-medium">Pagamento</th>
							<th class="py-2 text-right font-medium">Valor líquido</th>
							<th class="py-2"></th>
						</tr>
					</thead>
					<tbody>
						{#each g.rows as r (r.id)}
							<tr class="border-t border-slate-100">
								<td class="py-2 font-semibold text-slate-800">{r.ticker}</td>
								<td class="py-2 text-slate-600">
									{kindLabel(r.kind)}
									{#if r.estimated}
										<span
											class="ml-1 rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-700"
											title="Estimado pelo Yahoo (valor bruto, pagamento aproximado). Edite para confirmar.">estimado</span
										>
									{/if}
								</td>
								<td class="py-2 text-slate-600">{typeLabel(r.assetType)}</td>
								<td class="py-2 text-right text-slate-600">{r.quantity == null ? '—' : fmtNum(r.quantity)}</td>
								<td class="py-2 text-right text-slate-600">{r.perShare == null ? '—' : fmtNum(r.perShare)}</td>
								<td class="py-2 text-right text-slate-600">{r.exDate ? formatDate(r.exDate) : '—'}</td>
								<td class="py-2 text-right text-slate-600">{formatDate(r.payDate)}</td>
								<td class="py-2 text-right font-medium text-slate-800">{fmt(r.netAmount)}</td>
								<td class="py-2 pl-3 text-right whitespace-nowrap">
									<button onclick={() => openEdit(r)} class="text-xs text-slate-400 hover:text-indigo-600">✏️</button>
									<button onclick={() => (deleting = r)} class="ml-2 text-xs text-slate-400 hover:text-red-600">🗑️</button>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			<div class="px-5 py-8 text-center text-sm text-slate-400">
				{tab === 'recebidos' ? 'Nenhum provento recebido.' : tab === 'a_receber' ? 'Nenhum provento a receber.' : 'Nenhum provento.'}
			</div>
		{/each}
		<div class="pb-3"></div>
	</section>
</div>

{#if modalOpen}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
		<div class="w-[28rem] rounded-xl bg-white p-6 shadow-xl">
			<h3 class="mb-4 text-base font-semibold text-slate-900">{editing ? 'Editar provento' : 'Novo provento'}</h3>
			<form
				method="POST"
				action={editing ? '?/update' : '?/create'}
				class="space-y-3"
				use:enhance={() => {
					return async ({ result, update }) => {
						if (result.type === 'failure') {
							error = (result.data?.error as string) ?? 'Erro ao salvar';
							return;
						}
						modalOpen = false;
						await update();
					};
				}}
			>
				{#if editing}
					<input type="hidden" name="id" value={editing.id} />
				{/if}
				<div class="grid grid-cols-3 gap-3">
					<label class="block text-sm">
						<span class="mb-1 block text-slate-600">Ativo</span>
						<input name="ticker" required placeholder="HGLG11" value={editing?.ticker ?? ''} class="{inputCls} uppercase" />
					</label>
					<label class="block text-sm">
						<span class="mb-1 block text-slate-600">Tipo de ativo</span>
						<select name="assetType" required class={inputCls}>
							{#each Object.entries(ASSET_TYPES) as [key, label] (key)}
								<option value={key} selected={editing?.assetType === key}>{label}</option>
							{/each}
						</select>
					</label>
					<label class="block text-sm">
						<span class="mb-1 block text-slate-600">Pagamento</span>
						<select name="kind" required class={inputCls}>
							{#each Object.entries(DIVIDEND_KINDS) as [key, label] (key)}
								<option value={key} selected={editing?.kind === key}>{label}</option>
							{/each}
						</select>
					</label>
				</div>
				<div class="grid grid-cols-2 gap-3">
					<label class="block text-sm">
						<span class="mb-1 block text-slate-600">Data com <span class="text-slate-400">(opcional)</span></span>
						<input name="exDate" type="date" value={editing?.exDate ?? ''} class={inputCls} />
					</label>
					<label class="block text-sm">
						<span class="mb-1 block text-slate-600">Data pagamento</span>
						<input name="payDate" type="date" required value={editing?.payDate ?? data.today} class={inputCls} />
					</label>
				</div>
				<div class="grid grid-cols-3 gap-3">
					<label class="block text-sm">
						<span class="mb-1 block text-slate-600">Quantidade</span>
						<input name="quantity" inputmode="decimal" value={toInput(editing?.quantity ?? null)} class={inputCls} />
					</label>
					<label class="block text-sm">
						<span class="mb-1 block text-slate-600">Valor por cota</span>
						<input name="perShare" inputmode="decimal" value={toInput(editing?.perShare ?? null)} class={inputCls} />
					</label>
					<label class="block text-sm">
						<span class="mb-1 block text-slate-600">Líquido (R$)</span>
						<input name="netAmount" required inputmode="decimal" value={toInput(editing?.netAmount ?? null)} class={inputCls} />
					</label>
				</div>
				<p class="text-xs text-slate-400">Líquido é o que caiu na conta (JCP já sem o IR). Data futura conta como a receber.</p>
				{#if error}
					<p class="text-sm text-red-600">{error}</p>
				{/if}
				<div class="flex justify-end gap-3 pt-2">
					<button
						type="button"
						onclick={() => (modalOpen = false)}
						class="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50">Cancelar</button
					>
					<button type="submit" class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
						Salvar
					</button>
				</div>
			</form>
		</div>
	</div>
{/if}

{#if deleting}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
		<div class="w-80 rounded-xl bg-white p-6 shadow-xl">
			<h3 class="mb-2 text-base font-semibold text-slate-900">Excluir provento?</h3>
			<p class="mb-5 text-sm text-slate-500">
				{kindLabel(deleting.kind)} de {deleting.ticker} pago em {formatDate(deleting.payDate)} será removido.
			</p>
			<div class="flex justify-end gap-3">
				<button
					onclick={() => (deleting = null)}
					class="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50">Cancelar</button
				>
				<form
					method="POST"
					action="?/delete"
					use:enhance={() => {
						return async ({ update }) => {
							deleting = null;
							await update();
						};
					}}
				>
					<input type="hidden" name="id" value={deleting.id} />
					<button type="submit" class="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
						>Excluir</button
					>
				</form>
			</div>
		</div>
	</div>
{/if}
