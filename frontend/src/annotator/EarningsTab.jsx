import { IndianRupee } from 'lucide-react';

export default function EarningsTab({
    metrics = {},
    batches = [],
    payoutBatches = [],
}) {
    const rows = Array.isArray(batches) && batches.length > 0 ? batches : payoutBatches;

    const cards = [
        {
            label: 'Approved Unpaid',
            value: `₹${Number(metrics?.approved_unpaid_inr || 0).toFixed(2)}`,
            sub: `${metrics?.total_submitted ?? 0} total submitted`,
            tone: 'text-amber-700',
        },
        {
            label: 'Pending Review',
            value: `₹${Number(metrics?.pending_review_inr || 0).toFixed(2)}`,
            sub: 'Awaiting QA / overlap settlement',
            tone: 'text-slate-800',
        },
        {
            label: 'Total Paid Out',
            value: `₹${Number(metrics?.paid_inr || 0).toFixed(2)}`,
            sub:
                metrics?.golden_accuracy_pct !== null && metrics?.golden_accuracy_pct !== undefined
                    ? `Golden QA: ${Number(metrics.golden_accuracy_pct).toFixed(1)}%`
                    : 'Settled via UPI / bank',
            tone: 'text-emerald-700',
        },
    ];

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {cards.map((c) => (
                    <div
                        key={c.label}
                        className="bg-white rounded-3xl p-5 border border-slate-200/80 space-y-1"
                    >
                        <div className="text-[11px] font-medium text-slate-500">{c.label}</div>
                        <div className={`text-xl font-bold font-mono ${c.tone}`}>{c.value}</div>
                        <div className="text-[11px] text-slate-500">{c.sub}</div>
                    </div>
                ))}
            </div>

            <div className="bg-white rounded-3xl p-6 border border-slate-200/80 space-y-4">
                <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                    <IndianRupee className="w-4 h-4 text-emerald-600" />
                    <span>UPI Payout Batches ({rows.length})</span>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead>
                            <tr className="border-b border-slate-200 text-slate-500">
                                <th className="py-2 pr-3">Batch</th>
                                <th className="py-2 pr-3">Project</th>
                                <th className="py-2 pr-3">Tasks</th>
                                <th className="py-2 pr-3">Gross ₹</th>
                                <th className="py-2 pr-3">TDS ₹</th>
                                <th className="py-2 pr-3">Net Paid ₹</th>
                                <th className="py-2 pr-3">UPI ID</th>
                                <th className="py-2">UTR / Ref</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {rows.map((b) => (
                                <tr key={b.id}>
                                    <td className="py-2.5 pr-3 font-mono">#{b.id}</td>
                                    <td className="py-2.5 pr-3">{b.project_name || `Project #${b.project_id}`}</td>
                                    <td className="py-2.5 pr-3">{b.task_count ?? 0}</td>
                                    <td className="py-2.5 pr-3 font-mono">₹{Number(b.gross_inr || 0).toFixed(2)}</td>
                                    <td className="py-2.5 pr-3 font-mono">₹{Number(b.tds_inr || 0).toFixed(2)}</td>
                                    <td className="py-2.5 pr-3 font-mono font-bold text-emerald-700">
                                        ₹{Number(b.net_inr || 0).toFixed(2)}
                                    </td>
                                    <td className="py-2.5 pr-3 font-mono">{b.upi_id_snapshot || '—'}</td>
                                    <td className="py-2.5 font-mono">{b.payment_ref || '—'}</td>
                                </tr>
                            ))}

                            {rows.length === 0 && (
                                <tr>
                                    <td colSpan={8} className="py-6 text-center text-slate-500">
                                        No settled payout batches yet.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}