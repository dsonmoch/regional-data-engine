import { useMemo, useState } from 'react';
import { Download, Lock, Search } from 'lucide-react';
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
    projectId,
    unpaidPayouts,
    payoutBatches,
    onRefreshPayouts,
    notify,
}) {
    const [settleForm, setSettleForm] = useState({
        argilla_user_id: '',
        payment_ref: '',
        tds_rate_pct: 0,
    });
    const [batchSearch, setBatchSearch] = useState('');

    const selectedUnpaidRow = unpaidPayouts.find(
        (u) => u.argilla_user_id === settleForm.argilla_user_id.trim()
    );
    const previewGross = selectedUnpaidRow ? Number(selectedUnpaidRow.unpaid_amount_inr || 0) : 0;
    const previewTdsPct = Math.max(0, Math.min(Number(settleForm.tds_rate_pct || 0), 100));
    const previewTdsAmt = Number(((previewGross * previewTdsPct) / 100).toFixed(2));
    const previewNetAmt = Number((previewGross - previewTdsAmt).toFixed(2));

    const filteredBatches = useMemo(() => {
        const q = batchSearch.trim().toLowerCase();
        if (!q) return payoutBatches;
        return payoutBatches.filter((b) =>
            [
                b.batch_id,
                b.full_name,
                b.username,
                b.upi_id,
                b.payment_ref,
                b.argilla_user_id,
            ]
                .filter(Boolean)
                .some((field) => String(field).toLowerCase().includes(q))
        );
    }, [payoutBatches, batchSearch]);

    const handleSettlePayout = async (e) => {
        e.preventDefault();
        if (!canSettle) {
            notify('error', 'Owner or payout settlement permission is required.');
            return;
        }
        try {
            const res = await apiRequest('/payouts/settle', {
                method: 'POST',
                body: {
                    project_id: Number(projectId),
                    argilla_user_id: settleForm.argilla_user_id.trim(),
                    payment_ref: settleForm.payment_ref.trim(),
                    tds_rate_pct: Number(settleForm.tds_rate_pct || 0),
                },
            });
            if (res.status === 'settled') {
                notify(
                    'success',
                    `Batch #${res.batch_id} settled — Gross ₹${res.gross_amount_inr}, TDS (${res.tds_rate_pct}%) ₹${res.tds_amount_inr}, Net ₹${res.net_amount_inr}.`
                );
            } else {
                notify('error', `Settlement returned: ${res.status}`);
            }
            setSettleForm({ argilla_user_id: '', payment_ref: '', tds_rate_pct: 0 });
            await onRefreshPayouts();
        } catch (err) {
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
            'project_id',
            'argilla_user_id',
            'username',
            'full_name',
            'upi_id',
            'task_count',
            'gross_amount_inr',
            'tds_rate_pct',
            'tds_amount_inr',
            'net_amount_inr',
            'payment_ref',
            'paid_at',
        ];

        const rows = filteredBatches.map((b) =>
            [
                b.batch_id,
                b.project_id ?? projectId,
                b.argilla_user_id,
                b.username || '',
                b.full_name || '',
                b.upi_id || '',
                b.task_count ?? '',
                Number(b.gross_amount_inr ?? b.amount_inr ?? 0).toFixed(2),
                Number(b.tds_rate_pct ?? 0).toFixed(2),
                Number(b.tds_amount_inr ?? 0).toFixed(2),
                Number(b.net_amount_inr ?? b.amount_inr ?? 0).toFixed(2),
                b.payment_ref || '',
                b.paid_at || '',
            ]
                .map(escapeCsvField)
                .join(',')
        );

        const csvContent = [headers.join(','), ...rows].join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', `payout_batches_project_${projectId}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        notify('success', `Exported ${filteredBatches.length} payout batch rows to CSV.`);
    };

    return (
        <div className="space-y-5">
            {canSettle ? (
                <form
                    onSubmit={handleSettlePayout}
                    className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-4"
                >
                    <h2 className="text-base font-medium text-white">
                        Settle UPI Payout with Persisted TDS (Project #{projectId})
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                        <input
                            required
                            placeholder="Argilla User UUID"
                            value={settleForm.argilla_user_id}
                            onChange={(e) =>
                                setSettleForm({ ...settleForm, argilla_user_id: e.target.value })
                            }
                            className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs font-mono text-white"
                        />
                        <input
                            required
                            placeholder="UPI UTR / Payment Ref"
                            value={settleForm.payment_ref}
                            onChange={(e) => setSettleForm({ ...settleForm, payment_ref: e.target.value })}
                            className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                        />
                        <select
                            value={settleForm.tds_rate_pct}
                            onChange={(e) =>
                                setSettleForm({ ...settleForm, tds_rate_pct: Number(e.target.value) })
                            }
                            className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                        >
                            <option value={0}>TDS 0%</option>
                            <option value={1}>TDS 1%</option>
                            <option value={2}>TDS 2% (194C)</option>
                            <option value={10}>TDS 10% (194J)</option>
                        </select>
                        <button
                            type="submit"
                            className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-xl px-4 py-2.5 text-xs cursor-pointer transition"
                        >
                            Settle Payout
                        </button>
                    </div>

                    {selectedUnpaidRow && (
                        <div className="bg-[#1e212e] rounded-2xl px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-4 sm:gap-6">
                            <div className="flex flex-wrap gap-4 sm:gap-6">
                                <span>
                                    Gross: <strong className="text-white">₹{previewGross.toFixed(2)}</strong>
                                </span>
                                <span>
                                    TDS ({previewTdsPct}%):{' '}
                                    <strong className="text-rose-300">-₹{previewTdsAmt.toFixed(2)}</strong>
                                </span>
                                <span>
                                    Net Payable:{' '}
                                    <strong className="text-emerald-400">₹{previewNetAmt.toFixed(2)}</strong>
                                </span>
                            </div>
                            <span className="text-[11px] font-mono text-[#8e92a4]">
                                UPI: {selectedUnpaidRow.upi_id}
                            </span>
                        </div>
                    )}
                </form>
            ) : (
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
                    <h2 className="text-base font-medium text-white">
                        Unpaid Balances ({unpaidPayouts.length})
                    </h2>
                    {unpaidPayouts.map((u) => {
                        const isSelected = canSettle && u.argilla_user_id === settleForm.argilla_user_id.trim();
                        const isCompliant =
                            u.nda_signed !== undefined && u.kyc_verified !== undefined
                                ? Boolean(u.nda_signed && u.kyc_verified)
                                : true;

                        return (
                            <div
                                key={u.argilla_user_id}
                                onClick={() => {
                                    if (canSettle) {
                                        setSettleForm((prev) => ({ ...prev, argilla_user_id: u.argilla_user_id }));
                                    }
                                }}
                                className={`rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs transition border ${canSettle ? 'cursor-pointer' : ''
                                    } ${isSelected
                                        ? 'bg-[#23283b] border-blue-500/50'
                                        : 'bg-[#1e212e] hover:bg-[#242838] border-transparent'
                                    }`}
                            >
                                <div className="min-w-0 space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-semibold text-white truncate">{u.full_name}</span>
                                        {u.nda_signed !== undefined && u.kyc_verified !== undefined && (
                                            <span
                                                className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${isCompliant
                                                    ? 'bg-emerald-500/15 text-emerald-300'
                                                    : 'bg-rose-500/15 text-rose-300'
                                                    }`}
                                            >
                                                {isCompliant ? 'NDA + KYC ✓' : 'Compliance Pending'}
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-[11px] text-[#8e92a4] font-mono truncate">
                                        {u.upi_id} · {u.payable_tasks} tasks
                                    </div>
                                </div>
                                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                                    <span className="font-semibold text-amber-300">
                                        ₹{Number(u.unpaid_amount_inr || 0).toFixed(2)}
                                    </span>
                                    {canSettle && (
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setSettleForm((prev) => ({ ...prev, argilla_user_id: u.argilla_user_id }));
                                            }}
                                            className="bg-[#2563eb] hover:bg-blue-500 text-white px-3.5 py-1.5 rounded-xl text-xs cursor-pointer"
                                        >
                                            Select
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                    {unpaidPayouts.length === 0 && (
                        <div className="text-xs text-[#8e92a4] py-4 text-center">
                            No unpaid balances for Project #{projectId}.
                        </div>
                    )}
                </div>

                <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-medium text-white">
                            Settled Batches ({filteredBatches.length})
                        </h2>
                        <div className="flex items-center gap-2 w-full sm:w-auto">
                            <div className="relative flex items-center flex-1 sm:w-44">
                                <Search className="w-3.5 h-3.5 text-[#8e92a4] left-2.5 absolute" />
                                <input
                                    value={batchSearch}
                                    onChange={(e) => setBatchSearch(e.target.value)}
                                    placeholder="Search UTR / name..."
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

                    {filteredBatches.map((b) => (
                        <div
                            key={b.batch_id}
                            className="bg-[#1e212e] rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                            <div className="min-w-0">
                                <div className="font-semibold text-white truncate">
                                    Batch #{b.batch_id} · {b.full_name || b.username || b.argilla_user_id}
                                </div>
                                <div className="text-[11px] text-[#8e92a4] font-mono truncate">
                                    UTR: {b.payment_ref} · TDS {Number(b.tds_rate_pct || 0)}% (₹
                                    {Number(b.tds_amount_inr || 0).toFixed(2)})
                                </div>
                            </div>
                            <div className="flex sm:flex-col items-center sm:items-end justify-between shrink-0">
                                <div className="font-semibold text-emerald-400">
                                    ₹{Number(b.net_amount_inr ?? b.amount_inr).toFixed(2)}
                                </div>
                                <div className="text-[10px] text-[#8e92a4]">
                                    Gross ₹{Number(b.gross_amount_inr ?? b.amount_inr).toFixed(2)}
                                </div>
                            </div>
                        </div>
                    ))}

                    {filteredBatches.length === 0 && (
                        <div className="text-xs text-[#8e92a4] py-4 text-center">
                            No matching settled batches for Project #{projectId}.
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}