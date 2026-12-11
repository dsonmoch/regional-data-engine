import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    AlertTriangle,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Filter,
    Layers,
    RefreshCw,
    Scale,
    Search,
    Sparkles,
} from 'lucide-react';
import { apiRequest } from '../api/client';

const PAGE_SIZE = 25;

const IGNORED_META_KEYS = new Set([
    'id',
    'project_id',
    'external_ref',
    'status',
    'is_golden',
    'gold_label',
    'final_label',
    'expected_label',
    'required_overlap',
    'created_at',
    'updated_at',
    'payload',
    'annotations',
    'submissions',
    'annotator_labels',
    'votes',
    'responses',
    '_projectId',
    '_projectName',
    '_labels',
    'selections',
    'uniqueLabels',
    'hasConflict',
]);

function extractTaskContent(task) {
    if (!task || typeof task !== 'object') return { primaryText: '', metaEntries: [] };

    const nestedPayload =
        task.payload && typeof task.payload === 'object'
            ? task.payload
            : task.data && typeof task.data === 'object'
                ? task.data
                : {};

    const merged = { ...nestedPayload, ...task };

    const primaryCandidate =
        merged.redacted_text ??
        merged.text ??
        merged.content ??
        merged.input_text ??
        merged.sentence ??
        merged.utterance ??
        merged.query ??
        merged.prompt ??
        merged.transcript ??
        merged.pre_transcript ??
        '';

    const primaryText =
        typeof primaryCandidate === 'string'
            ? primaryCandidate.trim()
            : primaryCandidate && typeof primaryCandidate === 'object'
                ? JSON.stringify(primaryCandidate, null, 2)
                : String(primaryCandidate || '').trim();

    const metaEntries = [];
    const seenValues = new Set(primaryText ? [primaryText] : []);

    const priorityLabels = [
        ['prompt', 'Prompt'],
        ['response_a', 'Response A'],
        ['response_b', 'Response B'],
        ['audio_url', 'Audio URI'],
        ['pre_transcript', 'Pre-Transcript'],
        ['expected_label', 'Expected / Golden Hint'],
    ];

    for (const [key, label] of priorityLabels) {
        if (merged[key] !== undefined && merged[key] !== null && merged[key] !== '') {
            const val =
                typeof merged[key] === 'object'
                    ? JSON.stringify(merged[key], null, 2)
                    : String(merged[key]).trim();
            if (val && !seenValues.has(val)) {
                seenValues.add(val);
                metaEntries.push({ label, value: val });
            }
        }
    }

    for (const [key, rawVal] of Object.entries(merged)) {
        if (IGNORED_META_KEYS.has(key) || priorityLabels.some(([k]) => k === key)) continue;
        if (rawVal === undefined || rawVal === null || rawVal === '') continue;
        const val =
            typeof rawVal === 'object' ? JSON.stringify(rawVal, null, 2) : String(rawVal).trim();
        if (val && !seenValues.has(val)) {
            seenValues.add(val);
            metaEntries.push({
                label: key.replace(/_/g, ' '),
                value: val,
            });
        }
    }

    return { primaryText, metaEntries };
}

function extractAnnotatorSelections(task) {
    if (!task || typeof task !== 'object') return [];

    const rawList = Array.isArray(task.annotations)
        ? task.annotations
        : Array.isArray(task.submissions)
            ? task.submissions
            : Array.isArray(task.annotator_labels)
                ? task.annotator_labels
                : Array.isArray(task.responses)
                    ? task.responses
                    : Array.isArray(task.votes)
                        ? task.votes
                        : [];

    if (rawList.length > 0) {
        return rawList.map((item, idx) => {
            if (typeof item === 'string') {
                return {
                    id: idx,
                    annotator: `Annotator #${idx + 1}`,
                    label: item,
                    note: '',
                };
            }
            return {
                id: item.id ?? idx,
                annotator:
                    item.annotator_name ||
                    item.full_name ||
                    item.annotator ||
                    item.annotator_email ||
                    (item.username ? `@${item.username}` : `Annotator #${item.user_id ?? idx + 1}`),
                label: String(
                    item.human_label ??
                    item.label ??
                    item.selected_label ??
                    item.chosen_label ??
                    item.answer ??
                    '—'
                ),
                note: item.notes || item.comment || item.rationale || item.transcript || '',
            };
        });
    }

    if (task.annotator_labels && typeof task.annotator_labels === 'object') {
        return Object.entries(task.annotator_labels).map(([annotator, label], idx) => ({
            id: idx,
            annotator,
            label: String(label ?? '—'),
            note: '',
        }));
    }

    return [];
}

export default function AdjudicationTab({
    canAdjudicateQa = true,
    projects = [],
    initialProjectId = 'all',
    onRefreshOverview,
    notify,
}) {
    const [selectedProjectFilter, setSelectedProjectFilter] = useState(
        initialProjectId ? String(initialProjectId) : 'all'
    );
    const [searchQuery, setSearchQuery] = useState('');
    const [onlyConflicts, setOnlyConflicts] = useState(false);
    const [currentPage, setCurrentPage] = useState(1);

    const [tasksByProject, setTasksByProject] = useState({});
    const [loadingQueue, setLoadingQueue] = useState(false);
    const [selectedGoldLabels, setSelectedGoldLabels] = useState({});
    const [resolvingTaskId, setResolvingTaskId] = useState(null);

    useEffect(() => {
        if (initialProjectId) {
            setSelectedProjectFilter(String(initialProjectId));
        }
    }, [initialProjectId]);

    const loadAllAdjudicationTasks = useCallback(async () => {
        const list = Array.isArray(projects) ? projects : [];
        if (!list.length) {
            setTasksByProject({});
            return;
        }
        setLoadingQueue(true);
        try {
            const entries = await Promise.all(
                list.map(async (proj) => {
                    try {
                        const res = await apiRequest('/qa/adjudication', {
                            params: { project_id: Number(proj.id) },
                        });
                        const rawTasks = Array.isArray(res?.tasks) ? res.tasks : [];
                        const enriched = rawTasks.map((t) => ({
                            ...t,
                            _projectId: Number(proj.id),
                            _projectName: proj.name || `Project #${proj.id}`,
                            _labels:
                                Array.isArray(proj.labels) && proj.labels.length > 0
                                    ? proj.labels
                                    : ['Positive', 'Neutral', 'Negative'],
                        }));
                        return [Number(proj.id), enriched];
                    } catch {
                        return [Number(proj.id), []];
                    }
                })
            );

            const nextMap = Object.fromEntries(entries);
            setTasksByProject(nextMap);

            setSelectedGoldLabels((prev) => {
                const next = { ...prev };
                for (const projTasks of Object.values(nextMap)) {
                    for (const t of projTasks) {
                        const key = `${t._projectId}:${t.id}`;
                        if (!next[key]) {
                            const picks = extractAnnotatorSelections(t);
                            next[key] =
                                picks[0]?.label && t._labels.includes(picks[0].label)
                                    ? picks[0].label
                                    : t.expected_label && t._labels.includes(t.expected_label)
                                        ? t.expected_label
                                        : t._labels[0] || '';
                        }
                    }
                }
                return next;
            });
        } finally {
            setLoadingQueue(false);
        }
    }, [projects]);

    useEffect(() => {
        loadAllAdjudicationTasks();
    }, [loadAllAdjudicationTasks]);

    const allQueueItems = useMemo(() => {
        const combined = Object.values(tasksByProject).flat();
        return combined.map((t) => {
            const selections = extractAnnotatorSelections(t);
            const uniqueLabels = Array.from(
                new Set(selections.map((s) => s.label).filter((lbl) => lbl && lbl !== '—'))
            );
            const hasConflict = uniqueLabels.length > 1;
            return {
                ...t,
                selections,
                uniqueLabels,
                hasConflict,
            };
        });
    }, [tasksByProject]);

    const filteredItems = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return allQueueItems.filter((item) => {
            if (
                selectedProjectFilter !== 'all' &&
                Number(item._projectId) !== Number(selectedProjectFilter)
            ) {
                return false;
            }
            if (onlyConflicts && !item.hasConflict) {
                return false;
            }
            if (!q) return true;

            const content = extractTaskContent(item);
            const haystack = [
                item.id,
                item.external_ref,
                item._projectName,
                content.primaryText,
                ...content.metaEntries.map((m) => m.value),
                ...item.selections.map((s) => `${s.annotator} ${s.label} ${s.note}`),
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();

            return haystack.includes(q);
        });
    }, [allQueueItems, selectedProjectFilter, onlyConflicts, searchQuery]);

    useEffect(() => {
        setCurrentPage(1);
    }, [selectedProjectFilter, onlyConflicts, searchQuery]);

    const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const pagedItems = useMemo(() => {
        const start = (safePage - 1) * PAGE_SIZE;
        return filteredItems.slice(start, start + PAGE_SIZE);
    }, [filteredItems, safePage]);

    const handleResolve = async (item) => {
        if (!canAdjudicateQa) {
            notify('error', 'Adjudicate QA permission is required.');
            return;
        }
        const key = `${item._projectId}:${item.id}`;
        const chosenLabel = selectedGoldLabels[key] || item._labels?.[0] || '';
        if (!chosenLabel) {
            notify('error', 'Select a gold label before resolving.');
            return;
        }

        setResolvingTaskId(key);
        try {
            await apiRequest('/qa/adjudicate', {
                method: 'POST',
                body: {
                    project_id: Number(item._projectId),
                    task_id: Number(item.id),
                    final_label: chosenLabel,
                },
            });
            notify(
                'success',
                `Resolved Task #${item.id} (${item._projectName}) as "${chosenLabel}".`
            );
            await Promise.all([loadAllAdjudicationTasks(), onRefreshOverview?.()]);
        } catch (err) {
            notify('error', err.message);
        } finally {
            setResolvingTaskId(null);
        }
    };

    const conflictCount = useMemo(
        () => allQueueItems.filter((i) => i.hasConflict).length,
        [allQueueItems]
    );

    return (
        <div className="space-y-5">
            {/* Top Header & High-Volume Filter Bar */}
            <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                            <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/25 text-amber-300 flex items-center justify-center">
                                <Scale className="w-4 h-4" />
                            </div>
                            <h2 className="text-base sm:text-lg font-semibold text-white">
                                Adjudication Workbench ({filteredItems.length} shown · {allQueueItems.length} total pending)
                            </h2>
                            {conflictCount > 0 && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                                    <AlertTriangle className="w-3 h-3" />
                                    {conflictCount} label splits
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-[#8e92a4]">
                            Inspect full annotated content and annotator selections side-by-side before assigning the final gold label.
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={loadAllAdjudicationTasks}
                        disabled={loadingQueue}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1e212e] hover:bg-[#272b3c] border border-white/[0.08] text-xs font-medium text-white cursor-pointer transition"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loadingQueue ? 'animate-spin' : ''}`} />
                        <span>{loadingQueue ? 'Syncing...' : 'Refresh Queue'}</span>
                    </button>
                </div>

                {/* Filter Controls for 100+ Item Queues */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 pt-1">
                    <div className="lg:col-span-4 relative flex items-center">
                        <Search className="w-3.5 h-3.5 text-[#8e92a4] left-3 absolute pointer-events-none" />
                        <input
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search task ID, ref, text, or annotator..."
                            className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl pl-9 pr-3.5 py-2 text-xs text-white"
                        />
                    </div>

                    <div className="lg:col-span-4 flex items-center gap-2">
                        <Filter className="w-3.5 h-3.5 text-[#8e92a4] shrink-0" />
                        <select
                            value={selectedProjectFilter}
                            onChange={(e) => setSelectedProjectFilter(e.target.value)}
                            className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white cursor-pointer"
                        >
                            <option value="all" className="bg-[#161821] text-white">
                                All Projects ({allQueueItems.length})
                            </option>
                            {(Array.isArray(projects) ? projects : []).map((proj) => {
                                const count = (tasksByProject[Number(proj.id)] || []).length;
                                return (
                                    <option key={proj.id} value={String(proj.id)} className="bg-[#161821] text-white">
                                        {proj.name} ({count})
                                    </option>
                                );
                            })}
                        </select>
                    </div>

                    <div className="lg:col-span-4 flex items-center justify-between bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2">
                        <label className="inline-flex items-center gap-2 text-xs text-[#d6d9e4] cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={onlyConflicts}
                                onChange={(e) => setOnlyConflicts(e.target.checked)}
                            />
                            <span>Only label disagreements</span>
                        </label>
                        <span className="text-[11px] font-mono text-[#8e92a4]">
                            Page {safePage}/{totalPages}
                        </span>
                    </div>
                </div>
            </div>

            {/* Adjudication Items List */}
            {pagedItems.length > 0 ? (
                <div className="space-y-3">
                    {pagedItems.map((item) => {
                        const key = `${item._projectId}:${item.id}`;
                        const content = extractTaskContent(item);
                        const currentLabel =
                            selectedGoldLabels[key] || item._labels?.[0] || '';
                        const isBusy = resolvingTaskId === key;

                        return (
                            <div
                                key={key}
                                className="bg-[#161821] border border-white/[0.07] rounded-2xl p-4 sm:p-5 space-y-4"
                            >
                                {/* Item Metadata Header */}
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.06]">
                                    <div className="flex flex-wrap items-center gap-2 text-xs">
                                        <span className="font-mono font-bold text-white bg-[#22273a] px-2.5 py-1 rounded-lg">
                                            Task #{item.id}
                                        </span>
                                        {item.external_ref && (
                                            <span className="font-mono text-[11px] text-[#8e92a4]">
                                                ref: {item.external_ref}
                                            </span>
                                        )}
                                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-blue-500/15 text-blue-300 border border-blue-500/25">
                                            {item._projectName}
                                        </span>
                                        {item.hasConflict ? (
                                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/25">
                                                Split Vote ({item.uniqueLabels.join(' vs ')})
                                            </span>
                                        ) : item.uniqueLabels.length === 1 ? (
                                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                                                Aligned ({item.uniqueLabels[0]})
                                            </span>
                                        ) : null}
                                    </div>

                                    {!canAdjudicateQa && (
                                        <span className="text-[11px] text-amber-300">
                                            Adjudicate QA permission required to resolve
                                        </span>
                                    )}
                                </div>

                                {/* Two-Column Workspace: Content Left, Annotator Selections & Resolution Right */}
                                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                                    {/* Annotated Content Viewer */}
                                    <div className="lg:col-span-7 bg-[#0e1016] border border-white/[0.06] rounded-2xl p-3.5 sm:p-4 space-y-2.5">
                                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#8e92a4]">
                                            <Layers className="w-3.5 h-3.5 text-blue-400" />
                                            <span>Annotated Content</span>
                                        </div>

                                        {content.primaryText ? (
                                            <p className="text-xs sm:text-sm leading-relaxed text-[#f4f5f7] whitespace-pre-wrap break-words">
                                                {content.primaryText}
                                            </p>
                                        ) : (
                                            <p className="text-xs text-[#8e92a4] italic">
                                                No primary text field present on this task.
                                            </p>
                                        )}

                                        {content.metaEntries.length > 0 && (
                                            <div className="pt-2 border-t border-white/[0.06] space-y-2">
                                                {content.metaEntries.map((m) => (
                                                    <div key={m.label} className="text-xs space-y-0.5">
                                                        <span className="text-[10px] font-mono uppercase text-[#8e92a4] block">
                                                            {m.label}
                                                        </span>
                                                        <div className="text-[#d6d9e4] whitespace-pre-wrap break-words bg-[#161821] rounded-xl p-2.5 border border-white/[0.04]">
                                                            {m.value}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    {/* Annotator Selections + Gold Label Picker */}
                                    <div className="lg:col-span-5 bg-[#1e212e] rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between gap-4">
                                        <div className="space-y-2.5">
                                            <div className="text-[11px] font-medium text-[#c5c9d6]">
                                                Annotator Selected Options ({item.selections.length})
                                            </div>

                                            {item.selections.length > 0 ? (
                                                <div className="space-y-2 max-h-48 overflow-y-auto pr-0.5">
                                                    {item.selections.map((sel) => (
                                                        <div
                                                            key={sel.id}
                                                            className="bg-[#12141c] border border-white/[0.06] rounded-xl px-3 py-2 text-xs space-y-1"
                                                        >
                                                            <div className="flex items-center justify-between gap-2">
                                                                <span className="text-[#9ea3b8] font-mono text-[11px] truncate">
                                                                    {sel.annotator}
                                                                </span>
                                                                <button
                                                                    type="button"
                                                                    disabled={!item._labels.includes(sel.label)}
                                                                    onClick={() =>
                                                                        setSelectedGoldLabels((prev) => ({
                                                                            ...prev,
                                                                            [key]: sel.label,
                                                                        }))
                                                                    }
                                                                    title="Use this annotator's option as Gold Label"
                                                                    className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-blue-500/20 hover:bg-blue-500/30 disabled:opacity-60 text-blue-200 border border-blue-500/30 cursor-pointer transition shrink-0"
                                                                >
                                                                    {sel.label}
                                                                </button>
                                                            </div>
                                                            {sel.note && (
                                                                <p className="text-[11px] text-[#8e92a4] break-words">
                                                                    Note: {sel.note}
                                                                </p>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <div className="bg-[#12141c] rounded-xl p-3 text-[11px] text-[#8e92a4]">
                                                    Individual annotator picks were not attached to this task payload. Choose the final gold label below.
                                                </div>
                                            )}
                                        </div>

                                        {/* Selectable Gold Label + Resolve Action */}
                                        <div className="pt-3 border-t border-white/[0.08] space-y-2">
                                            <div className="flex items-center justify-between text-[11px] text-[#8e92a4]">
                                                <label htmlFor={`gold-select-${key}`} className="font-medium text-white">
                                                    Final Gold Label
                                                </label>
                                                <span className="inline-flex items-center gap-1 text-[10px] text-blue-300">
                                                    <Sparkles className="w-3 h-3" />
                                                    Click any pick above to copy
                                                </span>
                                            </div>

                                            <div className="flex items-center gap-2">
                                                <select
                                                    id={`gold-select-${key}`}
                                                    value={currentLabel}
                                                    onChange={(e) =>
                                                        setSelectedGoldLabels((prev) => ({
                                                            ...prev,
                                                            [key]: e.target.value,
                                                        }))
                                                    }
                                                    className="flex-1 bg-[#0e1016] border border-white/[0.12] rounded-xl px-3 py-2 text-xs text-white cursor-pointer"
                                                >
                                                    {(item._labels || []).map((lbl) => (
                                                        <option
                                                            key={lbl}
                                                            value={lbl}
                                                            className="bg-[#161821] text-white"
                                                        >
                                                            {lbl}
                                                        </option>
                                                    ))}
                                                </select>

                                                <button
                                                    type="button"
                                                    disabled={!canAdjudicateQa || isBusy}
                                                    onClick={() => handleResolve(item)}
                                                    className="inline-flex items-center gap-1.5 bg-[#2563eb] hover:bg-blue-500 disabled:opacity-50 text-white font-semibold px-4 py-2 rounded-xl text-xs cursor-pointer transition shrink-0"
                                                >
                                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                                    <span>{isBusy ? 'Saving...' : 'Resolve'}</span>
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            ) : (
                <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] p-8 text-center text-xs text-[#8e92a4]">
                    {loadingQueue
                        ? 'Loading adjudication queue...'
                        : 'No adjudication tasks match your current filter.'}
                </div>
            )}

            {/* Pagination Footer for 100+ Tasks */}
            {filteredItems.length > PAGE_SIZE && (
                <div className="bg-[#161821] border border-white/[0.06] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span className="text-[#8e92a4]">
                        Showing {(safePage - 1) * PAGE_SIZE + 1}–
                        {Math.min(safePage * PAGE_SIZE, filteredItems.length)} of {filteredItems.length} items
                    </span>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            disabled={safePage <= 1}
                            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#1e212e] hover:bg-[#272b3c] disabled:opacity-40 text-white cursor-pointer"
                        >
                            <ChevronLeft className="w-3.5 h-3.5" />
                            <span>Previous</span>
                        </button>
                        <button
                            type="button"
                            disabled={safePage >= totalPages}
                            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#1e212e] hover:bg-[#272b3c] disabled:opacity-40 text-white cursor-pointer"
                        >
                            <span>Next</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}