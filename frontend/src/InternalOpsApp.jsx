import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    CheckCircle2,
    Database,
    Download,
    ExternalLink,
    FolderPlus,
    KeyRound,
    LogOut,
    Scale,
    Shield,
    Upload,
    UserPlus,
    Users,
    Wallet,
} from 'lucide-react';
import { apiRequest } from './api/client';
import { navigateToPortal } from './App';

const PERMISSION_KEYS = [
    { key: 'manage_projects', label: 'Manage Projects & Tasks' },
    { key: 'manage_annotators', label: 'Manage Annotators' },
    { key: 'adjudicate_qa', label: 'Adjudicate QA Disputes' },
    { key: 'settle_payouts', label: 'Settle UPI Payouts' },
    { key: 'export_and_backup', label: 'Export & DB Backup' },
    { key: 'manage_users', label: 'Manage Staff & RBAC' },
];

export default function InternalOpsApp({ currentUser, onLogout }) {
    const isOwner = currentUser.role === 'owner';
    const perms = currentUser.permissions || {};
    const can = (k) => isOwner || Boolean(perms[k]);

    const [tab, setTab] = useState('projects'); // 'projects' | 'annotators' | 'payouts' | 'team'
    const [projects, setProjects] = useState([]);
    const [selectedProjectId, setSelectedProjectId] = useState(null);
    const [assignments, setAssignments] = useState([]);
    const [disputedTasks, setDisputedTasks] = useState([]);

    const [annotators, setAnnotators] = useState([]);
    const [stats, setStats] = useState([]);
    const [unpaidPayouts, setUnpaidPayouts] = useState([]);
    const [payoutBatches, setPayoutBatches] = useState([]);
    const [staffUsers, setStaffUsers] = useState([]);
    const [auditLogs, setAuditLogs] = useState([]);

    const [toast, setToast] = useState(null);
    const showToast = useCallback((kind, text) => {
        setToast({ kind, text });
        setTimeout(() => setToast(null), 4500);
    }, []);

    // Project creation state
    const [projName, setProjName] = useState('');
    const [clientName, setClientName] = useState('');
    const [taskType, setTaskType] = useState('classification');
    const [labelsCsv, setLabelsCsv] = useState('Positive, Neutral, Negative');
    const [rateInr, setRateInr] = useState('5.0');
    const [overlapCount, setOverlapCount] = useState('2');
    const [guidelinesMd, setGuidelinesMd] = useState('');

    // Task import state
    const [jsonlInput, setJsonlInput] = useState('');
    const [assignUserId, setAssignUserId] = useState('');

    // Annotator provisioning state
    const [annUsername, setAnnUsername] = useState('');
    const [annFullName, setAnnFullName] = useState('');
    const [annTempPass, setAnnTempPass] = useState('');
    const [annPhone, setAnnPhone] = useState('');
    const [annUpi, setAnnUpi] = useState('');

    // Payout settlement state
    const [settleProjectId, setSettleProjectId] = useState('');
    const [settleUserId, setSettleUserId] = useState('');
    const [paymentRef, setPaymentRef] = useState('');
    const [tdsPct, setTdsPct] = useState('0');

    // Staff creation state (Owner only)
    const [staffUsername, setStaffUsername] = useState('');
    const [staffFullName, setStaffFullName] = useState('');
    const [staffRole, setStaffRole] = useState('admin');
    const [staffTempPass, setStaffTempPass] = useState('');

    const loadCoreData = useCallback(async () => {
        const [projRes, annRes, statsRes, unpaidRes, batchRes, auditRes] = await Promise.all([
            apiRequest('/projects'),
            apiRequest('/annotators'),
            apiRequest('/stats'),
            apiRequest('/payouts/unpaid'),
            apiRequest('/payouts/batches'),
            apiRequest('/ops/audit', { params: { limit: 25 } }),
        ]);

        const projList = projRes.projects || [];
        setProjects(projList);
        setSelectedProjectId((prev) => prev || projList[0]?.id || null);
        setAnnotators(annRes.annotators || []);
        setStats(statsRes.annotators || []);
        setUnpaidPayouts(unpaidRes.unpaid_payouts || []);
        setPayoutBatches(batchRes.batches || []);
        setAuditLogs(auditRes.audit_logs || []);

        if (isOwner) {
            const usersRes = await apiRequest('/auth/users');
            setStaffUsers((usersRes.users || []).filter((u) => u.role !== 'annotator'));
        }
    }, [isOwner]);

    useEffect(() => {
        loadCoreData().catch((e) => showToast('error', e.message));
    }, [loadCoreData, showToast]);

    const loadProjectDetails = useCallback(async (pid) => {
        if (!pid) return;
        const [assignRes, qaRes] = await Promise.all([
            apiRequest(`/projects/${pid}/assignments`),
            apiRequest('/qa/adjudication', { params: { project_id: pid } }),
        ]);
        setAssignments(assignRes.assignments || []);
        setDisputedTasks(qaRes.tasks || []);
    }, []);

    useEffect(() => {
        if (selectedProjectId) {
            loadProjectDetails(selectedProjectId).catch((e) => showToast('error', e.message));
        }
    }, [selectedProjectId, loadProjectDetails, showToast]);

    const selectedProject = useMemo(
        () => projects.find((p) => p.id === Number(selectedProjectId)) || null,
        [projects, selectedProjectId]
    );

    // -------------------- Handlers --------------------
    const handleCreateProject = async (e) => {
        e.preventDefault();
        try {
            const labels = labelsCsv
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
            const res = await apiRequest('/projects', {
                method: 'POST',
                body: {
                    name: projName,
                    client_name: clientName,
                    task_type: taskType,
                    labels,
                    rate_per_task_inr: Number(rateInr),
                    overlap_count: Number(overlapCount),
                    guidelines_md: guidelinesMd,
                },
            });
            setProjName('');
            setClientName('');
            setGuidelinesMd('');
            showToast('success', `Project "${res.project.name}" created.`);
            await loadCoreData();
            setSelectedProjectId(res.project.id);
        } catch (err) {
            showToast('error', err.message);
        }
    };

    const handleAssignWorker = async (e) => {
        e.preventDefault();
        if (!selectedProjectId || !assignUserId) return;
        try {
            await apiRequest(`/projects/${selectedProjectId}/assignments`, {
                method: 'POST',
                body: { user_ids: [Number(assignUserId)] },
            });
            setAssignUserId('');
            showToast('success', 'Annotator assigned to project.');
            await loadProjectDetails(selectedProjectId);
            await loadCoreData();
        } catch (err) {
            showToast('error', err.message);
        }
    };

    const handleImportJsonl = async (e) => {
        e.preventDefault();
        if (!selectedProjectId || !jsonlInput.trim()) return;
        try {
            const lines = jsonlInput
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean);
            const tasks = lines.map((line, idx) => {
                if (line.startsWith('{')) {
                    return JSON.parse(line);
                }
                return { external_ref: `line_${idx + 1}`, text: line };
            });
            const res = await apiRequest(`/projects/${selectedProjectId}/tasks/import`, {
                method: 'POST',
                body: { tasks },
            });
            setJsonlInput('');
            showToast('success', `Imported ${res.imported_count} tasks.`);
            await loadCoreData();
        } catch (err) {
            showToast('error', `Import failed: ${err.message}`);
        }
    };

    const handleJsonlFileUpload = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => setJsonlInput(String(reader.result || ''));
        reader.readAsText(file);
    };

    const handleAdjudicate = async (taskId, finalLabel) => {
        try {
            await apiRequest('/qa/adjudicate', {
                method: 'POST',
                body: {
                    project_id: Number(selectedProjectId),
                    task_id: Number(taskId),
                    final_label: finalLabel,
                },
            });
            showToast('success', `Task #${taskId} resolved as "${finalLabel}".`);
            await loadProjectDetails(selectedProjectId);
            await loadCoreData();
        } catch (err) {
            showToast('error', err.message);
        }
    };

    const handleExportDeliverable = async () => {
        if (!selectedProjectId) return;
        try {
            const res = await apiRequest(`/export/${selectedProjectId}`, { method: 'POST' });
            showToast('success', `Exported ${res.exported_count} records -> ${res.file_path}`);
        } catch (err) {
            showToast('error', err.message);
        }
    };

    const handleCreateAnnotator = async (e) => {
        e.preventDefault();
        try {
            const res = await apiRequest('/auth/users', {
                method: 'POST',
                body: {
                    username: annUsername,
                    full_name: annFullName,
                    role: 'annotator',
                    password: annTempPass,
                    phone: annPhone,
                    upi_id: annUpi,
                },
            });
            setAnnUsername('');
            setAnnFullName('');
            setAnnTempPass('');
            setAnnPhone('');
            setAnnUpi('');
            showToast(
                'success',
                `Issued annotator @${res.user.username} (must reset password on first login).`
            );
            await loadCoreData();
        } catch (err) {
            showToast('error', err.message);
        }
    };

    const handleToggleCompliance = async (ann, field) => {
        try {
            await apiRequest(`/annotators/${ann.username}`, {
                method: 'PATCH',
                body: { [field]: !ann[field] },
            });
            await loadCoreData();
        } catch (err) {
            showToast('error', err.message);
        }
    };

    const handleSettlePayout = async (e) => {
        e.preventDefault();
        try {
            const res = await apiRequest('/payouts/settle', {
                method: 'POST',
                body: {
                    project_id: Number(settleProjectId),
                    user_id: Number(settleUserId),
                    payment_ref: paymentRef,
                    tds_rate_pct: Number(tdsPct || 0),
                },
            });
            setPaymentRef('');
            showToast('success', `Settled ₹${res.net_inr} (Batch #${res.batch_id}).`);
            await loadCoreData();
        } catch (err) {
            showToast('error', err.message);
        }
    };

    const handleCreateStaff = async (e) => {
        e.preventDefault();
        try {
            await apiRequest('/auth/users', {
                method: 'POST',
                body: {
                    username: staffUsername,
                    full_name: staffFullName,
                    role: staffRole,
                    password: staffTempPass,
                },
            });
            setStaffUsername('');
            setStaffFullName('');
            setStaffTempPass('');
            showToast('success', `Staff user @${staffUsername} created.`);
            await loadCoreData();
        } catch (err) {
            showToast('error', err.message);
        }
    };

    const handleToggleStaffPerm = async (staff, permKey) => {
        try {
            const nextPerms = {
                ...(staff.permissions || {}),
                [permKey]: !staff.permissions?.[permKey],
            };
            await apiRequest(`/auth/users/${staff.username}/permissions`, {
                method: 'PUT',
                body: { permissions: nextPerms },
            });
            await loadCoreData();
        } catch (err) {
            showToast('error', err.message);
        }
    };

    const handleBackupDb = async () => {
        try {
            const res = await apiRequest('/ops/backup', { method: 'POST' });
            showToast('success', `Backup saved: ${res.backup_path}`);
        } catch (err) {
            showToast('error', err.message);
        }
    };

    return (
        <div className="min-h-screen bg-[#0c0d12] text-[#f4f5f7] pb-16">
            {/* Dark Internal Header */}
            <header className="bg-[#13151d] border-b border-white/[0.07] sticky top-0 z-20">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center font-bold text-sm">
                            IO
                        </div>
                        <div>
                            <div className="text-sm font-semibold text-white">IndicOps Internal Console</div>
                            <div className="text-[11px] text-[#8e92a4]">
                                Signed in as <span className="text-white font-medium">{currentUser.full_name}</span>{' '}
                                <span className="uppercase text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 ml-1">
                                    {currentUser.role}
                                </span>
                            </div>
                        </div>
                    </div>

                    <nav className="flex items-center gap-1.5 bg-[#0c0d12] p-1 rounded-2xl border border-white/[0.06]">
                        {[
                            { id: 'projects', label: 'Projects & QA' },
                            { id: 'annotators', label: 'Annotators' },
                            { id: 'payouts', label: 'UPI Payouts' },
                            ...(isOwner ? [{ id: 'team', label: 'Team & RBAC' }] : []),
                        ].map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => setTab(item.id)}
                                className={`px-3.5 py-1.5 rounded-xl text-xs font-medium cursor-pointer transition ${tab === item.id
                                    ? 'bg-indigo-600 text-white'
                                    : 'text-[#8e92a4] hover:text-white'
                                    }`}
                            >
                                {item.label}
                            </button>
                        ))}
                    </nav>

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => navigateToPortal('/studio')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs bg-white/[0.05] hover:bg-white/[0.1] text-[#c5c9d6] cursor-pointer"
                        >
                            <ExternalLink className="w-3.5 h-3.5" /> Studio URL
                        </button>
                        <button
                            type="button"
                            onClick={onLogout}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/20 cursor-pointer"
                        >
                            <LogOut className="w-3.5 h-3.5" /> Logout
                        </button>
                    </div>
                </div>
            </header>

            {toast && (
                <div className="max-w-7xl mx-auto px-4 sm:px-6 mt-4">
                    <div
                        className={`rounded-2xl px-4 py-2.5 text-xs border ${toast.kind === 'error'
                            ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                            : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                            }`}
                    >
                        {toast.text}
                    </div>
                </div>
            )}

            <main className="max-w-7xl mx-auto px-4 sm:px-6 mt-6 space-y-6">
                {/* TAB 1: PROJECTS, TASK IMPORT & QA ADJUDICATION */}
                {tab === 'projects' && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        {/* Left: Create Project */}
                        {can('manage_projects') && (
                            <form
                                onSubmit={handleCreateProject}
                                className="bg-[#161821] border border-white/[0.07] rounded-3xl p-5 space-y-3.5 h-fit"
                            >
                                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                                    <FolderPlus className="w-4 h-4 text-indigo-400" />
                                    <span>New Annotation Project</span>
                                </div>
                                <input
                                    required
                                    placeholder="Project Name (e.g. Assamese Intent v1)"
                                    value={projName}
                                    onChange={(e) => setProjName(e.target.value)}
                                    className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs"
                                />
                                <input
                                    required
                                    placeholder="Client Name"
                                    value={clientName}
                                    onChange={(e) => setClientName(e.target.value)}
                                    className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs"
                                />
                                <div className="grid grid-cols-3 gap-2">
                                    <select
                                        value={taskType}
                                        onChange={(e) => setTaskType(e.target.value)}
                                        className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-2.5 py-2 text-xs"
                                    >
                                        <option value="classification">Classification</option>
                                        <option value="rlhf_pair">RLHF Pair</option>
                                    </select>
                                    <input
                                        required
                                        type="number"
                                        step="0.5"
                                        placeholder="₹ / task"
                                        value={rateInr}
                                        onChange={(e) => setRateInr(e.target.value)}
                                        className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3 py-2 text-xs"
                                    />
                                    <input
                                        required
                                        type="number"
                                        min="1"
                                        max="5"
                                        placeholder="Overlap"
                                        value={overlapCount}
                                        onChange={(e) => setOverlapCount(e.target.value)}
                                        className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3 py-2 text-xs"
                                    />
                                </div>
                                <input
                                    required
                                    placeholder="Comma-separated labels"
                                    value={labelsCsv}
                                    onChange={(e) => setLabelsCsv(e.target.value)}
                                    className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs"
                                />
                                <textarea
                                    rows={2}
                                    placeholder="Annotator guidelines (shown in Studio)"
                                    value={guidelinesMd}
                                    onChange={(e) => setGuidelinesMd(e.target.value)}
                                    className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs"
                                />
                                <button
                                    type="submit"
                                    className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 rounded-xl text-xs cursor-pointer"
                                >
                                    Create Project
                                </button>
                            </form>
                        )}

                        {/* Right 2 Cols: Active Project Controls */}
                        <div className="lg:col-span-2 space-y-6">
                            <div className="bg-[#161821] border border-white/[0.07] rounded-3xl p-5 space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <select
                                        value={selectedProjectId || ''}
                                        onChange={(e) => setSelectedProjectId(Number(e.target.value))}
                                        className="bg-[#0e1016] border border-white/[0.1] rounded-xl px-3.5 py-2 text-xs font-medium text-white"
                                    >
                                        {projects.map((p) => (
                                            <option key={p.id} value={p.id}>
                                                #{p.id} {p.name} ({p.open_tasks}/{p.total_tasks} open · {p.disputed_tasks} disputed)
                                            </option>
                                        ))}
                                    </select>

                                    <div className="flex items-center gap-2">
                                        {can('export_and_backup') && (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={handleExportDeliverable}
                                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                                                >
                                                    <Download className="w-3.5 h-3.5" /> Export JSONL
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleBackupDb}
                                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs bg-white/[0.06] hover:bg-white/[0.1] cursor-pointer"
                                                >
                                                    <Database className="w-3.5 h-3.5" /> Backup DB
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>

                                {/* Assign Annotators */}
                                {selectedProject && (
                                    <div className="pt-2 border-t border-white/[0.06] space-y-3">
                                        <div className="text-xs font-semibold text-[#c5c9d6]">
                                            Assigned Annotators ({assignments.length})
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                            {assignments.map((a) => (
                                                <span
                                                    key={a.id}
                                                    className="text-[11px] px-2.5 py-1 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/20"
                                                >
                                                    {a.full_name} (@{a.username})
                                                </span>
                                            ))}
                                        </div>
                                        {can('manage_projects') && (
                                            <form onSubmit={handleAssignWorker} className="flex gap-2">
                                                <select
                                                    value={assignUserId}
                                                    onChange={(e) => setAssignUserId(e.target.value)}
                                                    className="flex-1 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3 py-2 text-xs"
                                                >
                                                    <option value="">Select annotator to assign...</option>
                                                    {annotators.map((a) => (
                                                        <option key={a.id} value={a.id}>
                                                            {a.full_name} (@{a.username})
                                                        </option>
                                                    ))}
                                                </select>
                                                <button
                                                    type="submit"
                                                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 cursor-pointer"
                                                >
                                                    Assign
                                                </button>
                                            </form>
                                        )}
                                    </div>
                                )}

                                {/* Import JSONL Tasks */}
                                {can('manage_projects') && selectedProject && (
                                    <form
                                        onSubmit={handleImportJsonl}
                                        className="pt-3 border-t border-white/[0.06] space-y-2.5"
                                    >
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-semibold text-[#c5c9d6]">
                                                Import Tasks (JSONL or 1 text per line)
                                            </span>
                                            <label className="inline-flex items-center gap-1.5 text-[11px] text-indigo-400 hover:text-indigo-300 cursor-pointer">
                                                <Upload className="w-3.5 h-3.5" /> Load .jsonl file
                                                <input
                                                    type="file"
                                                    accept=".jsonl,.txt,.json"
                                                    onChange={handleJsonlFileUpload}
                                                    className="hidden"
                                                />
                                            </label>
                                        </div>
                                        <textarea
                                            rows={4}
                                            placeholder={'{"text":"মই আজি বজাৰলৈ যাম","is_golden":false}\n{"text":"ধন্যবাদ","is_golden":true,"expected_label":"Positive"}'}
                                            value={jsonlInput}
                                            onChange={(e) => setJsonlInput(e.target.value)}
                                            className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl p-3 text-xs font-mono"
                                        />
                                        <button
                                            type="submit"
                                            className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 cursor-pointer"
                                        >
                                            Import into Queue
                                        </button>
                                    </form>
                                )}
                            </div>

                            {/* QA Adjudication Queue */}
                            <div className="bg-[#161821] border border-white/[0.07] rounded-3xl p-5 space-y-3">
                                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                                    <Scale className="w-4 h-4 text-amber-400" />
                                    <span>Disputed Tasks Queue ({disputedTasks.length})</span>
                                </div>
                                {disputedTasks.length === 0 ? (
                                    <p className="text-xs text-[#8e92a4]">No disputed tasks awaiting adjudication.</p>
                                ) : (
                                    <div className="space-y-3">
                                        {disputedTasks.map((t) => (
                                            <div
                                                key={t.id}
                                                className="bg-[#0e1016] border border-white/[0.07] rounded-2xl p-4 space-y-2.5"
                                            >
                                                <div className="text-xs text-white">
                                                    <span className="font-mono text-amber-300 mr-2">#{t.id}</span>
                                                    {t.payload?.text || t.payload?.prompt}
                                                </div>
                                                <div className="flex flex-wrap gap-2 text-[11px]">
                                                    {(t.submissions || []).map((s) => (
                                                        <span
                                                            key={s.user_id}
                                                            className="px-2.5 py-1 rounded-lg bg-white/[0.05] text-[#c5c9d6]"
                                                        >
                                                            @{s.username}: <strong>{s.human_label}</strong>
                                                        </span>
                                                    ))}
                                                </div>
                                                {can('adjudicate_qa') && (
                                                    <div className="flex flex-wrap gap-1.5 pt-1">
                                                        {(selectedProject?.labels || []).map((lbl) => (
                                                            <button
                                                                key={lbl}
                                                                type="button"
                                                                onClick={() => handleAdjudicate(t.id, lbl)}
                                                                className="px-3 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 cursor-pointer"
                                                            >
                                                                Resolve: {lbl}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* TAB 2: ANNOTATORS (CREDENTIAL ISSUER & COMPLIANCE) */}
                {tab === 'annotators' && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        {isOwner && (
                            <form
                                onSubmit={handleCreateAnnotator}
                                className="bg-[#161821] border border-white/[0.07] rounded-3xl p-5 space-y-3.5 h-fit"
                            >
                                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                                    <UserPlus className="w-4 h-4 text-emerald-400" />
                                    <span>Issue Annotator Credentials</span>
                                </div>
                                <p className="text-[11px] text-[#8e92a4]">
                                    Creates a Studio login with a temporary password. The annotator will set their own password on first sign-in.
                                </p>
                                <input
                                    required
                                    placeholder="Username (e.g. ann_ritu)"
                                    value={annUsername}
                                    onChange={(e) => setAnnUsername(e.target.value)}
                                    className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-mono"
                                />
                                <input
                                    required
                                    placeholder="Full Name"
                                    value={annFullName}
                                    onChange={(e) => setAnnFullName(e.target.value)}
                                    className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs"
                                />
                                <input
                                    required
                                    minLength={6}
                                    placeholder="Temporary Password (min 6 chars)"
                                    value={annTempPass}
                                    onChange={(e) => setAnnTempPass(e.target.value)}
                                    className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-mono"
                                />
                                <input
                                    placeholder="Phone (optional)"
                                    value={annPhone}
                                    onChange={(e) => setAnnPhone(e.target.value)}
                                    className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs"
                                />
                                <input
                                    placeholder="Initial UPI ID (annotator can edit later)"
                                    value={annUpi}
                                    onChange={(e) => setAnnUpi(e.target.value)}
                                    className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-mono"
                                />
                                <button
                                    type="submit"
                                    className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-2.5 rounded-xl text-xs cursor-pointer"
                                >
                                    Create Annotator Account
                                </button>
                            </form>
                        )}

                        <div className={`${isOwner ? 'lg:col-span-2' : 'lg:col-span-3'} bg-[#161821] border border-white/[0.07] rounded-3xl p-5 overflow-x-auto`}>
                            <h3 className="text-sm font-semibold text-white mb-4">Annotator Directory &amp; QA</h3>
                            <table className="w-full text-left text-xs">
                                <thead>
                                    <tr className="border-b border-white/[0.08] text-[#8e92a4]">
                                        <th className="py-2 pr-3">User</th>
                                        <th className="py-2 pr-3">UPI ID</th>
                                        <th className="py-2 pr-3">Submitted</th>
                                        <th className="py-2 pr-3">Golden %</th>
                                        <th className="py-2 pr-3">Unpaid ₹</th>
                                        <th className="py-2 pr-3">NDA / KYC</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-white/[0.05]">
                                    {annotators.map((ann) => {
                                        const st = stats.find((s) => s.user_id === ann.id) || {};
                                        return (
                                            <tr key={ann.id}>
                                                <td className="py-2.5 pr-3">
                                                    <div className="font-medium text-white">{ann.full_name}</div>
                                                    <div className="text-[11px] font-mono text-[#8e92a4]">@{ann.username}</div>
                                                </td>
                                                <td className="py-2.5 pr-3 font-mono text-[#c5c9d6]">{ann.upi_id || '—'}</td>
                                                <td className="py-2.5 pr-3">{st.total_submitted ?? 0}</td>
                                                <td className="py-2.5 pr-3">
                                                    {st.golden_accuracy_pct != null ? `${st.golden_accuracy_pct}%` : '—'}
                                                </td>
                                                <td className="py-2.5 pr-3 font-mono text-emerald-300">
                                                    ₹{Number(st.unpaid_payout_inr || 0).toFixed(2)}
                                                </td>
                                                <td className="py-2.5 pr-3 space-x-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleToggleCompliance(ann, 'nda_signed')}
                                                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold cursor-pointer ${ann.nda_signed
                                                            ? 'bg-emerald-500/20 text-emerald-300'
                                                            : 'bg-white/[0.06] text-[#8e92a4]'
                                                            }`}
                                                    >
                                                        NDA {ann.nda_signed ? '✓' : '✗'}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleToggleCompliance(ann, 'kyc_verified')}
                                                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold cursor-pointer ${ann.kyc_verified
                                                            ? 'bg-emerald-500/20 text-emerald-300'
                                                            : 'bg-white/[0.06] text-[#8e92a4]'
                                                            }`}
                                                    >
                                                        KYC {ann.kyc_verified ? '✓' : '✗'}
                                                    </button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* TAB 3: UPI PAYOUTS */}
                {tab === 'payouts' && (
                    <div className="space-y-6">
                        {can('settle_payouts') && (
                            <form
                                onSubmit={handleSettlePayout}
                                className="bg-[#161821] border border-white/[0.07] rounded-3xl p-5 flex flex-wrap items-end gap-3"
                            >
                                <div className="space-y-1">
                                    <label className="text-[11px] text-[#8e92a4]">Project</label>
                                    <select
                                        required
                                        value={settleProjectId}
                                        onChange={(e) => setSettleProjectId(e.target.value)}
                                        className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3 py-2 text-xs"
                                    >
                                        <option value="">Select project...</option>
                                        {projects.map((p) => (
                                            <option key={p.id} value={p.id}>
                                                #{p.id} {p.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[11px] text-[#8e92a4]">Annotator</label>
                                    <select
                                        required
                                        value={settleUserId}
                                        onChange={(e) => setSettleUserId(e.target.value)}
                                        className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3 py-2 text-xs"
                                    >
                                        <option value="">Select annotator...</option>
                                        {annotators.map((a) => (
                                            <option key={a.id} value={a.id}>
                                                {a.full_name} ({a.upi_id || 'no UPI'})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[11px] text-[#8e92a4]">UPI UTR / Ref</label>
                                    <input
                                        required
                                        placeholder="UTR4092837412"
                                        value={paymentRef}
                                        onChange={(e) => setPaymentRef(e.target.value)}
                                        className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3 py-2 text-xs font-mono"
                                    />
                                </div>
                                <div className="space-y-1 w-24">
                                    <label className="text-[11px] text-[#8e92a4]">TDS %</label>
                                    <input
                                        type="number"
                                        step="0.5"
                                        min="0"
                                        max="30"
                                        value={tdsPct}
                                        onChange={(e) => setTdsPct(e.target.value)}
                                        className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3 py-2 text-xs"
                                    />
                                </div>
                                <button
                                    type="submit"
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                                >
                                    <Wallet className="w-3.5 h-3.5" /> Settle UPI Payout
                                </button>
                            </form>
                        )}

                        <div className="bg-[#161821] border border-white/[0.07] rounded-3xl p-5 overflow-x-auto">
                            <h3 className="text-sm font-semibold text-white mb-3">Approved Unpaid Balances</h3>
                            <table className="w-full text-left text-xs">
                                <thead>
                                    <tr className="border-b border-white/[0.08] text-[#8e92a4]">
                                        <th className="py-2 pr-3">Project</th>
                                        <th className="py-2 pr-3">Annotator</th>
                                        <th className="py-2 pr-3">UPI ID</th>
                                        <th className="py-2 pr-3">Approved Tasks</th>
                                        <th className="py-2">Unpaid ₹</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-white/[0.05]">
                                    {unpaidPayouts.map((row) => (
                                        <tr key={`${row.project_id}-${row.user_id}`}>
                                            <td className="py-2.5 pr-3 font-mono">#{row.project_id}</td>
                                            <td className="py-2.5 pr-3">{row.full_name} (@{row.username})</td>
                                            <td className="py-2.5 pr-3 font-mono text-indigo-300">{row.upi_id || 'Missing UPI'}</td>
                                            <td className="py-2.5 pr-3">{row.unpaid_tasks}</td>
                                            <td className="py-2.5 font-mono font-bold text-emerald-300">
                                                ₹{Number(row.unpaid_inr).toFixed(2)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>

                        <div className="bg-[#161821] border border-white/[0.07] rounded-3xl p-5 overflow-x-auto">
                            <h3 className="text-sm font-semibold text-white mb-3">Settled Payout Batches</h3>
                            <table className="w-full text-left text-xs">
                                <thead>
                                    <tr className="border-b border-white/[0.08] text-[#8e92a4]">
                                        <th className="py-2 pr-3">Batch</th>
                                        <th className="py-2 pr-3">Annotator</th>
                                        <th className="py-2 pr-3">Tasks</th>
                                        <th className="py-2 pr-3">Net ₹</th>
                                        <th className="py-2 pr-3">UTR Ref</th>
                                        <th className="py-2">Settled By</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-white/[0.05]">
                                    {payoutBatches.map((b) => (
                                        <tr key={b.id}>
                                            <td className="py-2.5 pr-3 font-mono">#{b.id}</td>
                                            <td className="py-2.5 pr-3">{b.full_name}</td>
                                            <td className="py-2.5 pr-3">{b.task_count}</td>
                                            <td className="py-2.5 pr-3 font-mono text-emerald-300">
                                                ₹{Number(b.net_inr).toFixed(2)}
                                            </td>
                                            <td className="py-2.5 pr-3 font-mono">{b.payment_ref}</td>
                                            <td className="py-2.5 text-[#8e92a4]">{b.settled_by}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* TAB 4: OWNER-ONLY STAFF & RBAC */}
                {tab === 'team' && isOwner && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <form
                            onSubmit={handleCreateStaff}
                            className="bg-[#161821] border border-white/[0.07] rounded-3xl p-5 space-y-3.5 h-fit"
                        >
                            <div className="flex items-center gap-2 text-sm font-semibold text-white">
                                <Shield className="w-4 h-4 text-indigo-400" />
                                <span>Add Internal Staff</span>
                            </div>
                            <input
                                required
                                placeholder="Username"
                                value={staffUsername}
                                onChange={(e) => setStaffUsername(e.target.value)}
                                className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-mono"
                            />
                            <input
                                required
                                placeholder="Full Name"
                                value={staffFullName}
                                onChange={(e) => setStaffFullName(e.target.value)}
                                className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs"
                            />
                            <select
                                value={staffRole}
                                onChange={(e) => setStaffRole(e.target.value)}
                                className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs"
                            >
                                <option value="admin">Ops Admin</option>
                                <option value="owner">Co-Owner</option>
                            </select>
                            <input
                                required
                                minLength={6}
                                placeholder="Temporary Password"
                                value={staffTempPass}
                                onChange={(e) => setStaffTempPass(e.target.value)}
                                className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-mono"
                            />
                            <button
                                type="submit"
                                className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 rounded-xl text-xs cursor-pointer"
                            >
                                Create Staff Account
                            </button>
                        </form>

                        <div className="lg:col-span-2 space-y-6">
                            <div className="bg-[#161821] border border-white/[0.07] rounded-3xl p-5 space-y-4">
                                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                                    <Users className="w-4 h-4 text-indigo-400" />
                                    <span>Staff Permissions Matrix</span>
                                </div>
                                <div className="space-y-3">
                                    {staffUsers.map((st) => (
                                        <div
                                            key={st.id}
                                            className="bg-[#0e1016] border border-white/[0.06] rounded-2xl p-4 space-y-2.5"
                                        >
                                            <div className="flex items-center justify-between">
                                                <div>
                                                    <span className="font-semibold text-xs text-white">{st.full_name}</span>
                                                    <span className="text-[11px] font-mono text-[#8e92a4] ml-2">
                                                        @{st.username} ({st.role})
                                                    </span>
                                                </div>
                                            </div>
                                            {st.role === 'admin' && (
                                                <div className="flex flex-wrap gap-2">
                                                    {PERMISSION_KEYS.map((pk) => {
                                                        const active = Boolean(st.permissions?.[pk.key]);
                                                        return (
                                                            <button
                                                                key={pk.key}
                                                                type="button"
                                                                onClick={() => handleToggleStaffPerm(st, pk.key)}
                                                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] cursor-pointer border ${active
                                                                    ? 'bg-indigo-600/25 border-indigo-500/40 text-indigo-200'
                                                                    : 'bg-white/[0.03] border-white/[0.06] text-[#8e92a4]'
                                                                    }`}
                                                            >
                                                                <CheckCircle2 className="w-3 h-3" />
                                                                {pk.label}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <div className="bg-[#161821] border border-white/[0.07] rounded-3xl p-5 space-y-2">
                                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                                    <KeyRound className="w-4 h-4 text-emerald-400" />
                                    <span>Recent Audit Events</span>
                                </div>
                                <div className="max-h-60 overflow-y-auto divide-y divide-white/[0.05] text-xs">
                                    {auditLogs.map((log) => (
                                        <div key={log.id} className="py-2 flex items-center justify-between gap-3">
                                            <span>
                                                <strong className="text-indigo-300 font-mono">{log.event_type}</strong> by{' '}
                                                <span className="text-white">@{log.actor}</span>
                                            </span>
                                            <span className="text-[11px] text-[#8e92a4] font-mono">{log.created_at}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </main>
        </div>
    );
}