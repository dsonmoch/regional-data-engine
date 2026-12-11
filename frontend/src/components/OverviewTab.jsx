import { useMemo } from 'react';
import {
    Activity,
    ArrowUpRight,
    CheckCircle2,
    Database,
    FileJson,
    FolderKanban,
    Layers,
    Sparkles,
    Users,
    Wallet,
} from 'lucide-react';

export default function OverviewTab({
    projectId,
    setProjectId,
    projects = [],
    serverStatus,
    stats = [],
    adjudicationTasks = [],
    totalSubmitted = 0,
    totalPaid = 0,
    totalUnpaid = 0,
    compliantAnnotatorsCount = 0,
    unpaidPayoutsCount = 0,
    annotatorsCount = 0,
    setActiveTab,
    onExport,
    onBackup,
}) {
    const activeOverviewProject = useMemo(
        () => (Array.isArray(projects) ? projects.find((p) => Number(p.id) === Number(projectId)) : null),
        [projects, projectId]
    );

    const portfolioSummary = useMemo(() => {
        const projectList = Array.isArray(projects) ? projects : [];
        const totalProjects = projectList.length;
        const totalQueueTasks = projectList.reduce((sum, p) => sum + Number(p.total_tasks || 0), 0);
        const totalOpenTasks = projectList.reduce((sum, p) => sum + Number(p.open_tasks || 0), 0);
        const totalCompletedQueueTasks = Math.max(0, totalQueueTasks - totalOpenTasks);
        const totalAssignedSlots = projectList.reduce(
            (sum, p) => sum + Number(p.assigned_workers || 0),
            0
        );

        const accuracyRows = (Array.isArray(stats) ? stats : []).filter(
            (r) => r.golden_accuracy_pct !== null && r.golden_accuracy_pct !== undefined
        );
        const avgGoldenAccuracy =
            accuracyRows.length > 0
                ? (
                    accuracyRows.reduce((sum, r) => sum + Number(r.golden_accuracy_pct || 0), 0) /
                    accuracyRows.length
                ).toFixed(1)
                : null;

        const qaPassedCount = (Array.isArray(stats) ? stats : []).filter(
            (r) => Boolean(r.meets_qa_threshold)
        ).length;

        return {
            totalProjects,
            totalQueueTasks,
            totalOpenTasks,
            totalCompletedQueueTasks,
            totalAssignedSlots,
            avgGoldenAccuracy,
            qaPassedCount,
            completionPct:
                totalQueueTasks > 0 ? Math.round((totalCompletedQueueTasks / totalQueueTasks) * 100) : 0,
        };
    }, [projects, stats]);

    return (
        <div className="space-y-5">
            {/* Overview Project Switcher Bar */}
            <div className="bg-[#161821] border border-white/[0.06] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                    <FolderKanban className="w-4 h-4 text-blue-400 shrink-0" />
                    <div className="min-w-0">
                        <span className="text-xs font-medium text-white">Overview Project Scope: </span>
                        <span className="text-xs text-[#8e92a4] truncate">
                            {activeOverviewProject
                                ? `${activeOverviewProject.name} (#${activeOverviewProject.id})`
                                : `Project #${projectId}`}
                        </span>
                    </div>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                    <label htmlFor="overview-project-select" className="text-[11px] text-[#8e92a4] shrink-0">
                        Switch Project
                    </label>
                    <select
                        id="overview-project-select"
                        value={projectId ?? ''}
                        onChange={(e) => setProjectId?.(Number(e.target.value))}
                        className="flex-1 sm:w-64 bg-[#0e1016] border border-white/[0.1] rounded-xl px-3 py-1.5 text-xs text-white cursor-pointer"
                    >
                        {(Array.isArray(projects) ? projects : []).map((proj) => (
                            <option key={proj.id} value={proj.id} className="bg-[#161821] text-white">
                                #{proj.id} · {proj.name}
                            </option>
                        ))}
                        {(!projects || projects.length === 0) && (
                            <option value={projectId ?? ''}>Project #{projectId}</option>
                        )}
                    </select>
                </div>
            </div>

            {/* Top 3-Column Bento Row */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 sm:gap-5">
                {/* Summary Card */}
                <div className="md:col-span-1 lg:col-span-3 bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 flex flex-col justify-between">
                    <div>
                        <h2 className="text-base font-medium text-white mb-3.5">Overall Summary</h2>
                        <div className="space-y-2">
                            <div className="bg-[#1e212e] rounded-2xl px-3.5 py-2.5 flex items-center justify-between">
                                <span className="flex items-center gap-2 text-xs text-[#d6d9e4]">
                                    <span className="w-2 h-2 rounded-full bg-[#5b65f6]" />
                                    Submitted tasks
                                </span>
                                <span className="text-xs font-semibold text-white">{totalSubmitted}</span>
                            </div>

                            <div className="bg-[#1e212e] rounded-2xl px-3.5 py-2.5 flex items-center justify-between">
                                <span className="flex items-center gap-2 text-xs text-[#d6d9e4]">
                                    <span className="w-2 h-2 rounded-full bg-[#e91e63]" />
                                    Adjudication queue
                                </span>
                                <span className="text-xs font-semibold text-white">{adjudicationTasks.length}</span>
                            </div>

                            <div className="bg-[#1e212e] rounded-2xl px-3.5 py-2.5 flex items-center justify-between">
                                <span className="flex items-center gap-2 text-xs text-[#d6d9e4]">
                                    <span className="w-2 h-2 rounded-full bg-[#8be34a]" />
                                    Settled INR
                                </span>
                                <span className="text-xs font-semibold text-white">₹{totalPaid.toFixed(0)}</span>
                            </div>
                        </div>
                    </div>

                    {/* Live Server Health */}
                    <div className="mt-4 pt-3.5 border-t border-white/[0.06] space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-medium text-[#8e92a4]">Server status</span>
                            <span
                                className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full ${serverStatus?.overall === 'online'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : serverStatus?.overall === 'degraded'
                                        ? 'bg-amber-500/15 text-amber-300'
                                        : 'bg-rose-500/15 text-rose-300'
                                    }`}
                            >
                                {serverStatus?.overall || 'checking'}
                            </span>
                        </div>

                        {(serverStatus?.services || []).map((svc) => (
                            <div
                                key={svc.id}
                                className="bg-[#12141c] rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                            >
                                <div className="flex items-center gap-2 min-w-0">
                                    <span
                                        className={`w-2 h-2 rounded-full shrink-0 ${svc.status === 'online'
                                            ? 'bg-[#8be34a]'
                                            : svc.status === 'degraded'
                                                ? 'bg-amber-400'
                                                : 'bg-rose-500'
                                            }`}
                                    />
                                    <span className="text-[#d6d9e4] truncate">{svc.name}</span>
                                </div>
                                <span className="font-mono text-[10px] text-[#8e92a4] shrink-0">
                                    {svc.latency_ms !== null && svc.latency_ms !== undefined
                                        ? `${svc.latency_ms} ms`
                                        : svc.status}
                                </span>
                            </div>
                        ))}
                    </div>

                    <div className="mt-4 pt-3 border-t border-white/[0.06] flex items-start gap-2.5">
                        <span className="w-6 h-6 rounded-full bg-[#252836] flex items-center justify-center shrink-0 mt-0.5">
                            <Activity className="w-3.5 h-3.5 text-[#8e92a4]" />
                        </span>
                        <p className="text-[11px] leading-relaxed text-[#8e92a4]">
                            Aggregated across {portfolioSummary.totalProjects} project(s) synced with SQLite.
                        </p>
                    </div>
                </div>

                {/* Vivid Cobalt Compliance Feature Card */}
                <div className="md:col-span-1 lg:col-span-3 lg:order-3 bg-[#2563eb] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 flex flex-col justify-between text-white shadow-xl shadow-blue-950/40">
                    <div>
                        <div className="flex items-center justify-between">
                            <span className="text-base font-medium">Compliance</span>
                            <button
                                type="button"
                                onClick={() => setActiveTab('annotators')}
                                className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer transition"
                            >
                                <ArrowUpRight className="w-4 h-4 text-white" />
                            </button>
                        </div>
                        <p className="text-xs text-blue-100/90 mt-2 leading-relaxed">
                            NDA signature and KYC verification gate every UPI payout batch automatically.
                        </p>
                    </div>

                    <div className="space-y-2.5 mt-5">
                        <div className="bg-white rounded-2xl px-3.5 py-2.5 flex items-center justify-between text-[#0c0d12] shadow-md">
                            <span className="text-xs font-semibold">NDA &amp; KYC Cleared</span>
                            <span className="w-6 h-6 rounded-full bg-[#2563eb] text-white text-xs font-bold flex items-center justify-center">
                                {compliantAnnotatorsCount}
                            </span>
                        </div>
                        <div className="bg-white/95 rounded-2xl px-3.5 py-2.5 flex items-center justify-between text-[#0c0d12] sm:translate-x-1">
                            <span className="text-xs font-semibold">Unpaid Queues</span>
                            <span className="w-6 h-6 rounded-full bg-[#0f172a] text-white text-xs font-bold flex items-center justify-center">
                                {unpaidPayoutsCount}
                            </span>
                        </div>
                    </div>
                </div>

                {/* Overall Portfolio & Queue Breakdown */}
                <div className="md:col-span-2 lg:col-span-6 lg:order-2 bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 flex flex-col justify-between space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h2 className="text-base font-medium text-white">All-Projects Workload &amp; QA</h2>
                            <p className="text-[11px] text-[#8e92a4]">
                                Live totals across all active projects in SQLite
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => setActiveTab('projects')}
                            className="text-xs text-[#8e92a4] hover:text-white flex items-center gap-1 cursor-pointer"
                        >
                            Projects <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div className="bg-[#1e212e] rounded-2xl p-3 space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-[#8e92a4]">
                                <span>Projects</span>
                                <FolderKanban className="w-3.5 h-3.5 text-blue-400" />
                            </div>
                            <div className="text-lg font-bold text-white font-mono">
                                {portfolioSummary.totalProjects}
                            </div>
                        </div>

                        <div className="bg-[#1e212e] rounded-2xl p-3 space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-[#8e92a4]">
                                <span>Open Tasks</span>
                                <Layers className="w-3.5 h-3.5 text-amber-300" />
                            </div>
                            <div className="text-lg font-bold text-white font-mono">
                                {portfolioSummary.totalOpenTasks}
                                <span className="text-xs font-normal text-[#8e92a4]">
                                    /{portfolioSummary.totalQueueTasks}
                                </span>
                            </div>
                        </div>

                        <div className="bg-[#1e212e] rounded-2xl p-3 space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-[#8e92a4]">
                                <span>Avg Golden Acc</span>
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            </div>
                            <div className="text-lg font-bold text-white font-mono">
                                {portfolioSummary.avgGoldenAccuracy !== null
                                    ? `${portfolioSummary.avgGoldenAccuracy}%`
                                    : '—'}
                            </div>
                        </div>

                        <div className="bg-[#1e212e] rounded-2xl p-3 space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-[#8e92a4]">
                                <span>Assignments</span>
                                <Users className="w-3.5 h-3.5 text-purple-300" />
                            </div>
                            <div className="text-lg font-bold text-white font-mono">
                                {portfolioSummary.totalAssignedSlots}
                            </div>
                        </div>
                    </div>

                    <div className="bg-[#1e212e] rounded-2xl p-3.5 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                            <span className="text-[#d6d9e4] font-medium">Overall Queue Progress</span>
                            <span className="font-mono text-emerald-400 font-semibold">
                                {portfolioSummary.completionPct}% ({portfolioSummary.totalCompletedQueueTasks}/
                                {portfolioSummary.totalQueueTasks} cleared)
                            </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-[#0e1016] overflow-hidden">
                            <div
                                className="h-full bg-[#5b65f6] rounded-full transition-all"
                                style={{ width: `${portfolioSummary.completionPct}%` }}
                            />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8e92a4] pt-0.5">
                            <span>QA Threshold Passed: {portfolioSummary.qaPassedCount} record(s)</span>
                            <span>Unpaid INR Total: ₹{Number(totalUnpaid || 0).toFixed(2)}</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Bottom 3-Column Bento Row */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 sm:gap-5">
                {/* Annotator QA Summary */}
                <div className="md:col-span-2 lg:col-span-6 bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-4">
                    <div className="flex items-center justify-between">
                        <h2 className="text-base font-medium text-white">Annotator QA Overview</h2>
                        <button
                            type="button"
                            onClick={() => setActiveTab('payouts')}
                            className="text-xs text-[#8e92a4] hover:text-white flex items-center gap-1 cursor-pointer"
                        >
                            Payouts <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {stats.slice(0, 2).map((row, idx) => (
                            <div
                                key={`${row.project_id}-${row.annotator_email || row.username || idx}`}
                                className="bg-[#1e212e] rounded-2xl p-4 flex flex-col justify-between gap-3"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span
                                        className={`px-3 py-1 rounded-full text-[11px] font-medium ${idx === 0 ? 'bg-[#1f3b2c] text-[#6ee7b7]' : 'bg-[#2a2747] text-[#a5b4fc]'
                                            }`}
                                    >
                                        {row.meets_qa_threshold ? 'QA Passed' : 'Review'}
                                    </span>
                                    <span className="text-[11px] text-[#8e92a4] font-mono">
                                        Acc {row.golden_accuracy_pct ?? '—'}%
                                    </span>
                                </div>

                                <div>
                                    <div className="text-xs font-semibold text-white">
                                        {row.full_name || row.username || 'Unregistered Annotator'}
                                    </div>
                                    <p className="text-[11px] text-[#8e92a4] mt-0.5">
                                        Unpaid ₹{Number(row.unpaid_payout_inr || 0).toFixed(2)} · Paid ₹
                                        {Number(row.paid_payout_inr || 0).toFixed(2)}
                                    </p>
                                </div>

                                <div className="pt-2 border-t border-white/[0.06] flex items-center gap-2.5">
                                    <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-pink-500 to-amber-400 text-[10px] font-bold text-slate-950 flex items-center justify-center shrink-0">
                                        {(row.full_name || row.username || 'AN').slice(0, 2).toUpperCase()}
                                    </div>
                                    <div className="min-w-0">
                                        <div className="text-xs font-medium text-white truncate">
                                            {row.username || 'annotator'}
                                        </div>
                                        <div className="text-[10px] text-[#8e92a4] truncate font-mono">
                                            {row.annotator_email || `Project #${row.project_id}`}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ))}

                        {stats.length === 0 && (
                            <div className="col-span-full bg-[#1e212e] rounded-2xl p-6 text-center text-xs text-[#8e92a4]">
                                No annotator stats recorded yet for Project #{projectId}.
                            </div>
                        )}
                    </div>
                </div>

                {/* Overlapping Circle Statistics Card */}
                <div className="md:col-span-1 lg:col-span-3 bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                        <h2 className="text-base font-medium text-white">Overall Statistics</h2>
                        <button
                            type="button"
                            onClick={() => setActiveTab('payouts')}
                            className="w-7 h-7 rounded-full bg-[#222534] flex items-center justify-center text-[#c5c9d6] cursor-pointer"
                        >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                    </div>

                    <div className="relative h-44 flex items-center justify-center my-2">
                        <div className="w-28 h-28 rounded-full bg-[#e91e63] flex flex-col items-center justify-center text-white shadow-lg -translate-x-5 translate-y-2">
                            <span className="text-lg font-bold">
                                {totalPaid + totalUnpaid > 0
                                    ? `${Math.round((totalUnpaid / (totalPaid + totalUnpaid)) * 100)}%`
                                    : '0%'}
                            </span>
                            <span className="text-[10px] text-pink-100">Unpaid</span>
                        </div>

                        <div className="w-20 h-20 rounded-full bg-[#5b65f6] flex flex-col items-center justify-center text-white shadow-lg translate-x-7 -translate-y-7">
                            <span className="text-sm font-bold">
                                {totalPaid + totalUnpaid > 0
                                    ? `${Math.round((totalPaid / (totalPaid + totalUnpaid)) * 100)}%`
                                    : '100%'}
                            </span>
                            <span className="text-[9px] text-indigo-100">Settled</span>
                        </div>

                        <div className="w-16 h-16 rounded-full bg-[#2a2e42] border border-white/10 flex flex-col items-center justify-center text-white translate-x-6 translate-y-10">
                            <span className="text-xs font-bold">{annotatorsCount}</span>
                            <span className="text-[9px] text-[#8e92a4]">Staff</span>
                        </div>
                    </div>
                </div>

                {/* Quick Command Launchpad Card */}
                <div className="md:col-span-1 lg:col-span-3 bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 flex flex-col justify-between">
                    <div>
                        <div className="text-xs text-[#8e92a4]">Ops shortcuts</div>
                        <h2 className="text-lg font-semibold text-white mt-1">Quick actions</h2>
                    </div>

                    <div className="grid grid-cols-2 gap-2 my-4">
                        <button
                            type="button"
                            onClick={() => setActiveTab('projects')}
                            className="bg-[#1e212e] hover:bg-[#272b3c] border border-white/[0.05] rounded-2xl p-3 text-left text-[11px] font-medium text-[#e2e5f0] flex items-center gap-2 cursor-pointer transition"
                        >
                            <FolderKanban className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                            <span className="truncate">Sync Argilla</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => setActiveTab('payouts')}
                            className="bg-[#1e212e] hover:bg-[#272b3c] border border-white/[0.05] rounded-2xl p-3 text-left text-[11px] font-medium text-[#e2e5f0] flex items-center gap-2 cursor-pointer transition"
                        >
                            <Wallet className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span className="truncate">Settle TDS</span>
                        </button>

                        <button
                            type="button"
                            onClick={onExport}
                            className="bg-[#1e212e] hover:bg-[#272b3c] border border-white/[0.05] rounded-2xl p-3 text-left text-[11px] font-medium text-[#e2e5f0] flex items-center gap-2 cursor-pointer transition"
                        >
                            <FileJson className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                            <span className="truncate">Export JSONL</span>
                        </button>

                        <button
                            type="button"
                            onClick={onBackup}
                            className="bg-[#1e212e] hover:bg-[#272b3c] border border-white/[0.05] rounded-2xl p-3 text-left text-[11px] font-medium text-[#e2e5f0] flex items-center gap-2 cursor-pointer transition"
                        >
                            <Database className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                            <span className="truncate">DB Backup</span>
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={() => setActiveTab('ops')}
                        className="w-full bg-[#0e1016] hover:bg-[#141720] border border-white/[0.08] rounded-full px-4 py-2.5 text-xs text-[#8e92a4] flex items-center justify-between cursor-pointer"
                    >
                        <span className="truncate">Inspect audit &amp; exports...</span>
                        <Sparkles className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                    </button>
                </div>
            </div>
        </div>
    );
}