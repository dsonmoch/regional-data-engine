import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertCircle,
    CheckCircle2,
    ClipboardCheck,
    ExternalLink,
    FileAudio,
    Pause,
    Play,
    RefreshCw,
    RotateCcw,
    Volume2,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import FormattedGuidelines from './FormattedGuidelines';

const AUDIO_SPEEDS = [0.75, 1, 1.25];

function getGoogleDrivePreviewUrl(rawUrl) {
    if (!rawUrl) return '';
    const fileMatch = rawUrl.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (fileMatch) {
        return `https://drive.google.com/file/d/${fileMatch[1]}/preview`;
    }
    try {
        const parsed = new URL(rawUrl);
        if (parsed.hostname.includes('drive.google.com')) {
            const id = parsed.searchParams.get('id');
            if (id) return `https://drive.google.com/file/d/${id}/preview`;
        }
    } catch {
        // Ignore invalid URL strings
    }
    return '';
}

export default function WorkbenchTab({
    projects = [],
    selectedProjectId,
    setSelectedProjectId,
    onSelectProject,
    onReloadDashboard,
    onRefresh,
    showToast,
    notify,
}) {
    const [activeTask, setActiveTask] = useState(null);
    const [chosenLabel, setChosenLabel] = useState('');
    const [notes, setNotes] = useState('');
    const [playbackRate, setPlaybackRate] = useState(1);
    const [isPlaying, setIsPlaying] = useState(false);
    const [audioError, setAudioError] = useState('');
    const [taskStartMs, setTaskStartMs] = useState(() => Date.now());
    const [loadingTask, setLoadingTask] = useState(false);
    const [submittingTask, setSubmittingTask] = useState(false);

    const audioRef = useRef(null);
    const notesRef = useRef(null);

    const handleProjectSelect = useCallback(
        (nextId) => {
            const numericId = Number(nextId);
            if (!numericId) return;
            if (typeof setSelectedProjectId === 'function') {
                setSelectedProjectId(numericId);
            }
            if (typeof onSelectProject === 'function') {
                onSelectProject(numericId);
            }
        },
        [setSelectedProjectId, onSelectProject]
    );

    const handleReloadDashboard = useCallback(async () => {
        if (typeof onReloadDashboard === 'function') {
            await onReloadDashboard();
        }
        if (typeof onRefresh === 'function') {
            await onRefresh();
        }
    }, [onReloadDashboard, onRefresh]);

    const emitToast = useCallback(
        (type, message) => {
            if (typeof showToast === 'function') {
                showToast(type, message);
            } else if (typeof notify === 'function') {
                notify(type, message);
            }
        },
        [showToast, notify]
    );

    const currentProject = useMemo(
        () => projects.find((p) => Number(p.id) === Number(selectedProjectId)) || null,
        [projects, selectedProjectId]
    );

    const audioUrl = useMemo(() => {
        const p = activeTask?.payload || {};
        return p.audio_url || p.media_url || '';
    }, [activeTask]);

    const drivePreviewUrl = useMemo(() => getGoogleDrivePreviewUrl(audioUrl), [audioUrl]);

    const isAsrTask = useMemo(
        () => currentProject?.task_type === 'audio_asr' || Boolean(audioUrl),
        [currentProject, audioUrl]
    );

    const labels = useMemo(() => {
        if (currentProject?.labels?.length) return currentProject.labels;
        if (isAsrTask) return ['Valid', 'Noisy', 'Wrong_Language', 'Unintelligible'];
        return ['Positive', 'Neutral', 'Negative'];
    }, [currentProject, isAsrTask]);

    useEffect(() => {
        if (audioRef.current) {
            audioRef.current.playbackRate = playbackRate;
        }
    }, [playbackRate, audioUrl]);

    const toggleAudioPlayback = useCallback(() => {
        const el = audioRef.current;
        if (!el || !audioUrl) return;
        if (el.paused) {
            el.play().catch(() => {
                setAudioError('Browser could not play this audio stream directly.');
            });
        } else {
            el.pause();
        }
    }, [audioUrl]);

    const fetchNextTask = useCallback(
        async (pid) => {
            if (!pid) {
                setActiveTask(null);
                return;
            }
            setLoadingTask(true);
            setIsPlaying(false);
            setAudioError('');
            try {
                const res = await apiRequest('/worker/tasks/next', {
                    method: 'POST',
                    body: { project_id: Number(pid) },
                });
                const task = res.task || null;
                setActiveTask(task);
                setChosenLabel('');
                setNotes(task?.payload?.pre_transcript || '');
                setPlaybackRate(1);
                setTaskStartMs(Date.now());
            } catch (e) {
                emitToast('error', e.message);
            } finally {
                setLoadingTask(false);
            }
        },
        [emitToast]
    );

    useEffect(() => {
        if (selectedProjectId) {
            fetchNextTask(selectedProjectId);
        } else {
            setActiveTask(null);
        }
    }, [selectedProjectId, fetchNextTask]);

    const handleSubmitTask = useCallback(async () => {
        if (!activeTask || !chosenLabel.trim()) {
            emitToast('error', 'Select a label before submitting.');
            return;
        }
        if (
            isAsrTask &&
            ['valid', 'clean', 'approved'].includes(chosenLabel.trim().toLowerCase()) &&
            !notes.trim()
        ) {
            emitToast('error', 'Enter or verify the Assamese transcript before marking Valid.');
            notesRef.current?.focus();
            return;
        }
        setSubmittingTask(true);
        try {
            const elapsedSec = Math.max(1, Math.round((Date.now() - taskStartMs) / 1000));
            await apiRequest(`/worker/tasks/${activeTask.id}/submit`, {
                method: 'POST',
                body: {
                    human_label: chosenLabel.trim(),
                    notes: notes.trim(),
                    time_spent_sec: elapsedSec,
                },
            });
            await handleReloadDashboard();
            await fetchNextTask(selectedProjectId);
        } catch (e) {
            emitToast('error', e.message);
        } finally {
            setSubmittingTask(false);
        }
    }, [
        activeTask,
        chosenLabel,
        isAsrTask,
        notes,
        taskStartMs,
        selectedProjectId,
        handleReloadDashboard,
        fetchNextTask,
        emitToast,
    ]);

    useEffect(() => {
        if (!activeTask) return;
        const onKeyDown = (e) => {
            const isTyping = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
            if (!isTyping) {
                const idx = Number(e.key) - 1;
                if (idx >= 0 && idx < labels.length) {
                    e.preventDefault();
                    setChosenLabel(labels[idx]);
                    return;
                }
                if (e.code === 'Space' && audioUrl) {
                    e.preventDefault();
                    toggleAudioPlayback();
                    return;
                }
            }
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                handleSubmitTask();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [activeTask, labels, audioUrl, toggleAudioPlayback, handleSubmitTask]);

    return (
        <div className="space-y-6">
            <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-xs space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                        <label htmlFor="workbench-project-select" className="text-xs font-semibold text-slate-700">
                            Active Project:
                        </label>
                        <select
                            id="workbench-project-select"
                            value={selectedProjectId ?? ''}
                            onChange={(e) => handleProjectSelect(e.target.value)}
                            disabled={projects.length === 0}
                            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-900"
                        >
                            {projects.length === 0 ? (
                                <option value="">No projects assigned</option>
                            ) : (
                                projects.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {p.name} · ₹{p.rate_per_task_inr}/task ({p.remaining_tasks} left)
                                    </option>
                                ))
                            )}
                        </select>
                        {currentProject?.task_type && (
                            <span className="px-2.5 py-1 rounded-full text-[10px] font-mono uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                                {currentProject.task_type}
                            </span>
                        )}
                    </div>

                    <button
                        type="button"
                        disabled={!selectedProjectId || loadingTask}
                        onClick={() => fetchNextTask(selectedProjectId)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 cursor-pointer"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loadingTask ? 'animate-spin' : ''}`} /> Next Task
                    </button>
                </div>

                {currentProject?.guidelines_md && (
                    <FormattedGuidelines
                        text={currentProject.guidelines_md}
                        markdown={currentProject.guidelines_md}
                    />
                )}

                {loadingTask ? (
                    <div className="py-12 text-center text-xs text-slate-500">Loading next task...</div>
                ) : !activeTask ? (
                    <div className="py-12 text-center space-y-2">
                        <ClipboardCheck className="w-8 h-8 text-emerald-600 mx-auto" />
                        <div className="text-sm font-semibold text-slate-800">
                            {projects.length === 0
                                ? 'No active projects assigned to your account'
                                : 'No open tasks left in this project'}
                        </div>
                        <div className="text-xs text-slate-500">
                            Switch projects above or check your Earnings &amp; Submissions tabs.
                        </div>
                    </div>
                ) : (
                    <div className="space-y-5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                            <span>
                                Task <strong className="text-slate-800 font-mono">#{activeTask.id}</strong>
                                {activeTask.external_ref ? ` · ${activeTask.external_ref}` : ''}
                            </span>
                            <span>
                                Keys 1–{labels.length} to label
                                {audioUrl ? ' · Space to play/pause' : ''} · Ctrl+Enter to submit
                            </span>
                        </div>

                        <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-5 space-y-3.5">
                            {audioUrl && (
                                <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                                            <FileAudio className="w-4 h-4 text-emerald-600" />
                                            Audio Clip
                                            {activeTask.payload?.language ? ` (${activeTask.payload.language})` : ''}
                                        </span>
                                        <a
                                            href={audioUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 hover:underline"
                                        >
                                            <span>Open audio URL</span>
                                            <ExternalLink className="w-3 h-3" />
                                        </a>
                                    </div>

                                    <audio
                                        ref={audioRef}
                                        controls
                                        preload="metadata"
                                        src={audioUrl}
                                        onCanPlay={() => setAudioError('')}
                                        onPlay={() => {
                                            setAudioError('');
                                            setIsPlaying(true);
                                        }}
                                        onPause={() => setIsPlaying(false)}
                                        onEnded={() => setIsPlaying(false)}
                                        onError={() => {
                                            setIsPlaying(false);
                                            const code = audioRef.current?.error?.code;
                                            setAudioError(
                                                `Audio element could not load stream (error code ${code || 'unknown'}). Check sharing permissions or use Drive Preview below.`
                                            );
                                        }}
                                        className="w-full"
                                    />

                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                        <div className="flex items-center gap-1.5">
                                            <button
                                                type="button"
                                                onClick={toggleAudioPlayback}
                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-medium cursor-pointer"
                                            >
                                                {isPlaying ? (
                                                    <>
                                                        <Pause className="w-3.5 h-3.5" /> Pause
                                                    </>
                                                ) : (
                                                    <>
                                                        <Play className="w-3.5 h-3.5" /> Play
                                                    </>
                                                )}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (audioRef.current) {
                                                        audioRef.current.currentTime = 0;
                                                        audioRef.current.play().catch(() => { });
                                                    }
                                                }}
                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                                            >
                                                <RotateCcw className="w-3 h-3" /> Restart
                                            </button>
                                        </div>

                                        <div className="flex items-center gap-1">
                                            <Volume2 className="w-3.5 h-3.5 text-slate-400 mr-0.5" />
                                            {AUDIO_SPEEDS.map((spd) => (
                                                <button
                                                    key={spd}
                                                    type="button"
                                                    onClick={() => setPlaybackRate(spd)}
                                                    className={`px-2 py-0.5 rounded-lg font-mono text-[11px] cursor-pointer ${playbackRate === spd
                                                        ? 'bg-emerald-600 text-white'
                                                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                                        }`}
                                                >
                                                    {spd}x
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {audioError && (
                                        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-2">
                                            <div className="flex items-start gap-2">
                                                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                                                <span>{audioError}</span>
                                            </div>
                                            {drivePreviewUrl && (
                                                <iframe
                                                    title="Google Drive Audio Preview"
                                                    src={drivePreviewUrl}
                                                    allow="autoplay"
                                                    className="w-full h-16 rounded-lg border border-amber-200 bg-white"
                                                />
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {activeTask.payload?.prompt ? (
                                <>
                                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                                        Prompt
                                    </div>
                                    <p className="text-sm sm:text-base text-slate-900 leading-relaxed whitespace-pre-wrap">
                                        {activeTask.payload.prompt}
                                    </p>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                                        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                                            <div className="text-[11px] font-semibold text-emerald-700 mb-1">
                                                Response A
                                            </div>
                                            <p className="text-xs sm:text-sm text-slate-800 whitespace-pre-wrap">
                                                {activeTask.payload.response_a}
                                            </p>
                                        </div>
                                        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                                            <div className="text-[11px] font-semibold text-indigo-700 mb-1">
                                                Response B
                                            </div>
                                            <p className="text-xs sm:text-sm text-slate-800 whitespace-pre-wrap">
                                                {activeTask.payload.response_b}
                                            </p>
                                        </div>
                                    </div>
                                </>
                            ) : activeTask.payload?.text ? (
                                <p className="text-sm sm:text-base text-slate-900 leading-relaxed whitespace-pre-wrap">
                                    {activeTask.payload.text}
                                </p>
                            ) : !audioUrl ? (
                                <p className="text-xs font-mono text-slate-800 leading-relaxed whitespace-pre-wrap">
                                    {JSON.stringify(activeTask.payload, null, 2)}
                                </p>
                            ) : null}
                        </div>

                        <div className="flex flex-wrap gap-2.5">
                            {labels.map((lbl, idx) => {
                                const active = chosenLabel === lbl;
                                return (
                                    <button
                                        key={lbl}
                                        type="button"
                                        onClick={() => setChosenLabel(lbl)}
                                        className={`px-4 py-2.5 rounded-xl text-xs font-semibold border cursor-pointer transition ${active
                                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                            : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-400'
                                            }`}
                                    >
                                        <span className="opacity-70 mr-1.5 font-mono">[{idx + 1}]</span>
                                        {lbl}
                                    </button>
                                );
                            })}
                        </div>

                        <div className="space-y-3">
                            {isAsrTask ? (
                                <div className="space-y-1.5">
                                    <div className="flex items-center justify-between text-xs">
                                        <label className="font-medium text-slate-700">
                                            Assamese Transcript (edit pre-transcript if needed)
                                        </label>
                                        {activeTask.payload?.pre_transcript && (
                                            <button
                                                type="button"
                                                onClick={() => setNotes(activeTask.payload.pre_transcript)}
                                                className="text-[11px] font-medium text-emerald-700 hover:underline cursor-pointer"
                                            >
                                                Restore pre-transcript
                                            </button>
                                        )}
                                    </div>
                                    <textarea
                                        ref={notesRef}
                                        rows={3}
                                        value={notes}
                                        onChange={(e) => setNotes(e.target.value)}
                                        placeholder="Type or correct the spoken Assamese transcription..."
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900"
                                    />
                                </div>
                            ) : null}

                            <div className="flex flex-col sm:flex-row gap-3">
                                {!isAsrTask && (
                                    <input
                                        ref={notesRef}
                                        value={notes}
                                        onChange={(e) => setNotes(e.target.value)}
                                        placeholder="Optional note (ambiguity, dialect detail, etc.)"
                                        className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs"
                                    />
                                )}
                                <button
                                    type="button"
                                    disabled={submittingTask || !chosenLabel}
                                    onClick={handleSubmitTask}
                                    className="sm:ml-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white cursor-pointer"
                                >
                                    <CheckCircle2 className="w-4 h-4" />
                                    {submittingTask ? 'Submitting...' : 'Submit & Load Next'}
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}