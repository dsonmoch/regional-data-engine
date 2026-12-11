import { useMemo, useState } from 'react';
import { Edit3, Filter } from 'lucide-react';
import { apiRequest } from '../api/client';

export default function SubmissionsTab({
    projects = [],
    submissions = [],
    recentSubmissions = [],
    onRefresh,
    onReloadDashboard,
    notify,
    showToast,
}) {
    const submissionRows = useMemo(() => {
        if (Array.isArray(submissions) && submissions.length > 0) return submissions;
        if (Array.isArray(recentSubmissions) && recentSubmissions.length > 0) return recentSubmissions;
        return Array.isArray(submissions) ? submissions : recentSubmissions;
    }, [submissions, recentSubmissions]);

    const emitToast = (type, message) => {
        if (typeof notify === 'function') notify(type, message);
        else if (typeof showToast === 'function') showToast(type, message);
    };

    const reloadDashboard = async () => {
        if (typeof onRefresh === 'function') await onRefresh();
        if (typeof onReloadDashboard === 'function') await onReloadDashboard();
    };

    const [selectedSubProjectId, setSelectedSubProjectId] = useState('all');
    const [editingSubId, setEditingSubId] = useState(null);
    const [editLabel, setEditLabel] = useState('');
    const [editNotes, setEditNotes] = useState('');

    const filteredSubmissions = useMemo(() => {
        const list = Array.isArray(submissionRows) ? submissionRows : [];
        if (selectedSubProjectId === 'all') return list;
        return list.filter((sub) => Number(sub.project_id) === Number(selectedSubProjectId));
    }, [submissionRows, selectedSubProjectId]);

    const canEditSubmission = (sub) => {
        const status = String(sub?.payout_status || '').toLowerCase();
        return sub?.editable !== false && status === 'pending';
    };

    const handleSaveEditedSubmission = async (sub) => {
        if (!editLabel.trim()) return;
        try {
            await apiRequest(`/worker/tasks/${sub.task_id}/submit`, {
                method: 'POST',
                body: {
                    human_label: editLabel.trim(),
                    notes: editNotes.trim(),
                },
            });
            setEditingSubId(null);
            emitToast('success', `Updated annotation for Task #${sub.task_id}.`);
            await reloadDashboard();
        } catch (e) {
            emitToast('error', e.message);
        }
    };

    return (
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-sm font-bold text-slate-900">Your Recent Submissions</h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                        Filter submissions by project independently. Only items in <strong>pending</strong> payout status can be edited.
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <Filter className="w-3.5 h-3.5 text-slate-500" />
                    <label htmlFor="submissions-project-filter" className="text-xs font-medium text-slate-700">
                        Project:
                    </label>
                    <select
                        id="submissions-project-filter"
                        value={selectedSubProjectId}
                        onChange={(e) => {
                            setEditingSubId(null);
                            setSelectedSubProjectId(e.target.value);
                        }}
                        className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-medium text-slate-900"
                    >
                        <option value="all">All Projects ({submissionRows.length})</option>
                        {projects.map((p) => {
                            const count = submissionRows.filter(
                                (s) => Number(s.project_id) === Number(p.id)
                            ).length;
                            return (
                                <option key={p.id} value={String(p.id)}>
                                    {p.name} ({count})
                                </option>
                            );
                        })}
                    </select>
                </div>
            </div>

            <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                    <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-2 pr-3">Task</th>
                            <th className="py-2 pr-3">Project</th>
                            <th className="py-2 pr-3">Text / Prompt / Clip</th>
                            <th className="py-2 pr-3">Your Label</th>
                            <th className="py-2 pr-3">Transcript / Notes</th>
                            <th className="py-2 pr-3">Rate</th>
                            <th className="py-2 pr-3">Payout</th>
                            <th className="py-2 text-right">Edit</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {filteredSubmissions.map((sub) => {
                            const statusLower = String(sub.payout_status || '').toLowerCase();
                            const editable = canEditSubmission(sub);
                            const isEditing = editingSubId === sub.id && editable;
                            const fallbackLabels =
                                projects.find((p) => Number(p.id) === Number(sub.project_id))?.labels || [
                                    'Positive',
                                    'Neutral',
                                    'Negative',
                                ];
                            const rowLabels = sub.labels?.length ? sub.labels : fallbackLabels;
                            const preview =
                                sub.payload?.text ||
                                sub.payload?.prompt ||
                                sub.payload?.audio_url ||
                                JSON.stringify(sub.payload);

                            return (
                                <tr key={sub.id}>
                                    <td className="py-2.5 pr-3 font-mono">#{sub.task_id}</td>
                                    <td className="py-2.5 pr-3 text-slate-600">{sub.project_name}</td>
                                    <td className="py-2.5 pr-3 max-w-xs truncate text-slate-800">{preview}</td>
                                    <td className="py-2.5 pr-3">
                                        {isEditing ? (
                                            <select
                                                value={editLabel}
                                                onChange={(e) => setEditLabel(e.target.value)}
                                                className="bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-xs"
                                            >
                                                {rowLabels.map((l) => (
                                                    <option key={l} value={l}>
                                                        {l}
                                                    </option>
                                                ))}
                                            </select>
                                        ) : (
                                            <span className="font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                                                {sub.human_label}
                                            </span>
                                        )}
                                    </td>
                                    <td className="py-2.5 pr-3 max-w-xs text-slate-700">
                                        {isEditing ? (
                                            <input
                                                value={editNotes}
                                                onChange={(e) => setEditNotes(e.target.value)}
                                                placeholder="Transcript / notes"
                                                className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-xs"
                                            />
                                        ) : (
                                            <span className="truncate block">{sub.notes || '—'}</span>
                                        )}
                                    </td>
                                    <td className="py-2.5 pr-3 font-mono">₹{Number(sub.rate_inr || 0).toFixed(2)}</td>
                                    <td className="py-2.5 pr-3 capitalize text-slate-600">{sub.payout_status}</td>
                                    <td className="py-2.5 text-right">
                                        {!editable ? (
                                            <span className="text-[11px] text-slate-400 capitalize">
                                                {statusLower === 'pending' ? 'Locked' : statusLower || 'Locked'}
                                            </span>
                                        ) : isEditing ? (
                                            <div className="inline-flex gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSaveEditedSubmission(sub)}
                                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold cursor-pointer"
                                                >
                                                    Save
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setEditingSubId(null)}
                                                    className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 text-[11px] cursor-pointer"
                                                >
                                                    Cancel
                                                </button>
                                            </div>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setEditingSubId(sub.id);
                                                    setEditLabel(sub.human_label);
                                                    setEditNotes(sub.notes || '');
                                                }}
                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] cursor-pointer"
                                            >
                                                <Edit3 className="w-3 h-3" /> Edit
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            );
                        })}

                        {filteredSubmissions.length === 0 && (
                            <tr>
                                <td colSpan={8} className="py-6 text-center text-slate-500">
                                    No submissions found for this filter.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}