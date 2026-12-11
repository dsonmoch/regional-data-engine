import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Lock, Shield, Trash2, UserPlus } from 'lucide-react';
import { apiRequest } from '../api/client';
import ConfirmModal from './ConfirmModal';

const PERMISSION_ITEMS = [
    { key: 'settle_payouts', label: 'Settle Payouts & TDS' },
    { key: 'manage_projects', label: 'Projects & Argilla Sync' },
    { key: 'manage_annotators', label: 'Annotators & NDA/KYC' },
    { key: 'adjudicate_qa', label: 'Adjudicate QA' },
    { key: 'export_and_backup', label: 'Export & DB Backup' },
];

const DEFAULT_ADMIN_PERMS = {
    settle_payouts: false,
    manage_projects: true,
    manage_annotators: true,
    adjudicate_qa: true,
    export_and_backup: false,
    manage_users: false,
};

function parseDetails(details) {
    if (!details) return {};
    if (typeof details === 'string') {
        try {
            const parsed = JSON.parse(details);
            return parsed && typeof parsed === 'object' ? parsed : { value: details };
        } catch {
            return { value: details };
        }
    }
    return typeof details === 'object' ? details : { value: String(details) };
}

function formatEventTitle(eventType) {
    if (!eventType) return 'System Event';
    return String(eventType)
        .split('_')
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ');
}

function formatAuditSummary(eventType, detailsObj) {
    if (eventType === 'task_adjudicated') {
        return `Resolved Task #${detailsObj.task_id ?? '?'} in Project #${detailsObj.project_id ?? '?'} as "${detailsObj.final_label ?? ''}"`;
    }
    const entries = Object.entries(detailsObj);
    if (!entries.length) return 'Recorded operational event';
    return entries
        .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
        .join(' · ');
}

function formatTimestamp(isoString) {
    if (!isoString) return '';
    const dt = new Date(isoString);
    if (Number.isNaN(dt.getTime())) return String(isoString);
    return dt.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export default function OperationsTab({
    currentUser,
    projectId,
    projects: propProjects,
    panelUsers,
    onRefreshPanelUsers,
    exportResult,
    backupResult,
    auditLogs,
    onBackup,
    notify,
}) {
    const isOwner = currentUser?.role === 'owner';
    const canBackup = isOwner || Boolean(currentUser?.permissions?.export_and_backup);

    const [fetchedProjects, setFetchedProjects] = useState([]);
    const availableProjects = useMemo(
        () => (Array.isArray(propProjects) && propProjects.length > 0 ? propProjects : fetchedProjects),
        [propProjects, fetchedProjects]
    );

    const [exportProjectId, setExportProjectId] = useState(() =>
        projectId ? String(projectId) : ''
    );
    const [exportingMode, setExportingMode] = useState(null); // 'all' | 'approved' | null
    const [localExportResult, setLocalExportResult] = useState(null);

    useEffect(() => {
        if (Array.isArray(propProjects) && propProjects.length > 0) return;
        apiRequest('/projects')
            .then((res) => {
                if (Array.isArray(res?.projects)) {
                    setFetchedProjects(res.projects);
                }
            })
            .catch(() => { });
    }, [propProjects]);

    useEffect(() => {
        if (availableProjects.length === 0) return;
        setExportProjectId((prev) => {
            if (prev && availableProjects.some((p) => String(p.id) === String(prev))) {
                return prev;
            }
            if (projectId && availableProjects.some((p) => String(p.id) === String(projectId))) {
                return String(projectId);
            }
            return String(availableProjects[0].id);
        });
    }, [availableProjects, projectId]);

    const activeExportResult = localExportResult || exportResult;

    const [newUserForm, setNewUserForm] = useState({
        username: '',
        full_name: '',
        password: '',
        role: 'admin',
        permissions: { ...DEFAULT_ADMIN_PERMS },
    });
    const [busyUser, setBusyUser] = useState(null);

    const [confirmState, setConfirmState] = useState({
        open: false,
        title: '',
        message: '',
        confirmLabel: 'Delete',
        loading: false,
        onConfirm: null,
    });

    const closeConfirm = useCallback(() => {
        setConfirmState((prev) => ({ ...prev, open: false, loading: false, onConfirm: null }));
    }, []);

    // Exclude annotators so this section lists admins (and owners) only
    const adminPanelUsers = useMemo(
        () => (panelUsers || []).filter((u) => (u.role || '').toLowerCase() !== 'annotator'),
        [panelUsers]
    );

    const handleOperationsExport = async ({ approvedOnly = false } = {}) => {
        if (!isOwner) {
            notify('error', 'Owner access is required to export deliverables.');
            return;
        }
        const pid = Number(exportProjectId);
        if (!pid) {
            notify('error', 'Select a project to export first.');
            return;
        }

        const proj = availableProjects.find((p) => Number(p.id) === pid);
        const modeKey = approvedOnly ? 'approved' : 'all';
        setExportingMode(modeKey);

        try {
            const res = await apiRequest(`/projects/${pid}/export`, {
                params: {
                    format: 'json',
                    approved_only: approvedOnly ? 'true' : 'false',
                },
            });
            const items = Array.isArray(res?.items) ? res.items : [];
            if (items.length === 0) {
                notify(
                    'error',
                    approvedOnly
                        ? `No approved annotations found for ${proj?.name || `Project #${pid}`}.`
                        : `No submitted annotations found for ${proj?.name || `Project #${pid}`}.`
                );
                return;
            }

            const jsonlBody = items.map((row) => JSON.stringify(row)).join('\n');
            const blob = new Blob([jsonlBody], {
                type: 'application/x-ndjson;charset=utf-8;',
            });
            const url = URL.createObjectURL(blob);
            const slug = (proj?.name || `project_${pid}`)
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '_')
                .replace(/^_|_$/g, '');
            const suffix = approvedOnly ? 'approved' : 'all_unfiltered';
            const filename = `${slug || `project_${pid}`}_${suffix}.jsonl`;

            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            setLocalExportResult({
                project_name: proj?.name || `Project #${pid}`,
                mode_label: approvedOnly ? 'Approved Only' : 'All (No Adjudication Check)',
                exported_count: items.length,
                file_path: filename,
            });
            notify(
                'success',
                `Exported ${items.length} ${approvedOnly ? 'approved ' : ''}row(s) from ${proj?.name || `Project #${pid}`}.`
            );
        } catch (err) {
            notify('error', err.message || 'Export failed.');
        } finally {
            setExportingMode(null);
        }
    };

    const handleCreateUser = async (e) => {
        e.preventDefault();
        try {
            await apiRequest('/auth/users', {
                method: 'POST',
                body: newUserForm,
            });
            notify('success', `Created ${newUserForm.role} account @${newUserForm.username}.`);
            setNewUserForm({
                username: '',
                full_name: '',
                password: '',
                role: 'admin',
                permissions: { ...DEFAULT_ADMIN_PERMS },
            });
            await onRefreshPanelUsers();
        } catch (err) {
            notify('error', err.message);
        }
    };

    const handleToggleUserPermission = async (userRow, permKey) => {
        if (userRow.role === 'owner') return;
        const nextPerms = {
            ...(userRow.permissions || {}),
            [permKey]: !userRow.permissions?.[permKey],
        };
        setBusyUser(userRow.username);
        try {
            await apiRequest(`/auth/users/${encodeURIComponent(userRow.username)}/permissions`, {
                method: 'PUT',
                body: { permissions: nextPerms },
            });
            notify('success', `Updated permissions for @${userRow.username}.`);
            await onRefreshPanelUsers();
        } catch (err) {
            notify('error', err.message);
        } finally {
            setBusyUser(null);
        }
    };

    const handleToggleUserActive = async (username) => {
        setBusyUser(username);
        try {
            await apiRequest(`/auth/users/${encodeURIComponent(username)}/toggle`, {
                method: 'PATCH',
            });
            notify('success', `Updated account status for @${username}.`);
            await onRefreshPanelUsers();
        } catch (err) {
            notify('error', err.message);
        } finally {
            setBusyUser(null);
        }
    };

    const requestDeleteAdminUser = (targetUser) => {
        setConfirmState({
            open: true,
            title: `Delete ${targetUser.role === 'owner' ? 'Owner' : 'Admin'} @${targetUser.username}?`,
            message: `Permanently delete account @${targetUser.username} (${targetUser.full_name})?`,
            confirmLabel: 'Delete Account',
            loading: false,
            onConfirm: async () => {
                setConfirmState((prev) => ({ ...prev, loading: true }));
                setBusyUser(targetUser.username);
                try {
                    await apiRequest(`/auth/users/${encodeURIComponent(targetUser.username)}`, {
                        method: 'DELETE',
                    });
                    notify('success', `Deleted account @${targetUser.username}.`);
                    await onRefreshPanelUsers();
                    closeConfirm();
                } catch (err) {
                    notify('error', err.message);
                    closeConfirm();
                } finally {
                    setBusyUser(null);
                }
            },
        });
    };

    return (
        <>
            <ConfirmModal
                open={confirmState.open}
                title={confirmState.title}
                message={confirmState.message}
                confirmLabel={confirmState.confirmLabel}
                loading={confirmState.loading}
                onConfirm={confirmState.onConfirm}
                onCancel={closeConfirm}
            />

            <div className="space-y-5">
                {/* OWNER-ONLY TEAM & PERMISSION MANAGEMENT */}
                {isOwner && (
                    <div className="bg-[#161821] border border-emerald-500/20 rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                                <Shield className="w-4 h-4 text-emerald-400" />
                                <h2 className="text-base font-medium text-white">
                                    Owner Console · Admin Users &amp; Permissions
                                </h2>
                            </div>
                            <span className="text-[11px] text-[#8e92a4]">
                                Only Owner accounts can create users or change role permissions
                            </span>
                        </div>

                        <form onSubmit={handleCreateUser} className="bg-[#1e212e] rounded-2xl p-4 space-y-3.5">
                            <div className="text-xs font-medium text-white flex items-center gap-1.5">
                                <UserPlus className="w-3.5 h-3.5 text-blue-400" />
                                <span>Add Admin or Owner User</span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                                <input
                                    required
                                    placeholder="Username (e.g. ops_lead)"
                                    value={newUserForm.username}
                                    onChange={(e) => setNewUserForm({ ...newUserForm, username: e.target.value })}
                                    className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white"
                                />
                                <input
                                    required
                                    placeholder="Full Name"
                                    value={newUserForm.full_name}
                                    onChange={(e) => setNewUserForm({ ...newUserForm, full_name: e.target.value })}
                                    className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white"
                                />
                                <input
                                    required
                                    type="password"
                                    minLength={8}
                                    placeholder="Password (min 8 chars)"
                                    value={newUserForm.password}
                                    onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                                    className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white"
                                />
                                <select
                                    value={newUserForm.role}
                                    onChange={(e) => setNewUserForm({ ...newUserForm, role: e.target.value })}
                                    className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white"
                                >
                                    <option value="admin">Role: Admin (Custom Perms)</option>
                                    <option value="owner">Role: Owner (Full Access)</option>
                                </select>
                            </div>

                            {newUserForm.role === 'admin' && (
                                <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-[#d6d9e4]">
                                    {PERMISSION_ITEMS.map((perm) => (
                                        <label key={perm.key} className="flex items-center gap-1.5 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={Boolean(newUserForm.permissions[perm.key])}
                                                onChange={(e) =>
                                                    setNewUserForm((prev) => ({
                                                        ...prev,
                                                        permissions: { ...prev.permissions, [perm.key]: e.target.checked },
                                                    }))
                                                }
                                            />
                                            <span>{perm.label}</span>
                                        </label>
                                    ))}
                                </div>
                            )}

                            <div className="flex justify-end">
                                <button
                                    type="submit"
                                    className="bg-[#2563eb] hover:bg-blue-500 text-white font-semibold px-4 py-2 rounded-xl text-xs cursor-pointer"
                                >
                                    Create User
                                </button>
                            </div>
                        </form>

                        {/* Managed Admin / Owner Users List (Annotators excluded) */}
                        <ul className="divide-y divide-white/[0.06] rounded-2xl bg-[#1e212e] overflow-hidden">
                            {adminPanelUsers.map((u) => {
                                const rowIsOwner = u.role === 'owner';
                                const isSelf = u.username === currentUser.username;
                                return (
                                    <li key={u.username} className="p-4 space-y-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2">
                                                <span className="text-sm font-semibold text-white">{u.full_name}</span>
                                                <span className="text-xs text-[#8e92a4]">@{u.username}</span>
                                                <span
                                                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase ${rowIsOwner
                                                        ? 'bg-emerald-500/15 text-emerald-300'
                                                        : 'bg-blue-500/15 text-blue-300'
                                                        }`}
                                                >
                                                    {u.role}
                                                </span>
                                            </div>

                                            {!isSelf && (
                                                <div className="flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        disabled={busyUser === u.username}
                                                        onClick={() => handleToggleUserActive(u.username)}
                                                        className={`px-3 py-1 rounded-full text-[11px] font-medium cursor-pointer ${u.active
                                                            ? 'bg-emerald-500/15 text-emerald-300'
                                                            : 'bg-rose-500/15 text-rose-300'
                                                            }`}
                                                    >
                                                        {u.active ? 'Account Active' : 'Account Disabled'}
                                                    </button>
                                                    {!rowIsOwner && (
                                                        <button
                                                            type="button"
                                                            disabled={busyUser === u.username}
                                                            onClick={() => requestDeleteAdminUser(u)}
                                                            className="px-2.5 py-1 rounded-full bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/20 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                                        >
                                                            <Trash2 className="w-3 h-3" /> Delete
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                        </div>

                                        {rowIsOwner ? (
                                            <div className="text-[11px] text-emerald-300/90">
                                                Unrestricted Owner access across all payouts, exports, backups, and user administration.
                                            </div>
                                        ) : (
                                            <div className="flex flex-wrap gap-2">
                                                {PERMISSION_ITEMS.map((perm) => {
                                                    const granted = Boolean(u.permissions?.[perm.key]);
                                                    return (
                                                        <button
                                                            key={perm.key}
                                                            type="button"
                                                            disabled={busyUser === u.username}
                                                            onClick={() => handleToggleUserPermission(u, perm.key)}
                                                            className={`px-3 py-1 rounded-full text-[11px] font-medium cursor-pointer transition ${granted
                                                                ? 'bg-blue-500/20 text-blue-200 border border-blue-500/30'
                                                                : 'bg-[#12141c] text-[#8e92a4] border border-white/[0.06]'
                                                                }`}
                                                        >
                                                            {perm.label}: {granted ? 'Allowed' : 'Restricted'}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </li>
                                );
                            })}

                            {adminPanelUsers.length === 0 && (
                                <li className="p-6 text-center text-xs text-[#8e92a4]">
                                    No admin or owner accounts found.
                                </li>
                            )}
                        </ul>
                    </div>
                )}

                {/* Export & Backup Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
                    <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h2 className="text-base font-medium text-white">
                                Deliverable Export
                            </h2>
                            {!isOwner && (
                                <span className="inline-flex items-center gap-1 text-[11px] text-amber-300 bg-amber-500/10 px-3 py-1 rounded-full">
                                    <Lock className="w-3 h-3" /> Owner Only
                                </span>
                            )}
                        </div>

                        {isOwner ? (
                            <div className="space-y-3">
                                <div className="space-y-1">
                                    <label
                                        htmlFor="ops-export-project-select"
                                        className="text-[11px] text-[#8e92a4]"
                                    >
                                        Select Project to Export
                                    </label>
                                    <select
                                        id="ops-export-project-select"
                                        value={exportProjectId}
                                        onChange={(e) => setExportProjectId(e.target.value)}
                                        disabled={availableProjects.length === 0}
                                        className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white"
                                    >
                                        {availableProjects.length === 0 ? (
                                            <option value="">No projects available</option>
                                        ) : (
                                            availableProjects.map((p) => (
                                                <option key={p.id} value={String(p.id)}>
                                                    #{p.id} · {p.name} ({p.task_type || 'classification'})
                                                </option>
                                            ))
                                        )}
                                    </select>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                    <button
                                        type="button"
                                        disabled={!exportProjectId || exportingMode !== null}
                                        onClick={() => handleOperationsExport({ approvedOnly: false })}
                                        className="inline-flex items-center gap-1.5 bg-[#2563eb] hover:bg-blue-500 disabled:opacity-50 text-white font-semibold px-3.5 py-2 rounded-xl text-xs cursor-pointer transition"
                                    >
                                        <Download className="w-3.5 h-3.5" />
                                        <span>
                                            {exportingMode === 'all'
                                                ? 'Exporting...'
                                                : 'Export All (No Adjudication Check)'}
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        disabled={!exportProjectId || exportingMode !== null}
                                        onClick={() => handleOperationsExport({ approvedOnly: true })}
                                        className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold px-3.5 py-2 rounded-xl text-xs cursor-pointer transition"
                                    >
                                        <Download className="w-3.5 h-3.5" />
                                        <span>
                                            {exportingMode === 'approved' ? 'Exporting...' : 'Export Approved'}
                                        </span>
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <p className="text-xs text-[#8e92a4]">
                                Direct deliverable exports are restricted to Owner accounts.
                            </p>
                        )}

                        {activeExportResult && (
                            <div className="bg-[#0e1016] border border-white/[0.06] rounded-2xl p-3.5 text-xs space-y-1.5">
                                {activeExportResult.project_name && (
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[#8e92a4]">Project</span>
                                        <span className="font-medium text-white truncate">
                                            {activeExportResult.project_name}
                                        </span>
                                    </div>
                                )}
                                {activeExportResult.mode_label && (
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[#8e92a4]">Mode</span>
                                        <span className="font-mono text-[11px] text-blue-300">
                                            {activeExportResult.mode_label}
                                        </span>
                                    </div>
                                )}
                                <div className="flex items-center justify-between">
                                    <span className="text-[#8e92a4]">Exported Rows</span>
                                    <span className="font-semibold text-emerald-400">
                                        {activeExportResult.exported_count}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[#8e92a4] shrink-0">File</span>
                                    <span className="font-mono text-[11px] text-[#c5c9d6] truncate">
                                        {activeExportResult.file_path}
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-3 h-fit">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h2 className="text-base font-medium text-white">SQLite Backup Snapshot</h2>
                            {canBackup ? (
                                <button
                                    type="button"
                                    onClick={onBackup}
                                    className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-4 py-1.5 rounded-full text-xs cursor-pointer"
                                >
                                    Run Backup
                                </button>
                            ) : (
                                <span className="inline-flex items-center gap-1 text-[11px] text-amber-300 bg-amber-500/10 px-3 py-1 rounded-full">
                                    <Lock className="w-3 h-3" /> Owner / Backup Perm Required
                                </span>
                            )}
                        </div>
                        {backupResult && (
                            <div className="bg-[#0e1016] border border-white/[0.06] rounded-2xl p-3.5 text-xs space-y-1.5">
                                <div className="flex items-center justify-between">
                                    <span className="text-[#8e92a4]">Status</span>
                                    <span className="font-semibold text-emerald-400 uppercase">
                                        {backupResult.status || 'ok'}
                                    </span>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-[#8e92a4] shrink-0">Snapshot Path</span>
                                    <span className="font-mono text-[11px] text-[#c5c9d6] truncate">
                                        {backupResult.backup_path}
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Audit Trail */}
                <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-3">
                    <h2 className="text-base font-medium text-white">Audit Trail ({auditLogs.length})</h2>
                    <ul className="space-y-2 max-h-96 overflow-y-auto">
                        {auditLogs.map((log) => {
                            const detailObj = parseDetails(log.details);
                            const entries = Object.entries(detailObj);
                            return (
                                <li
                                    key={log.id}
                                    className="bg-[#1e212e] rounded-2xl p-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                                >
                                    <div className="min-w-0 space-y-1.5">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="px-2.5 py-0.5 rounded-full bg-blue-500/15 text-blue-300 font-medium text-[11px]">
                                                {formatEventTitle(log.event_type)}
                                            </span>
                                            <span className="text-[11px] text-[#8e92a4]">by {log.actor}</span>
                                        </div>
                                        <p className="text-xs text-[#e2e5f0]">
                                            {formatAuditSummary(log.event_type, detailObj)}
                                        </p>
                                        {entries.length > 0 && (
                                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                                                {entries.map(([key, val]) => (
                                                    <span
                                                        key={key}
                                                        className="bg-[#12141c] border border-white/[0.06] rounded-lg px-2 py-0.5 text-[11px] text-[#c5c9d6]"
                                                    >
                                                        <span className="text-[#8e92a4]">{key.replace(/_/g, ' ')}:</span>{' '}
                                                        <span className="font-mono text-white">
                                                            {typeof val === 'object' ? JSON.stringify(val) : String(val)}
                                                        </span>
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                    <span className="text-[11px] text-[#8e92a4] shrink-0">
                                        {formatTimestamp(log.created_at)}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            </div>
        </>
    );
}