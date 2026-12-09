<<<<<<< HEAD
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    CheckCircle2,
    ClipboardCheck,
    Edit3,
    IndianRupee,
    KeyRound,
    LogOut,
    RefreshCw,
    ShieldCheck,
    Sparkles,
    UserCog,
} from 'lucide-react';
import { apiRequest } from '../api/client';

=======
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertCircle,
    CheckCircle2,
    ClipboardCheck,
    Edit3,
    ExternalLink,
    FileAudio,
    IndianRupee,
    KeyRound,
    LogOut,
    Pause,
    Play,
    RefreshCw,
    RotateCcw,
    ShieldCheck,
    Sparkles,
    UserCog,
    Volume2,
} from 'lucide-react';
import { apiRequest } from '../api/client';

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

>>>>>>> Integrating-Annotator-Dashboard
export default function AnnotatorStudio({ currentUser, onUserUpdated, onLogout }) {
    const [tab, setTab] = useState('workbench'); // 'workbench' | 'earnings' | 'profile'
    const [dashboard, setDashboard] = useState({
        projects: [],
        metrics: {
            total_submitted: 0,
            approved_unpaid_inr: 0,
            pending_review_inr: 0,
            paid_inr: 0,
            golden_accuracy_pct: null,
            golden_total: 0,
        },
        recent_submissions: [],
        payout_batches: [],
    });

    const [selectedProjectId, setSelectedProjectId] = useState(null);
    const [activeTask, setActiveTask] = useState(null);
    const [chosenLabel, setChosenLabel] = useState('');
    const [notes, setNotes] = useState('');
<<<<<<< HEAD
=======
    const [playbackRate, setPlaybackRate] = useState(1);
    const [isPlaying, setIsPlaying] = useState(false);
    const [audioError, setAudioError] = useState('');
>>>>>>> Integrating-Annotator-Dashboard
    const [taskStartMs, setTaskStartMs] = useState(() => Date.now());
    const [loadingTask, setLoadingTask] = useState(false);
    const [submittingTask, setSubmittingTask] = useState(false);

<<<<<<< HEAD
=======
    const audioRef = useRef(null);
    const notesRef = useRef(null);

>>>>>>> Integrating-Annotator-Dashboard
    // Edit existing submission modal/row state
    const [editingSubId, setEditingSubId] = useState(null);
    const [editLabel, setEditLabel] = useState('');
    const [editNotes, setEditNotes] = useState('');

    // Profile form
    const [fullName, setFullName] = useState(currentUser.full_name || '');
    const [phone, setPhone] = useState(currentUser.phone || '');
    const [upiId, setUpiId] = useState(currentUser.upi_id || '');
    const [bankLast4, setBankLast4] = useState(currentUser.bank_account_last4 || '');
    const [ifscCode, setIfscCode] = useState(currentUser.ifsc_code || '');
    const [savingProfile, setSavingProfile] = useState(false);

    // Password form (also used for mandatory first-login change)
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [savingPassword, setSavingPassword] = useState(false);

    const [toast, setToast] = useState(null);

    const showToast = useCallback((kind, text) => {
        setToast({ kind, text });
        setTimeout(() => setToast(null), 4500);
    }, []);

    const loadDashboard = useCallback(async () => {
        const res = await apiRequest('/worker/dashboard');
        setDashboard(res);
        setSelectedProjectId((prev) => prev || res.projects?.[0]?.id || null);
    }, []);

    useEffect(() => {
        loadDashboard().catch((e) => showToast('error', e.message));
    }, [loadDashboard, showToast]);

    const currentProject = useMemo(
        () => dashboard.projects.find((p) => p.id === Number(selectedProjectId)) || null,
        [dashboard.projects, selectedProjectId]
    );

<<<<<<< HEAD
    const fetchNextTask = useCallback(async (pid) => {
        if (!pid) return;
        setLoadingTask(true);
=======
    const audioUrl = useMemo(() => {
        const p = activeTask?.payload || {};
        return p.audio_url || p.media_url || '';
    }, [activeTask]);

    const drivePreviewUrl = useMemo(
        () => getGoogleDrivePreviewUrl(audioUrl),
        [audioUrl]
    );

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

    const fetchNextTask = useCallback(async (pid) => {
        if (!pid) return;
        setLoadingTask(true);
        setIsPlaying(false);
        setAudioError('');
>>>>>>> Integrating-Annotator-Dashboard
        try {
            const res = await apiRequest('/worker/tasks/next', {
                method: 'POST',
                body: { project_id: Number(pid) },
            });
<<<<<<< HEAD
            setActiveTask(res.task || null);
            setChosenLabel('');
            setNotes('');
=======
            const task = res.task || null;
            setActiveTask(task);
            setChosenLabel('');
            setNotes(task?.payload?.pre_transcript || '');
            setPlaybackRate(1);
>>>>>>> Integrating-Annotator-Dashboard
            setTaskStartMs(Date.now());
        } catch (e) {
            showToast('error', e.message);
        } finally {
            setLoadingTask(false);
        }
    }, [showToast]);

    useEffect(() => {
        if (tab === 'workbench' && selectedProjectId) {
            fetchNextTask(selectedProjectId);
        }
    }, [tab, selectedProjectId, fetchNextTask]);

    const handleSubmitTask = useCallback(async () => {
        if (!activeTask || !chosenLabel.trim()) {
            showToast('error', 'Select a label before submitting.');
            return;
        }
<<<<<<< HEAD
=======
        if (
            isAsrTask &&
            ['valid', 'clean', 'approved'].includes(chosenLabel.trim().toLowerCase()) &&
            !notes.trim()
        ) {
            showToast('error', 'Enter or verify the Assamese transcript before marking Valid.');
            notesRef.current?.focus();
            return;
        }
>>>>>>> Integrating-Annotator-Dashboard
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
            showToast('success', `Task #${activeTask.id} submitted.`);
            await loadDashboard();
            await fetchNextTask(selectedProjectId);
        } catch (e) {
            showToast('error', e.message);
        } finally {
            setSubmittingTask(false);
        }
<<<<<<< HEAD
    }, [activeTask, chosenLabel, notes, taskStartMs, selectedProjectId, loadDashboard, fetchNextTask, showToast]);

    // Number keys 1-9 select labels; Ctrl/Cmd+Enter submits
    useEffect(() => {
        if (tab !== 'workbench' || !activeTask) return;
        const labels = currentProject?.labels || [];
        const onKeyDown = (e) => {
            if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
            const idx = Number(e.key) - 1;
            if (idx >= 0 && idx < labels.length) {
                e.preventDefault();
                setChosenLabel(labels[idx]);
            } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
=======
    }, [activeTask, chosenLabel, isAsrTask, notes, taskStartMs, selectedProjectId, loadDashboard, fetchNextTask, showToast]);

    // Number keys 1-9 select labels; Space toggles audio; Ctrl/Cmd+Enter submits
    useEffect(() => {
        if (tab !== 'workbench' || !activeTask) return;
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
>>>>>>> Integrating-Annotator-Dashboard
                e.preventDefault();
                handleSubmitTask();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
<<<<<<< HEAD
    }, [tab, activeTask, currentProject, handleSubmitTask]);
=======
    }, [tab, activeTask, labels, audioUrl, toggleAudioPlayback, handleSubmitTask]);
>>>>>>> Integrating-Annotator-Dashboard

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
            showToast('success', `Updated annotation for Task #${sub.task_id}.`);
            await loadDashboard();
        } catch (e) {
            showToast('error', e.message);
        }
    };

    const handleSaveProfile = async (e) => {
        e.preventDefault();
        setSavingProfile(true);
        try {
            const res = await apiRequest('/worker/profile', {
                method: 'PUT',
                body: {
                    full_name: fullName,
                    phone,
                    upi_id: upiId,
                    bank_account_last4: bankLast4,
                    ifsc_code: ifscCode,
                },
            });
            if (res.user) onUserUpdated(res.user);
            showToast('success', 'Profile and UPI payout details saved.');
        } catch (err) {
            showToast('error', err.message);
        } finally {
            setSavingProfile(false);
        }
    };

    const handleChangePassword = async (e) => {
        e.preventDefault();
        if (newPassword !== confirmPassword) {
            showToast('error', 'New passwords do not match.');
            return;
        }
        setSavingPassword(true);
        try {
            const res = await apiRequest('/worker/change-password', {
                method: 'POST',
                body: {
                    current_password: currentPassword,
                    new_password: newPassword,
                },
            });
            if (res.user) onUserUpdated(res.user);
            setCurrentPassword('');
            setNewPassword('');
            setConfirmPassword('');
            showToast('success', 'Password updated successfully.');
        } catch (err) {
            showToast('error', err.message);
        } finally {
            setSavingPassword(false);
        }
    };

<<<<<<< HEAD
    const labels = currentProject?.labels?.length
        ? currentProject.labels
        : ['Positive', 'Neutral', 'Negative'];

=======
>>>>>>> Integrating-Annotator-Dashboard
    return (
        <div className="min-h-screen bg-[#f4f7f5] text-slate-900 pb-14">
            {/* Mandatory first-login password reset overlay */}
            {currentUser.must_change_password && (
                <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
                    <div className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-emerald-200 space-y-4">
                        <div className="flex items-center gap-2.5 text-emerald-700">
                            <KeyRound className="w-5 h-5" />
                            <h2 className="text-base font-bold">Set Your New Password</h2>
                        </div>
                        <p className="text-xs text-slate-600">
                            Your account was created with a temporary password. Choose a private password (min. 8 characters) before continuing.
                        </p>
                        <form onSubmit={handleChangePassword} className="space-y-3">
                            <input
                                required
                                type="password"
                                placeholder="Temporary / current password"
                                value={currentPassword}
                                onChange={(e) => setCurrentPassword(e.target.value)}
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                            />
                            <input
                                required
                                type="password"
                                minLength={8}
                                placeholder="New password (8+ chars)"
                                value={newPassword}
                                onChange={(e) => setNewPassword(e.target.value)}
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                            />
                            <input
                                required
                                type="password"
                                minLength={8}
                                placeholder="Confirm new password"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                            />
                            <div className="flex justify-end gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={onLogout}
                                    className="px-3.5 py-2 rounded-xl text-xs text-slate-600 hover:bg-slate-100 cursor-pointer"
                                >
                                    Sign Out
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingPassword}
                                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                                >
                                    {savingPassword ? 'Saving...' : 'Save Password'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Top Studio Header */}
            <header className="bg-white border-b border-slate-200/80 sticky top-0 z-20">
                <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                            <Sparkles className="w-4 h-4" />
                        </div>
                        <div>
                            <div className="text-sm font-bold text-slate-900">Annotator Studio</div>
                            <div className="text-[11px] text-slate-500">
                                {currentUser.full_name} · <span className="font-mono">@{currentUser.username}</span>
                            </div>
                        </div>
                    </div>

                    <nav className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-2xl">
                        <button
                            type="button"
                            onClick={() => setTab('workbench')}
                            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition ${tab === 'workbench' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                                }`}
                        >
                            Workbench
                        </button>
                        <button
                            type="button"
                            onClick={() => setTab('earnings')}
                            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition ${tab === 'earnings' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                                }`}
                        >
                            Earnings &amp; QA
                        </button>
                        <button
                            type="button"
                            onClick={() => setTab('profile')}
                            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition ${tab === 'profile' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                                }`}
                        >
                            Profile &amp; UPI
                        </button>
                    </nav>

                    <button
                        type="button"
                        onClick={onLogout}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700 border border-slate-200 cursor-pointer"
                    >
                        <LogOut className="w-3.5 h-3.5" /> Logout
                    </button>
                </div>
            </header>

            {toast && (
                <div className="max-w-6xl mx-auto px-4 sm:px-6 mt-4">
                    <div
                        className={`rounded-2xl px-4 py-2.5 text-xs font-medium border ${toast.kind === 'error'
                            ? 'bg-rose-50 border-rose-200 text-rose-700'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            }`}
                    >
                        {toast.text}
                    </div>
                </div>
            )}

            <main className="max-w-6xl mx-auto px-4 sm:px-6 mt-6 space-y-6">
                {/* Quick Summary Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                    <div className="bg-white rounded-2xl p-4 border border-slate-200/80">
                        <div className="text-[11px] text-slate-500">Tasks Completed</div>
                        <div className="text-xl font-bold text-slate-900 mt-1">
                            {dashboard.metrics.total_submitted}
                        </div>
                    </div>
                    <div className="bg-white rounded-2xl p-4 border border-slate-200/80">
                        <div className="text-[11px] text-slate-500">Golden Accuracy</div>
                        <div className="text-xl font-bold text-emerald-700 mt-1">
                            {dashboard.metrics.golden_accuracy_pct != null
                                ? `${dashboard.metrics.golden_accuracy_pct}%`
                                : '—'}
                        </div>
                    </div>
                    <div className="bg-white rounded-2xl p-4 border border-slate-200/80">
                        <div className="text-[11px] text-slate-500">Approved Unpaid</div>
                        <div className="text-xl font-bold text-slate-900 mt-1">
                            ₹{dashboard.metrics.approved_unpaid_inr.toFixed(2)}
                        </div>
                    </div>
                    <div className="bg-white rounded-2xl p-4 border border-slate-200/80">
                        <div className="text-[11px] text-slate-500">Total Paid Out</div>
                        <div className="text-xl font-bold text-emerald-700 mt-1">
                            ₹{dashboard.metrics.paid_inr.toFixed(2)}
                        </div>
                    </div>
                </div>

                {/* TAB 1: WORKBENCH */}
                {tab === 'workbench' && (
                    <div className="space-y-6">
                        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-xs space-y-5">
                            <div className="flex flex-wrap items-center justify-between gap-3">
<<<<<<< HEAD
                                <div className="flex items-center gap-3">
=======
                                <div className="flex flex-wrap items-center gap-3">
>>>>>>> Integrating-Annotator-Dashboard
                                    <label className="text-xs font-semibold text-slate-700">Active Project:</label>
                                    <select
                                        value={selectedProjectId || ''}
                                        onChange={(e) => setSelectedProjectId(Number(e.target.value))}
                                        className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-900"
                                    >
                                        {dashboard.projects.map((p) => (
                                            <option key={p.id} value={p.id}>
                                                {p.name} · ₹{p.rate_per_task_inr}/task ({p.remaining_tasks} left)
                                            </option>
                                        ))}
                                    </select>
<<<<<<< HEAD
=======
                                    {currentProject?.task_type && (
                                        <span className="px-2.5 py-1 rounded-full text-[10px] font-mono uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                                            {currentProject.task_type}
                                        </span>
                                    )}
>>>>>>> Integrating-Annotator-Dashboard
                                </div>

                                <button
                                    type="button"
                                    onClick={() => fetchNextTask(selectedProjectId)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                                >
                                    <RefreshCw className="w-3.5 h-3.5" /> Next Task
                                </button>
                            </div>

                            {currentProject?.guidelines_md && (
                                <div className="bg-emerald-50/70 border border-emerald-200/70 rounded-2xl p-3.5 text-xs text-slate-700">
                                    <span className="font-semibold text-emerald-800">Guidelines: </span>
                                    {currentProject.guidelines_md}
                                </div>
                            )}

                            {loadingTask ? (
                                <div className="py-12 text-center text-xs text-slate-500">Loading next task...</div>
                            ) : !activeTask ? (
                                <div className="py-12 text-center space-y-2">
                                    <ClipboardCheck className="w-8 h-8 text-emerald-600 mx-auto" />
                                    <div className="text-sm font-semibold text-slate-800">
                                        No open tasks left in this project
                                    </div>
                                    <div className="text-xs text-slate-500">
                                        Switch projects above or check your Earnings &amp; QA tab.
                                    </div>
                                </div>
                            ) : (
                                <div className="space-y-5">
<<<<<<< HEAD
                                    <div className="flex items-center justify-between text-[11px] text-slate-500">
=======
                                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
>>>>>>> Integrating-Annotator-Dashboard
                                        <span>
                                            Task <strong className="text-slate-800 font-mono">#{activeTask.id}</strong>
                                            {activeTask.external_ref ? ` · ${activeTask.external_ref}` : ''}
                                        </span>
<<<<<<< HEAD
                                        <span>Keys 1–{labels.length} to label · Ctrl+Enter to submit</span>
                                    </div>

                                    {/* Task Content */}
                                    <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-5 space-y-3">
=======
                                        <span>
                                            Keys 1–{labels.length} to label
                                            {audioUrl ? ' · Space to play/pause' : ''} · Ctrl+Enter to submit
                                        </span>
                                    </div>

                                    {/* Task Content (Audio ASR, RLHF Pair, or Text) */}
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

>>>>>>> Integrating-Annotator-Dashboard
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
<<<<<<< HEAD
                                        ) : (
                                            <p className="text-sm sm:text-base text-slate-900 leading-relaxed whitespace-pre-wrap">
                                                {activeTask.payload?.text || JSON.stringify(activeTask.payload, null, 2)}
                                            </p>
                                        )}
=======
                                        ) : activeTask.payload?.text ? (
                                            <p className="text-sm sm:text-base text-slate-900 leading-relaxed whitespace-pre-wrap">
                                                {activeTask.payload.text}
                                            </p>
                                        ) : !audioUrl ? (
                                            <p className="text-xs font-mono text-slate-800 leading-relaxed whitespace-pre-wrap">
                                                {JSON.stringify(activeTask.payload, null, 2)}
                                            </p>
                                        ) : null}
>>>>>>> Integrating-Annotator-Dashboard
                                    </div>

                                    {/* Label Buttons */}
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

<<<<<<< HEAD
                                    {/* Optional Note + Submit */}
                                    <div className="flex flex-col sm:flex-row gap-3">
                                        <input
                                            value={notes}
                                            onChange={(e) => setNotes(e.target.value)}
                                            placeholder="Optional note (ambiguity, dialect detail, etc.)"
                                            className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs"
                                        />
                                        <button
                                            type="button"
                                            disabled={submittingTask || !chosenLabel}
                                            onClick={handleSubmitTask}
                                            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white cursor-pointer"
                                        >
                                            <CheckCircle2 className="w-4 h-4" />
                                            {submittingTask ? 'Submitting...' : 'Submit & Load Next'}
                                        </button>
=======
                                    {/* Transcript / Notes + Submit */}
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
>>>>>>> Integrating-Annotator-Dashboard
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Recent Submissions (with ability to edit before payout) */}
                        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 space-y-4">
                            <h3 className="text-sm font-bold text-slate-900">Your Recent Submissions</h3>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                    <thead>
                                        <tr className="border-b border-slate-200 text-slate-500">
                                            <th className="py-2 pr-3">Task</th>
                                            <th className="py-2 pr-3">Project</th>
<<<<<<< HEAD
                                            <th className="py-2 pr-3">Text / Prompt</th>
                                            <th className="py-2 pr-3">Your Label</th>
=======
                                            <th className="py-2 pr-3">Text / Prompt / Clip</th>
                                            <th className="py-2 pr-3">Your Label</th>
                                            <th className="py-2 pr-3">Transcript / Notes</th>
>>>>>>> Integrating-Annotator-Dashboard
                                            <th className="py-2 pr-3">Rate</th>
                                            <th className="py-2 pr-3">Payout</th>
                                            <th className="py-2 text-right">Edit</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {dashboard.recent_submissions.map((sub) => {
                                            const isEditing = editingSubId === sub.id;
                                            const preview =
<<<<<<< HEAD
                                                sub.payload?.text || sub.payload?.prompt || JSON.stringify(sub.payload);
=======
                                                sub.payload?.text ||
                                                sub.payload?.prompt ||
                                                sub.payload?.audio_url ||
                                                JSON.stringify(sub.payload);
>>>>>>> Integrating-Annotator-Dashboard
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
                                                                {(sub.labels?.length ? sub.labels : labels).map((l) => (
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
<<<<<<< HEAD
=======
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
>>>>>>> Integrating-Annotator-Dashboard
                                                    <td className="py-2.5 pr-3 font-mono">₹{Number(sub.rate_inr).toFixed(2)}</td>
                                                    <td className="py-2.5 pr-3 capitalize text-slate-600">{sub.payout_status}</td>
                                                    <td className="py-2.5 text-right">
                                                        {!sub.editable ? (
                                                            <span className="text-[11px] text-slate-400">Locked</span>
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
<<<<<<< HEAD
                                                                    className="px-2 py-1 rounded-lg bg-slate-100 text-slate-600 text-[11px] cursor-pointer"
=======
                                                                    className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 text-[11px] cursor-pointer"
>>>>>>> Integrating-Annotator-Dashboard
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
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}

                {/* TAB 2: EARNINGS & PAYOUT HISTORY */}
                {tab === 'earnings' && (
                    <div className="space-y-6">
                        <div className="bg-white rounded-3xl p-6 border border-slate-200/80 space-y-4">
                            <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                                <IndianRupee className="w-4 h-4 text-emerald-600" />
                                <span>UPI Payout Batches</span>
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
                                        {dashboard.payout_batches.map((b) => (
                                            <tr key={b.id}>
                                                <td className="py-2.5 pr-3 font-mono">#{b.id}</td>
                                                <td className="py-2.5 pr-3">{b.project_name}</td>
                                                <td className="py-2.5 pr-3">{b.task_count}</td>
                                                <td className="py-2.5 pr-3 font-mono">₹{Number(b.gross_inr).toFixed(2)}</td>
                                                <td className="py-2.5 pr-3 font-mono">₹{Number(b.tds_inr).toFixed(2)}</td>
                                                <td className="py-2.5 pr-3 font-mono font-bold text-emerald-700">
                                                    ₹{Number(b.net_inr).toFixed(2)}
                                                </td>
                                                <td className="py-2.5 pr-3 font-mono">{b.upi_id_snapshot || '—'}</td>
                                                <td className="py-2.5 font-mono">{b.payment_ref}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}

                {/* TAB 3: PROFILE, UPI & PASSWORD */}
                {tab === 'profile' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <form
                            onSubmit={handleSaveProfile}
                            className="bg-white rounded-3xl p-6 border border-slate-200/80 space-y-4"
                        >
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                                    <UserCog className="w-4 h-4 text-emerald-600" />
                                    <span>Personal &amp; Payment Details</span>
                                </div>
                                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    {currentUser.kyc_verified ? 'KYC Verified' : 'Standard'}
                                </span>
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs text-slate-600">Full Name</label>
                                <input
                                    required
                                    value={fullName}
                                    onChange={(e) => setFullName(e.target.value)}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs text-slate-600">Phone Number</label>
                                <input
                                    value={phone}
                                    onChange={(e) => setPhone(e.target.value)}
                                    placeholder="+91 98XXXXXXXX"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs text-slate-600">UPI ID (for payouts)</label>
                                <input
                                    value={upiId}
                                    onChange={(e) => setUpiId(e.target.value)}
                                    placeholder="yourname@okaxis"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-mono"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label className="text-xs text-slate-600">Bank Account (Last 4)</label>
                                    <input
                                        maxLength={4}
                                        value={bankLast4}
                                        onChange={(e) => setBankLast4(e.target.value)}
                                        placeholder="1234"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-mono"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-xs text-slate-600">IFSC Code</label>
                                    <input
                                        value={ifscCode}
                                        onChange={(e) => setIfscCode(e.target.value)}
                                        placeholder="SBIN000XXXX"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-mono uppercase"
                                    />
                                </div>
                            </div>

                            <button
                                type="submit"
                                disabled={savingProfile}
                                className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                            >
                                {savingProfile ? 'Saving...' : 'Save Profile & Payment Details'}
                            </button>
                        </form>

                        <form
                            onSubmit={handleChangePassword}
                            className="bg-white rounded-3xl p-6 border border-slate-200/80 space-y-4 h-fit"
                        >
                            <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                                <KeyRound className="w-4 h-4 text-emerald-600" />
                                <span>Change Password</span>
                            </div>
                            <p className="text-xs text-slate-500">
                                Update your password anytime. Use at least 8 characters.
                            </p>
                            <input
                                required
                                type="password"
                                placeholder="Current password"
                                value={currentPassword}
                                onChange={(e) => setCurrentPassword(e.target.value)}
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                            />
                            <input
                                required
                                type="password"
                                minLength={8}
                                placeholder="New password (8+ chars)"
                                value={newPassword}
                                onChange={(e) => setNewPassword(e.target.value)}
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                            />
                            <input
                                required
                                type="password"
                                minLength={8}
                                placeholder="Confirm new password"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                            />
                            <button
                                type="submit"
                                disabled={savingPassword}
                                className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white cursor-pointer"
                            >
                                {savingPassword ? 'Updating...' : 'Update Password'}
                            </button>
                        </form>
                    </div>
                )}
            </main>
        </div>
    );
}