<script lang="ts">
	import { enhance } from '$app/forms';
	import { formatBRL, formatDate, todayISO } from '$lib/utils/format';
	import { display } from '$lib/display.svelte';
	import { ASSET_TYPES, filterOperations, operationTotals } from '$lib/investimentos';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const fmt = $derived((v: number) => (display.hidden ? '••••••' : formatBRL(v)));
	const fmtQty = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 8 });
	const toInput = (v: number) => String(v).replace('.', ',');
	const typeLabel = (t: string) => ASSET_TYPES[t as keyof typeof ASSET_TYPES] ?? t;

	type Row = (typeof data.rows)[0];

	const OP_LABEL = { buy: 'Compra', sell: 'Venda', adjust: 'Ajuste' };
	const OP_STYLE = {
		buy: 'bg-emerald-50 text-emerald-700',
		sell: 'bg-red-50 text-red-700',
		adjust: 'bg-amber-50 text-amber-700'
	};

	let modalOpen = $state(false);
	let editing = $state<Row | null>(null);
	// Duplicar: novo lançamento com os campos de outro, menos a data
	let template = $state<Row | null>(null);
	const base = $derived(editing ?? template);
	let deleting = $state<Row | null>(null);
	let error = $state('');
		let opType = $state<'buy' | 'sell' | 'adjust'>('buy');

	let fTicker = $state('');
	let fType = $state('');
	let fOp = $state('');
	let fFrom = $state('');
	let fTo = $state('');

	const filtered = $derived(
		filterOperations(data.rows, { ticker: fTicker, assetType: fType, type: fOp, from: fFrom, to: fTo })
	);
	const types = $derived(Object.entries(ASSET_TYPES).filter(([key]) => data.rows.some((r) => r.assetType === key)));
	const totals = $derived(operationTotals(filtered));
	const hasFilter = $derived(!!(fTicker || fType || fOp || fFrom || fTo));

	function clearFilters() {
		fTicker = fType = fOp = fFrom = fTo = '';
	}

	// Preço sugerido: fechamento do dia; só preenche campo vazio ou já preenchido por uma sugestão
	let suggestion = $state('');
	let autoFilled = false;
	let suggestSeq = 0;

	async function suggestPrice(form: HTMLFormElement) {
		const field = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).value;
		const price = form.elements.namedItem('price') as HTMLInputElement;
		const seq = ++suggestSeq;
		if (editing || field('type') === 'adjust' || !field('ticker') || !field('date')) return;
		const qs = new URLSearchParams({ ticker: field('ticker'), assetType: field('assetType'), date: field('date') });
		const found: { date: string; close: number } | null = await fetch(`/investimentos/lancamentos/preco?${qs}`)
			.then((res) => res.json())
			.catch(() => null);
		if (seq !== suggestSeq) return;
		suggestion = found ? `fechamento de ${formatDate(found.date)}` : '';
		if (found && (price.value === '' || autoFilled)) {
			price.value = toInput(Math.round(found.close * 100) / 100);
			autoFilled = true;
		}
	}

	function openCreate() {
		suggestion = '';
		autoFilled = false;
		editing = null;
		template = null;
		opType = 'buy';
		error = '';
		modalOpen = true;
	}

	function openDuplicate(r: Row) {
		openCreate();
		template = r;
		opType = r.type;
	}

	function openEdit(r: Row) {
		editing = r;
		template = null;
		opType = r.type;
		error = '';
		modalOpen = true;
	}

	const inputCls =
		'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none';
</script>

<div class="p-8">
	<div class="mb-6 flex items-center justify-between">
		<h1 class="text-2xl font-bold text-slate-900">Lançamentos</h1>
		<button
			onclick={openCreate}
			class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
		>
			+ Novo lançamento
		</button>
	</div>

	<div class="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-100 bg-white p-4 shadow-sm">
		<label class="text-xs text-slate-500">
			<span class="mb-1 block">Ativo</span>
			<input bind:value={fTicker} placeholder="Buscar ticker" class="{inputCls} w-36 uppercase" />
		</label>
		<label class="text-xs text-slate-500">
			<span class="mb-1 block">Tipo de ativo</span>
			<select bind:value={fType} class="{inputCls} w-40">
				<option value="">Todos</option>
				{#each types as [key, label] (key)}
					<option value={key}>{label}</option>
				{/each}
			</select>
		</label>
		<label class="text-xs text-slate-500">
			<span class="mb-1 block">Operação</span>
			<select bind:value={fOp} class="{inputCls} w-32">
				<option value="">Todas</option>
				<option value="buy">Compra</option>
				<option value="sell">Venda</option>
				<option value="adjust">Ajuste</option>
			</select>
		</label>
		<label class="text-xs text-slate-500">
			<span class="mb-1 block">De</span>
			<input type="date" bind:value={fFrom} class="{inputCls} w-40" />
		</label>
		<label class="text-xs text-slate-500">
			<span class="mb-1 block">Até</span>
			<input type="date" bind:value={fTo} class="{inputCls} w-40" />
		</label>
		{#if hasFilter}
			<button onclick={clearFilters} class="pb-2 text-sm text-indigo-600 hover:underline">Limpar filtros</button>
		{/if}
	</div>

	{#if error && !modalOpen}
		<p class="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>
	{/if}

	<section class="overflow-hidden rounded-xl border border-slate-100 bg-white shadow-sm">
		<table class="w-full text-sm">
			<thead class="bg-slate-50 text-xs text-slate-500">
				<tr>
					<th class="px-4 py-2 text-left font-medium">Data</th>
					<th class="px-4 py-2 text-left font-medium">Ativo</th>
					<th class="px-4 py-2 text-left font-medium">Tipo de ativo</th>
					<th class="px-4 py-2 text-left font-medium">Operação</th>
					<th class="px-4 py-2 text-right font-medium">Quantidade</th>
					<th class="px-4 py-2 text-right font-medium">Preço</th>
					<th class="px-4 py-2 text-right font-medium">Total</th>
					<th class="px-4 py-2"></th>
				</tr>
			</thead>
			<tbody>
				{#each filtered as r (r.id)}
					<tr class="border-t border-slate-100">
						<td class="px-4 py-2 text-slate-600">{formatDate(r.date)}</td>
						<td class="px-4 py-2 font-semibold text-slate-800">{r.ticker}</td>
						<td class="px-4 py-2 text-slate-600">{typeLabel(r.assetType)}</td>
						<td class="px-4 py-2">
							<span
								class="rounded px-1.5 py-0.5 text-xs font-medium {OP_STYLE[r.type]}"
								>{OP_LABEL[r.type]}</span
							>
						</td>
						<td class="px-4 py-2 text-right text-slate-700">{fmtQty(r.quantity)}</td>
						<td class="px-4 py-2 text-right text-slate-700">{r.type === 'adjust' ? '—' : fmt(r.price)}</td>
						<td class="px-4 py-2 text-right font-medium text-slate-800">
							{r.type === 'adjust' ? '—' : fmt(r.quantity * r.price)}
						</td>
						<td class="px-4 py-2 text-right whitespace-nowrap">
							<button onclick={() => openDuplicate(r)} title="Duplicar" class="text-xs text-slate-400 hover:text-indigo-600">⧉</button>
							<button onclick={() => openEdit(r)} class="ml-2 text-xs text-slate-400 hover:text-indigo-600">✏️</button>
							<button onclick={() => (deleting = r)} class="ml-2 text-xs text-slate-400 hover:text-red-600">🗑️</button>
						</td>
					</tr>
				{:else}
					<tr>
						<td colspan="8" class="px-4 py-10 text-center text-slate-400">
							{#if hasFilter}
								Nenhum lançamento com esses filtros.
								<button onclick={clearFilters} class="ml-1 text-indigo-600 hover:underline">Limpar →</button>
							{:else}
								Nenhum lançamento.
								<button onclick={openCreate} class="ml-1 text-indigo-600 hover:underline">Lançar →</button>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
			{#if filtered.length}
				<tfoot class="border-t border-slate-200 bg-slate-50 text-sm font-medium text-slate-700">
					<tr>
						<td class="px-4 py-2" colspan="3">
							{totals.count} {totals.count === 1 ? 'lançamento' : 'lançamentos'}{hasFilter ? ' no filtro' : ''}
						</td>
						<td class="px-4 py-2 text-right" colspan="2">Comprado</td>
						<td class="px-4 py-2 text-right text-emerald-700" colspan="2">{fmt(totals.bought)}</td>
						<td></td>
					</tr>
					<tr>
						<td colspan="3"></td>
						<td class="px-4 pb-2 text-right" colspan="2">Vendido</td>
						<td class="px-4 pb-2 text-right text-red-700" colspan="2">{fmt(totals.sold)}</td>
						<td></td>
					</tr>
				</tfoot>
			{/if}
		</table>
	</section>
</div>

{#if modalOpen}
	<div class="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
		<div class="w-96 rounded-xl bg-white p-6 shadow-xl">
			<h3 class="mb-4 text-base font-semibold text-slate-900">
				{editing ? 'Editar lançamento' : 'Novo lançamento'}
			</h3>
			<form
				method="POST"
				action={editing ? '?/update' : '?/create'}
				class="space-y-3"
				onchange={(e) => {
					if (['ticker', 'assetType', 'date', 'type'].includes((e.target as HTMLInputElement).name))
						suggestPrice(e.currentTarget);
				}}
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
				<div class="grid grid-cols-2 gap-3">
					<label class="block text-sm">
						<span class="mb-1 block text-slate-600">Operação</span>
						<select name="type" bind:value={opType} class={inputCls}>
							<option value="buy">Compra</option>
							<option value="sell">Venda</option>
							<option value="adjust">Ajuste</option>
						</select>
					</label>
					<label class="block text-sm">
						<span class="mb-1 block text-slate-600">Data</span>
						<input name="date" type="date" required value={editing?.date ?? todayISO()} class={inputCls} />
					</label>
				</div>
				<div class="grid grid-cols-2 gap-3">
					<label class="block text-sm">
						<span class="mb-1 block text-slate-600">Ativo</span>
						<input
							name="ticker"
							required
							placeholder="ITSA4"
							value={base?.ticker ?? ''}
							class="{inputCls} uppercase"
						/>
					</label>
					<label class="block text-sm">
						<span class="mb-1 block text-slate-600">Tipo de ativo</span>
						<select name="assetType" required class={inputCls}>
							{#each Object.entries(ASSET_TYPES) as [key, label] (key)}
								<option value={key} selected={base?.assetType === key}>{label}</option>
							{/each}
						</select>
					</label>
				</div>
				<div class="grid grid-cols-2 gap-3">
					<label class="block text-sm">
						<span class="mb-1 block text-slate-600">Quantidade</span>
						<input
							name="quantity"
							required
							inputmode="decimal"
							value={base ? toInput(base.quantity) : ''}
							class={inputCls}
						/>
					</label>
					<label class="block text-sm">
						<span class="mb-1 block text-slate-600">Preço unitário (R$)</span>
						<input
							name="price"
							required={opType !== 'adjust'}
							disabled={opType === 'adjust'}
							inputmode="decimal"
							value={base ? toInput(base.price) : ''}
							oninput={() => (autoFilled = false)}
							class={inputCls}
						/>
					</label>
				</div>
				{#if suggestion && !editing}
					<p class="text-xs text-slate-400">Preço sugerido: {suggestion}. Edite se foi outro.</p>
				{/if}
				{#if opType === 'adjust'}
					<p class="text-xs text-slate-400">
						Bonificação, desdobramento ou grupamento: informe a quantidade que entra (ou negativa, que sai). O custo total não muda.
					</p>
				{/if}
				{#if error}
					<p class="text-sm text-red-600">{error}</p>
				{/if}
				<div class="flex justify-end gap-3 pt-2">
					<button
						type="button"
						onclick={() => (modalOpen = false)}
						class="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50"
						>Cancelar</button
					>
					<button
						type="submit"
						class="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
					>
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
			<h3 class="mb-2 text-base font-semibold text-slate-900">Excluir lançamento?</h3>
			<p class="mb-5 text-sm text-slate-500">
				{OP_LABEL[deleting.type]} de {deleting.ticker} em {formatDate(deleting.date)}
				será removida.
			</p>
			<div class="flex justify-end gap-3">
				<button
					onclick={() => (deleting = null)}
					class="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50"
					>Cancelar</button
				>
				<form
					method="POST"
					action="?/delete"
					use:enhance={() => {
						return async ({ result, update }) => {
							deleting = null;
							error = result.type === 'failure' ? ((result.data?.error as string) ?? 'Erro ao excluir') : '';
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
