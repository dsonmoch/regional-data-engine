import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Clock,
    Mail,
    RefreshCw,
    UserCheck,
    UserPlus,
    XCircle,
} from 'lucide-react';
import { apiRequest } from '../api/client';

export default function SignupsManagementTab({
    canManageAnnotators = true,
    onRefreshAnnotators,
    notify,
}) {
    const [applications, setApplications] = useState([]);
    const [loading, setLoading] = useState(false);
    const [statusFilter, setStatusFilter] = useState('awaiting_review');
    const [expandedAppId, setExpandedAppId] = useState(null);
    const [actingId, setActingId] = useState(null);

    const loadApplications = useCallback(async () => {
        setLoading(true);
        try {
            const res = await apiRequest('/admin/signups');
            setApplications(Array.isArray(res?.applications) ? res.applications : []);
        } catch (err) {
            notify?.('error', err.message || 'Failed to load annotator signups');
        } finally {
            setLoading(false);
        }
    }, [notify]);

    useEffect(() => {
        loadApplications();
    }, [loadApplications]);

    const filteredApps = useMemo(() => {
        if (statusFilter === 'all') return applications;
        return applications.filter((a) => a.status === statusFilter);
    }, [applications, statusFilter]);

    const pendingReviewCount = useMemo(
        () => applications.filter((a) => a.status === 'awaiting_review').length,
        [applications]
    );

    const handleApprove = async (appItem) => {
        if (!canManageAnnotators) {
            notify?.('error', 'Manage Annotators permission is required.');
            return;
        }
        setActingId(appItem.id);
        try {
            const res = await apiRequest(`/admin/signups/${Number(appItem.id)}/approve`, {
                method: 'POST',
            });
            notify?.(
                'success',
                `Approved & registered ${appItem.full_name} (@${appItem.username})${res?.email_sent ? ' · Selection email sent' : ''
                }.`
            );
            await Promise.all([loadApplications(), onRefreshAnnotators?.()]);
        } catch (err) {
            notify?.('error', err.message);
        } finally {
            setActingId(null);
        }
    };

    const handleReject = async (appItem) => {
        if (!canManageAnnotators) {
            notify?.('error', 'Manage Annotators permission is required.');
            return;
        }
        setActingId(appItem.id);
        try {
            await apiRequest(`/admin/signups/${Number(appItem.id)}/reject`, {
                method: 'POST',
            });
            notify?.('success', `Rejected application for @${appItem.username}.`);
            await loadApplications();
        } catch (err) {
            notify?.('error', err.message);
        } finally {
            setActingId(null);
        }
    };

    return (
        <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-500/25 text-blue-300 flex items-center justify-center">
                            <UserPlus className="w-4 h-4" />
                        </div>
                        <h2 className="text-base font-semibold text-white">
                            Signup Management ({filteredApps.length})
                        </h2>
                        {pendingReviewCount > 0 && (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                {pendingReviewCount} awaiting review
                            </span>
                        )}
                    </div>
                    <p className="text-xs text-[#8e92a4]">
                        Review qualification test scores for self-registered annotators and approve them to unlock Studio onboarding.
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="bg-[#0e1016] border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-white cursor-pointer"
                    >
                        <option value="awaiting_review" className="bg-[#161821] text-white">
                            Awaiting Review ({pendingReviewCount})
                        </option>
                        <option value="all" className="bg-[#161821] text-white">
                            All Signups ({applications.length})
                        </option>
                        <option value="approved" className="bg-[#161821] text-white">
                            Approved
                        </option>
                        <option value="rejected" className="bg-[#161821] text-white">
                            Rejected
                        </option>
                        <option value="test_pending" className="bg-[#161821] text-white">
                            Test Pending
                        </option>
                    </select>

                    <button
                        type="button"
                        onClick={loadApplications}
                        disabled={loading}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1e212e] hover:bg-[#272b3c] border border-white/[0.08] text-xs font-medium text-white cursor-pointer"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                        <span>Refresh</span>
                    </button>
                </div>
            </div>

            <div className="space-y-2.5">
                {filteredApps.map((appItem) => {
                    const isExpanded = expandedAppId === appItem.id;
                    const isBusy = actingId === appItem.id;
                    const answers = Array.isArray(appItem.test_answers) ? appItem.test_answers : [];

                    return (
                        <div
                            key={appItem.id}
                            className="bg-[#1e212e] border border-white/[0.06] rounded-2xl p-4 text-xs space-y-3"
                        >
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                                <div className="min-w-0 space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-sm font-semibold text-white">
                                            {appItem.full_name}
                                        </span>
                                        <span className="font-mono text-[11px] text-[#9ea3b8]">
                                            @{appItem.username}
                                        </span>

                                        {appItem.test_score_pct !== null && appItem.test_score_pct !== undefined ? (
                                            <span
                                                className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold border ${appItem.test_passed
                                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                                    : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                                    }`}
                                            >
                                                Test: {appItem.test_score_pct}% ({appItem.test_passed ? 'PASS' : 'FAIL'})
                                            </span>
                                        ) : (
                                            <span className="px-2.5 py-0.5 rounded-full text-[11px] bg-slate-500/20 text-[#9ea3b8]">
                                                Test Not Submitted
                                            </span>
                                        )}

                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono uppercase bg-white/[0.06] text-[#c5c9d6]">
                                            {appItem.status}
                                        </span>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#8e92a4]">
                                        <span className="inline-flex items-center gap-1">
                                            <Mail className="w-3 h-3" /> {appItem.email || '—'}
                                        </span>
                                        {appItem.phone && <span>Phone: {appItem.phone}</span>}
                                        {appItem.submitted_test_at && (
                                            <span className="inline-flex items-center gap-1">
                                                <Clock className="w-3 h-3" /> Submitted: {appItem.submitted_test_at}
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                    {answers.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setExpandedAppId(isExpanded ? null : appItem.id)
                                            }
                                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#252836] hover:bg-[#313547] text-[11px] font-medium text-[#d6d9e4] cursor-pointer"
                                        >
                                            <span>Test Answers ({answers.length})</span>
                                            {isExpanded ? (
                                                <ChevronUp className="w-3.5 h-3.5" />
                                            ) : (
                                                <ChevronDown className="w-3.5 h-3.5" />
                                            )}
                                        </button>
                                    )}

                                    {appItem.status !== 'approved' && (
                                        <button
                                            type="button"
                                            disabled={!canManageAnnotators || isBusy}
                                            onClick={() => handleApprove(appItem)}
                                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-[11px] cursor-pointer"
                                        >
                                            <UserCheck className="w-3.5 h-3.5" />
                                            <span>{isBusy ? 'Processing...' : 'Approve & Register'}</span>
                                        </button>
                                    )}

                                    {appItem.status === 'awaiting_review' && (
                                        <button
                                            type="button"
                                            disabled={!canManageAnnotators || isBusy}
                                            onClick={() => handleReject(appItem)}
                                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 disabled:opacity-50 text-rose-300 border border-rose-500/25 text-[11px] font-medium cursor-pointer"
                                        >
                                            <XCircle className="w-3.5 h-3.5" />
                                            <span>Reject</span>
                                        </button>
                                    )}
                                </div>
                            </div>

                            {isExpanded && answers.length > 0 && (
                                <div className="pt-3 border-t border-white/[0.07] space-y-3">
                                    {/* Per-Track Score Summary */}
                                    <div className="flex flex-wrap items-center gap-2">
                                        {Object.entries(
                                            answers.reduce((acc, a) => {
                                                const key = a.task_type || 'general';
                                                if (!acc[key]) acc[key] = { total: 0, correct: 0 };
                                                acc[key].total += 1;
                                                if (a.is_correct) acc[key].correct += 1;
                                                return acc;
                                            }, {})
                                        ).map(([track, stat]) => {
                                            const pct = Math.round((stat.correct / stat.total) * 100);
                                            return (
                                                <span
                                                    key={track}
                                                    className={`px-2.5 py-1 rounded-lg text-[10px] font-mono uppercase border ${pct >= 75
                                                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                                        : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                                        }`}
                                                >
                                                    {track}: {stat.correct}/{stat.total} ({pct}%)
                                                </span>
                                            );
                                        })}
                                    </div>

                                    {answers.map((ans, idx) => (
                                        <div
                                            key={idx}
                                            className="bg-[#12141c] border border-white/[0.06] rounded-xl p-3.5 space-y-2 text-[11px]"
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <span className="font-semibold text-white">
                                                        Q{idx + 1}. {ans.prompt_text}
                                                    </span>
                                                    {ans.task_type && (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono uppercase bg-white/[0.06] text-[#9ea3b8]">
                                                            {ans.task_type}
                                                        </span>
                                                    )}
                                                </div>
                                                <span
                                                    className={`inline-flex items-center gap-1 font-mono font-semibold ${ans.is_correct ? 'text-emerald-400' : 'text-rose-400'
                                                        }`}
                                                >
                                                    {ans.is_correct ? (
                                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                                    ) : (
                                                        <XCircle className="w-3.5 h-3.5" />
                                                    )}
                                                    {ans.is_correct ? 'Correct' : 'Incorrect'}
                                                </span>
                                            </div>

                                            <div className="text-[#9ea3b8]">
                                                Selected: <span className="text-white font-mono">{ans.selected_option || '—'}</span> · Expected:{' '}
                                                <span className="text-emerald-300 font-mono">{ans.correct_option}</span>
                                            </div>

                                            {ans.justification && (
                                                <div className="bg-[#181b26] border border-white/[0.07] rounded-lg p-2.5 space-y-1">
                                                    <div className="text-[10px] font-mono uppercase text-blue-300">
                                                        Candidate Written Justification
                                                    </div>
                                                    <p className="text-white leading-relaxed whitespace-pre-wrap">
                                                        {ans.justification}
                                                    </p>
                                                </div>
                                            )}

                                            {ans.scoring_rubric_notes && (
                                                <div className="text-[10px] text-amber-300/90 font-mono">
                                                    Grader Rubric Note: {ans.scoring_rubric_notes}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    );
                })}

                {filteredApps.length === 0 && (
                    <div className="rounded-2xl bg-[#1e212e] p-6 text-center text-xs text-[#8e92a4]">
                        {loading ? 'Loading signups...' : 'No annotator applications in this filter.'}
                    </div>
                )}
            </div>
        </div>
    );
}