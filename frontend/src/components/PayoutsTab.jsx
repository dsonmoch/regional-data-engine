import { useState } from 'react';
import { apiRequest } from '../api/client';

export default function PayoutsTab({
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

    const selectedUnpaidRow = unpaidPayouts.find(
        (u) => u.argilla_user_id === settleForm.argilla_user_id.trim()
    );
    const previewGross = selectedUnpaidRow ? Number(selectedUnpaidRow.unpaid_amount_inr || 0) : 0;
    const previewTdsPct = Math.max(0, Math.min(Number(settleForm.tds_rate_pct || 0), 100));
    const previewTdsAmt = Number(((previewGross * previewTdsPct) / 100).toFixed(2));
    const previewNetAmt = Number((previewGross - previewTdsAmt).toFixed(2));

    const handleSettlePayout = async (e) => {
        e.preventDefault();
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

    return (
        <div className="space-y-5">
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
                        className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-xl px-4 py-2.5 text-xs cursor-pointer"
                    >
                        Settle Payout
                    </button>
                </div>

                {selectedUnpaidRow && (
                    <div className="bg-[#1e212e] rounded-2xl px-4 py-3 text-xs flex flex-wrap gap-4 sm:gap-6">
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
                )}
            </form>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
                <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-3">
                    <h2 className="text-base font-medium text-white">Unpaid Balances</h2>
                    {unpaidPayouts.map((u) => (
                        <div
                            key={u.argilla_user_id}
                            className="bg-[#1e212e] rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                        >
                            <div className="min-w-0">
                                <div className="font-semibold text-white truncate">{u.full_name}</div>
                                <div className="text-[11px] text-[#8e92a4] font-mono truncate">
                                    {u.upi_id} · {u.payable_tasks} tasks
                                </div>
                            </div>
                            <div className="flex items-center justify-between sm:justify-end gap-3">
                                <span className="font-semibold text-amber-300">
                                    ₹{Number(u.unpaid_amount_inr || 0).toFixed(2)}
                                </span>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setSettleForm((prev) => ({ ...prev, argilla_user_id: u.argilla_user_id }))
                                    }
                                    className="bg-[#2563eb] hover:bg-blue-500 text-white px-3.5 py-1.5 rounded-xl text-xs cursor-pointer"
                                >
                                    Select
                                </button>
                            </div>
                        </div>
                    ))}
                    {unpaidPayouts.length === 0 && (
                        <div className="text-xs text-[#8e92a4] py-4 text-center">
                            No unpaid balances for Project #{projectId}.
                        </div>
                    )}
                </div>

                <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-3">
                    <h2 className="text-base font-medium text-white">
                        Settled Batches ({payoutBatches.length})
                    </h2>
                    {payoutBatches.map((b) => (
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
                            <div className="flex sm:flex-col items-center sm:items-end justify-between">
                                <div className="font-semibold text-emerald-400">
                                    ₹{Number(b.net_amount_inr ?? b.amount_inr).toFixed(2)}
                                </div>
                                <div className="text-[10px] text-[#8e92a4]">
                                    Gross ₹{Number(b.gross_amount_inr ?? b.amount_inr).toFixed(2)}
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}