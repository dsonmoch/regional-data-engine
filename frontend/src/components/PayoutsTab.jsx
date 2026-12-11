import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Lock, Search, X } from 'lucide-react';
import { apiRequest } from '../api/client';

function escapeCsvField(value) {
    const str = String(value ?? '');
    if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

export default function PayoutsTab({
    canSettle = true,
    projects = [],
    onRefreshPayouts,
    notify,
}) {
    const [allUnpaidRows, setAllUnpaidRows] = useState([]);
    const [allBatches, setAllBatches] = useState([]);
    const [loadingAll, setLoadingAll] = useState(false);
    const [batchSearch, setBatchSearch] = useState('');
    const [submittingSettle, setSubmittingSettle] = useState(false);

    // Modal state for settling an annotator's total unpaid balance across projects
    const [settleTarget, setSettleTarget] = useState(null);
    const [amountInput, setAmountInput] = useState('');
    const [tdsRatePct, setTdsRatePct] = useState(0);
    const [paymentRef, setPaymentRef] = useState('');

    const loadAllPayouts = useCallback(async () => {
        if (!projects.length) {
            setAllUnpaidRows([]);
            setAllBatches([]);
            return;
        }
        setLoadingAll(true);
        try {
            const results = await Promise.all(
                projects.map(async (proj) => {
                    const [unpaidRes, batchRes] = await Promise.all([
                        apiRequest('/payouts/unpaid', { params: { project_id: Number(proj.id) } }).catch(
                            () => ({ unpaid_payouts: [] })
                        ),
                        apiRequest('/payouts/batches', { params: { project_id: Number(proj.id) } }).catch(
                            () => ({ batches: [] })
                        ),
                    ]);
                    return {
                        project: proj,
                        unpaid: unpaidRes.unpaid_payouts || [],
                        batches: batchRes.batches || [],
                    };
                })
            );

            // Aggregate unpaid balances per annotator across all projects
            const byUser = new Map();
            const mergedBatches = [];

            for (const item of results) {
                const projId = Number(item.project.id);
                const projName = item.project.name || `Project #${projId}`;

                for (const u of item.unpaid) {
                    const uid = Number(u.user_id);
                    const rowAmt = Number(u.unpaid_inr || 0);
                    const rowTasks = Number(u.unpaid_tasks || 0);
                    const existing = byUser.get(uid);

                    if (!existing) {
                        byUser.set(uid, {
                            user_id: uid,
                            username: u.username,
                            full_name: u.full_name,
                            upi_id: u.upi_id,
                            unpaid_inr: rowAmt,
                            unpaid_tasks: rowTasks,
                            items: [{ project_id: projId, project_name: projName, unpaid_inr: rowAmt }],
                        });
                    } else {
                        existing.unpaid_inr = Number((existing.unpaid_inr + rowAmt).toFixed(2));
                        existing.unpaid_tasks += rowTasks;
                        if (!existing.upi_id && u.upi_id) existing.upi_id = u.upi_id;
                        existing.items.push({
                            project_id: projId,
                            project_name: projName,
                            unpaid_inr: rowAmt,
                        });
                    }
                }

                for (const b of item.batches) {
                    mergedBatches.push({
                        ...b,
                        project_id: b.project_id ?? projId,
                        project_name: b.project_name || projName,
                    });
                }
            }

            mergedBatches.sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
            setAllUnpaidRows(Array.from(byUser.values()));
            setAllBatches(mergedBatches);
        } finally {
            setLoadingAll(false);
        }
    }, [projects]);

    useEffect(() => {
        loadAllPayouts();
    }, [loadAllPayouts]);

    const openSettleModal = (row) => {
        if (!canSettle) {
            notify('error', 'Owner or payout settlement permission is required.');
            return;
        }
        const defaultGross = Number(row.unpaid_inr || 0);
        setSettleTarget(row);
        setAmountInput(defaultGross.toFixed(2));
        setTdsRatePct(0);
        setPaymentRef('');
    };

    const closeSettleModal = () => {
        if (submittingSettle) return;
        setSettleTarget(null);
        setAmountInput('');
        setTdsRatePct(0);
        setPaymentRef('');
    };

    useEffect(() => {
        if (!settleTarget) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') closeSettleModal();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    });

    const parsedGross = useMemo(() => {
        const val = Number(amountInput);
        return Number.isFinite(val) && val > 0 ? val : 0;
    }, [amountInput]);

    const parsedTdsPct = useMemo(() => {
        const val = Number(tdsRatePct);
        if (!Number.isFinite(val)) return 0;
        return Math.max(0, Math.min(val, 100));
    }, [tdsRatePct]);

    const tdsAmount = useMemo(
        () => Number(((parsedGross * parsedTdsPct) / 100).toFixed(2)),
        [parsedGross, parsedTdsPct]
    );

    const netPayable = useMemo(
        () => Number(Math.max(0, parsedGross - tdsAmount).toFixed(2)),
        [parsedGross, tdsAmount]
    );

    const totalAllUnpaidInr = useMemo(
        () => allUnpaidRows.reduce((sum, r) => sum + Number(r.unpaid_inr || 0), 0),
        [allUnpaidRows]
    );

    const filteredBatches = useMemo(() => {
        const q = batchSearch.trim().toLowerCase();
        if (!q) return allBatches;
        return allBatches.filter((b) =>
            [
                b.id,
                b.full_name,
                b.username,
                b.project_name,
                b.upi_id_snapshot,
                b.payment_ref,
                b.user_id,
            ]
                .filter((field) => field !== undefined && field !== null)
                .some((field) => String(field).toLowerCase().includes(q))
        );
    }, [allBatches, batchSearch]);

    const handleConfirmSettle = async (e) => {
        e.preventDefault();
        if (!settleTarget) return;
        if (!canSettle) {
            notify('error', 'Owner or payout settlement permission is required.');
            return;
        }
        if (parsedGross <= 0) {
            notify('error', 'Enter a valid payout amount greater than ₹0.');
            return;
        }
        if (!paymentRef.trim()) {
            notify('error', 'Enter the UPI UTR / payment reference.');
            return;
        }

        setSubmittingSettle(true);
        try {
            const projectItems = (settleTarget.items || []).filter(
                (it) => Number(it.unpaid_inr || 0) > 0
            );
            const originalTotal = projectItems.reduce(
                (s, it) => s + Number(it.unpaid_inr || 0),
                0
            );
            const scale = originalTotal > 0 ? parsedGross / originalTotal : 1;

            for (let i = 0; i < projectItems.length; i++) {
                const it = projectItems[i];
                const itemGross =
                    i === projectItems.length - 1
                        ? Number(
                            (
                                parsedGross -
                                projectItems
                                    .slice(0, -1)
                                    .reduce(
                                        (acc, prev) =>
                                            acc +
                                            Number(((Number(prev.unpaid_inr || 0) * scale)).toFixed(2)),
                                        0
                                    )
                            ).toFixed(2)
                        )
                        : Number((Number(it.unpaid_inr || 0) * scale).toFixed(2));

                await apiRequest('/payouts/settle', {
                    method: 'POST',
                    body: {
                        project_id: Number(it.project_id),
                        user_id: Number(settleTarget.user_id),
                        payment_ref:
                            projectItems.length > 1
                                ? `${paymentRef.trim()}-${it.project_id}`
                                : paymentRef.trim(),
                        tds_rate_pct: parsedTdsPct,
                        amount_inr: itemGross,
                    },
                });
            }

            notify(
                'success',
                `Settled @${settleTarget.username} across ${projectItems.length} project(s) — Gross ₹${parsedGross.toFixed(2)}, TDS ₹${tdsAmount.toFixed(2)}, Net ₹${netPayable.toFixed(2)}.`
            );

            setSubmittingSettle(false);
            setSettleTarget(null);
            setAmountInput('');
            setTdsRatePct(0);
            setPaymentRef('');
            await Promise.all([loadAllPayouts(), onRefreshPayouts?.()]);
        } catch (err) {
            setSubmittingSettle(false);
            notify('error', err.message);
        }
    };

    const handleExportBatchesCsv = () => {
        if (!filteredBatches.length) {
            notify('error', 'No settled batches available to export.');
            return;
        }

        const headers = [
            'batch_id',
            'project_name',
            'user_id',
            'username',
            'full_name',
            'upi_id',
            'task_count',
            'gross_inr',
            'tds_inr',
            'net_inr',
            'payment_ref',
            'settled_at',
        ];

        const rows = filteredBatches.map((b) =>
            [
                b.id,
                b.project_name || '',
                b.user_id,
                b.username || '',
                b.full_name || '',
                b.upi_id_snapshot || '',
                b.task_count ?? '',
                Number(b.gross_inr ?? 0).toFixed(2),
                Number(b.tds_inr ?? 0).toFixed(2),
                Number(b.net_inr ?? 0).toFixed(2),
                b.payment_ref || '',
                b.settled_at || '',
            ]
                .map(escapeCsvField)
                .join(',')
        );

        const csvContent = [headers.join(','), ...rows].join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', 'payout_batches_all_projects.csv');
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        notify('success', `Exported ${filteredBatches.length} payout batch rows to CSV.`);
    };

    const defaultRowAmount = settleTarget ? Number(settleTarget.unpaid_inr || 0) : 0;

    return (
        <div className="space-y-5">
            {/* Quick Settlement Popup Card */}
            {settleTarget && canSettle && (
                <div
                    className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
                    onClick={closeSettleModal}
                >
                    <form
                        onSubmit={handleConfirmSettle}
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-md bg-[#161821] border border-white/[0.1] rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 text-white"
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <h3 className="text-base font-semibold text-white">
                                    Settle All Balances · {settleTarget.full_name || settleTarget.username}
                                </h3>
                                <p className="text-[11px] font-mono text-[#8e92a4] mt-0.5">
                                    @{settleTarget.username} · {settleTarget.upi_id || 'No UPI ID'}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={closeSettleModal}
                                className="p-1.5 rounded-xl text-[#8e92a4] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="bg-[#101218] border border-white/[0.06] rounded-2xl p-3 space-y-1 text-[11px]">
                            <div className="text-[#8e92a4] font-medium">Included Projects:</div>
                            {(settleTarget.items || []).map((it) => (
                                <div key={it.project_id} className="flex items-center justify-between text-[#d6d9e4]">
                                    <span className="truncate">{it.project_name}</span>
                                    <span className="font-mono text-amber-300">
                                        ₹{Number(it.unpaid_inr || 0).toFixed(2)}
                                    </span>
                                </div>
                            ))}
                        </div>

                        <div className="space-y-3">
                            <div>
                                <div className="flex items-center justify-between text-[11px] text-[#8e92a4] mb-1">
                                    <label>Total Payout Amount (₹)</label>
                                    <button
                                        type="button"
                                        onClick={() => setAmountInput(defaultRowAmount.toFixed(2))}
                                        className="text-blue-300 hover:text-blue-200 cursor-pointer"
                                    >
                                        Reset to ₹{defaultRowAmount.toFixed(2)}
                                    </button>
                                </div>
                                <input
                                    required
                                    type="number"
                                    step="0.01"
                                    min="0.01"
                                    value={amountInput}
                                    onChange={(e) => setAmountInput(e.target.value)}
                                    className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs font-mono text-white"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div>
                                    <label className="block text-[11px] text-[#8e92a4] mb-1">
                                        TDS % (default 0%)
                                    </label>
                                    <input
                                        type="number"
                                        step="0.1"
                                        min="0"
                                        max="100"
                                        value={tdsRatePct}
                                        onChange={(e) => setTdsRatePct(e.target.value)}
                                        className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs font-mono text-white"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[11px] text-[#8e92a4] mb-1">
                                        Quick TDS Presets
                                    </label>
                                    <div className="flex items-center gap-1.5">
                                        {[0, 1, 2, 10].map((preset) => (
                                            <button
                                                key={preset}
                                                type="button"
                                                onClick={() => setTdsRatePct(preset)}
                                                className={`flex-1 py-2.5 rounded-xl text-[11px] font-mono cursor-pointer transition ${parsedTdsPct === preset
                                                    ? 'bg-emerald-600 text-white font-semibold'
                                                    : 'bg-[#0e1016] text-[#c5c9d6] border border-white/[0.08] hover:border-white/[0.2]'
                                                    }`}
                                            >
                                                {preset}%
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            <div>
                                <label className="block text-[11px] text-[#8e92a4] mb-1">
                                    UPI UTR / Payment Reference
                                </label>
                                <input
                                    required
                                    placeholder="e.g. UTR434219881201"
                                    value={paymentRef}
                                    onChange={(e) => setPaymentRef(e.target.value)}
                                    className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs font-mono text-white"
                                />
                            </div>
                        </div>

                        <div className="bg-[#1e212e] rounded-2xl px-4 py-3 text-xs space-y-1.5">
                            <div className="flex items-center justify-between">
                                <span className="text-[#8e92a4]">Gross Amount</span>
                                <span className="font-mono font-semibold text-white">
                                    ₹{parsedGross.toFixed(2)}
                                </span>
                            </div>
                            <div className="flex items-center justify-between">
                                <span className="text-[#8e92a4]">TDS ({parsedTdsPct}%)</span>
                                <span className="font-mono text-rose-300">
                                    -₹{tdsAmount.toFixed(2)}
                                </span>
                            </div>
                            <div className="flex items-center justify-between pt-1.5 border-t border-white/[0.08]">
                                <span className="font-medium text-white">Net Payable</span>
                                <span className="font-mono font-bold text-emerald-400">
                                    ₹{netPayable.toFixed(2)}
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-2.5 pt-1">
                            <button
                                type="button"
                                disabled={submittingSettle}
                                onClick={closeSettleModal}
                                className="px-4 py-2 rounded-xl bg-[#252836] hover:bg-[#313547] disabled:opacity-50 text-xs font-medium text-[#c5c9d6] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={submittingSettle}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                            >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{submittingSettle ? 'Settling...' : 'Confirm Settlement'}</span>
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {!canSettle && (
                <div className="bg-[#161821] border border-amber-500/20 rounded-[24px] p-4 sm:px-5 flex items-center gap-3 text-xs text-amber-300">
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>
                        Payout settlement is restricted. Ask the Owner to grant you the{' '}
                        <strong className="text-white">Settle Payouts &amp; TDS</strong> permission if you need
                        to disburse funds.
                    </span>
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
                <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h2 className="text-base font-medium text-white">
                                Total Unpaid Balances ({allUnpaidRows.length})
                            </h2>
                            <p className="text-[11px] text-[#8e92a4]">
                                All projects combined · Total due:{' '}
                                <strong className="text-amber-300 font-mono">
                                    ₹{totalAllUnpaidInr.toFixed(2)}
                                </strong>
                            </p>
                        </div>
                        <span className="text-[11px] text-[#8e92a4]">Default TDS: 0%</span>
                    </div>

                    {allUnpaidRows.map((u) => (
                        <div
                            key={u.user_id}
                            className="rounded-2xl bg-[#1e212e] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                        >
                            <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold text-white truncate">
                                        {u.full_name} (@{u.username})
                                    </span>
                                    <span className="text-[10px] font-mono text-[#8e92a4]">
                                        {(u.items || []).map((it) => it.project_name).join(', ')}
                                    </span>
                                </div>
                                <div className="text-[11px] text-[#8e92a4] font-mono truncate">
                                    {u.upi_id || 'No UPI ID'} · {u.unpaid_tasks} tasks
                                </div>
                            </div>
                            <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                                <span className="font-semibold text-amber-300 font-mono">
                                    ₹{Number(u.unpaid_inr || 0).toFixed(2)}
                                </span>
                                {canSettle && (
                                    <button
                                        type="button"
                                        onClick={() => openSettleModal(u)}
                                        className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-3.5 py-1.5 rounded-xl text-xs cursor-pointer transition"
                                    >
                                        Settle
                                    </button>
                                )}
                            </div>
                        </div>
                    ))}

                    {!loadingAll && allUnpaidRows.length === 0 && (
                        <div className="text-xs text-[#8e92a4] py-4 text-center">
                            No unpaid balances across any project.
                        </div>
                    )}
                </div>

                <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-medium text-white">
                            Settled Batches · All Projects ({filteredBatches.length})
                        </h2>
                        <div className="flex items-center gap-2 w-full sm:w-auto">
                            <div className="relative flex items-center flex-1 sm:w-44">
                                <Search className="w-3.5 h-3.5 text-[#8e92a4] left-2.5 absolute" />
                                <input
                                    value={batchSearch}
                                    onChange={(e) => setBatchSearch(e.target.value)}
                                    placeholder="Search UTR / project..."
                                    className="w-full bg-[#0e1016] border border-white/[0.08] rounded-full pl-8 pr-3 py-1.5 text-[11px] text-white"
                                />
                            </div>
                            <button
                                type="button"
                                onClick={handleExportBatchesCsv}
                                className="bg-[#252836] hover:bg-[#313547] text-white px-3 py-1.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                            >
                                <Download className="w-3 h-3 text-emerald-400" />
                                CSV
                            </button>
                        </div>
                    </div>

                    {filteredBatches.map((b) => {
                        const grossVal = Number(b.gross_inr ?? 0);
                        const tdsVal = Number(b.tds_inr ?? 0);
                        const netVal = Number(b.net_inr ?? 0);
                        const tdsPct = grossVal > 0 ? Math.round((tdsVal / grossVal) * 1000) / 10 : 0;

                        return (
                            <div
                                key={b.id}
                                className="bg-[#1e212e] rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                            >
                                <div className="min-w-0">
                                    <div className="font-semibold text-white truncate">
                                        {b.full_name || b.username || `User #${b.user_id}`} ·{' '}
                                        <span className="text-blue-300 font-normal">{b.project_name || ''}</span>
                                    </div>
                                    <div className="text-[11px] text-[#8e92a4] font-mono truncate">
                                        UTR: {b.payment_ref} · TDS {tdsPct}% (₹{tdsVal.toFixed(2)})
                                    </div>
                                </div>
                                <div className="flex sm:flex-col items-center sm:items-end justify-between shrink-0">
                                    <div className="font-semibold text-emerald-400">
                                        ₹{netVal.toFixed(2)}
                                    </div>
                                    <div className="text-[10px] text-[#8e92a4]">
                                        Gross ₹{grossVal.toFixed(2)}
                                    </div>
                                </div>
                            </div>
                        );
                    })}

                    {!loadingAll && filteredBatches.length === 0 && (
                        <div className="text-xs text-[#8e92a4] py-4 text-center">
                            No matching settled batches across projects.
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}