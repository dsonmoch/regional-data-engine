import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    Database,
    FolderKanban,
    Pencil,
    Plus,
    RefreshCw,
    Trash2,
    Upload,
    Users,
    X,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import ConfirmModal from './ConfirmModal';
import MultiSelectDropdown from './MultiSelectDropdown';

const ASR_DEFAULT_LABELS = 'Valid, Noisy, Wrong_Language, Unintelligible';
const ASR_DEFAULT_GUIDELINES =
    'Transcribe spoken Assamese accurately in Assamese Unicode script. Preserve standard loanwords cleanly, avoid guessing unintelligible speech, and select the matching audio quality label.';

const INITIAL_PROJECT_FORM = {
    name: '',
    client_name: '',
    task_type: 'classification',
    labels_csv: 'Positive, Neutral, Negative',
    guidelines_md: '',
    rate_per_task_inr: 4.5,
    min_golden_accuracy_pct: 85,
    overlap_count: 2,
};

const INITIAL_SOURCE_FORM = {
    name: '',
    provider: 's3',
    file_format: 'auto',
    source_uri: '',
    auto_sync_enabled: true,
    poll_interval_minutes: 15,
};

export default function ProjectsArgillaTab({
    canManageProjects = true,
    projectId,
    setProjectId,
    projects,
    workspacesData,
    onRefreshProjects,
    onRefreshOverview,
    notify,
}) {
    // Project Create / Edit Modal
    const [projectModalOpen, setProjectModalOpen] = useState(false);
    const [editingProjectId, setEditingProjectId] = useState(null);
    const [projectForm, setProjectForm] = useState(INITIAL_PROJECT_FORM);
    const [savingProject, setSavingProject] = useState(false);

    // Project Action Popups ('assign' | 'import' | 'sources' | null)
    const [activePopup, setActivePopup] = useState(null);
    const [popupProjectId, setPopupProjectId] = useState(null);

    const [assignedWorkers, setAssignedWorkers] = useState([]);
    const [selectedUserIds, setSelectedUserIds] = useState([]);
    const [jsonlInput, setJsonlInput] = useState('');

    const [sources, setSources] = useState([]);
    const [syncingSourceId, setSyncingSourceId] = useState(null);
    const [newSource, setNewSource] = useState(INITIAL_SOURCE_FORM);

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

    const selectedProject = useMemo(
        () => projects.find((p) => Number(p.id) === Number(projectId)) || projects[0] || null,
        [projects, projectId]
    );

    const targetProject = useMemo(
        () => projects.find((p) => Number(p.id) === Number(popupProjectId)) || selectedProject || null,
        [projects, popupProjectId, selectedProject]
    );

    const targetProjectId = targetProject?.id ?? projectId;
    const targetProjectName = targetProject?.name || 'Project';

    const annotatorOptions = useMemo(
        () =>
            (workspacesData.users || []).map((u) => ({
                value: String(u.id),
                label: `${u.full_name || u.username} (@${u.username})`,
                sublabel: `User ID #${u.id}`,
            })),
        [workspacesData.users]
    );

    const loadAssignmentsFor = useCallback(async (pid) => {
        if (!pid) {
            setAssignedWorkers([]);
            return;
        }
        try {
            const res = await apiRequest(`/projects/${Number(pid)}/assignments`);
            setAssignedWorkers(res.assignments || []);
        } catch {
            setAssignedWorkers([]);
        }
    }, []);

    const loadSourcesFor = useCallback(async (pid) => {
        if (!pid) {
            setSources([]);
            return;
        }
        try {
            const res = await apiRequest(`/projects/${Number(pid)}/sources`);
            setSources(res.sources || []);
        } catch {
            setSources([]);
        }
    }, []);

    useEffect(() => {
        if (targetProjectId) {
            loadAssignmentsFor(targetProjectId);
            loadSourcesFor(targetProjectId);
        }
    }, [targetProjectId, projects, loadAssignmentsFor, loadSourcesFor]);

    const closeProjectModal = useCallback(() => {
        if (savingProject) return;
        setProjectModalOpen(false);
        setEditingProjectId(null);
    }, [savingProject]);

    const closeActivePopup = useCallback(() => {
        setActivePopup(null);
    }, []);

    useEffect(() => {
        if (!projectModalOpen && !activePopup) return;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                if (projectModalOpen) closeProjectModal();
                if (activePopup) closeActivePopup();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [projectModalOpen, activePopup, closeProjectModal, closeActivePopup]);

    const openCreateProjectModal = () => {
        if (!canManageProjects) {
            notify('error', 'Manage Projects permission is required.');
            return;
        }
        setEditingProjectId(null);
        setProjectForm(INITIAL_PROJECT_FORM);
        setProjectModalOpen(true);
    };

    const openEditProjectModal = (e, proj) => {
        e.stopPropagation();
        if (!canManageProjects) {
            notify('error', 'Manage Projects permission is required.');
            return;
        }
        setEditingProjectId(proj.id);
        setProjectForm({
            name: proj.name || '',
            client_name: proj.client_name || '',
            task_type: proj.task_type || 'classification',
            labels_csv: Array.isArray(proj.labels) ? proj.labels.join(', ') : '',
            guidelines_md: proj.guidelines_md || '',
            rate_per_task_inr: proj.rate_per_task_inr ?? 4.5,
            min_golden_accuracy_pct: proj.min_golden_accuracy_pct ?? 85,
            overlap_count: proj.overlap_count ?? 2,
        });
        setProjectModalOpen(true);
    };

    const openProjectPopup = (e, proj, mode) => {
        e.stopPropagation();
        setProjectId(proj.id);
        setPopupProjectId(proj.id);
        setActivePopup(mode);
        if (mode === 'assign') loadAssignmentsFor(proj.id);
        if (mode === 'sources') loadSourcesFor(proj.id);
    };

    const handleTaskTypeChange = (nextType) => {
        setProjectForm((prev) => {
            const wasAsrDefaults =
                prev.labels_csv === ASR_DEFAULT_LABELS ||
                prev.labels_csv === 'Positive, Neutral, Negative';
            return {
                ...prev,
                task_type: nextType,
                labels_csv:
                    nextType === 'audio_asr'
                        ? wasAsrDefaults
                            ? ASR_DEFAULT_LABELS
                            : prev.labels_csv
                        : prev.labels_csv === ASR_DEFAULT_LABELS
                            ? 'Positive, Neutral, Negative'
                            : prev.labels_csv,
                guidelines_md:
                    nextType === 'audio_asr' && !prev.guidelines_md.trim()
                        ? ASR_DEFAULT_GUIDELINES
                        : prev.guidelines_md,
            };
        });
    };

    const handleSaveProject = async (e) => {
        e.preventDefault();
        if (!canManageProjects) {
            notify('error', 'Manage Projects permission is required.');
            return;
        }
        setSavingProject(true);
        try {
            const labels = projectForm.labels_csv
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);

            const body = {
                name: projectForm.name.trim(),
                client_name: projectForm.client_name.trim(),
                task_type: projectForm.task_type,
                labels,
                guidelines_md: projectForm.guidelines_md.trim(),
                rate_per_task_inr: Number(projectForm.rate_per_task_inr),
                min_golden_accuracy_pct: Number(projectForm.min_golden_accuracy_pct),
                overlap_count: Number(projectForm.overlap_count),
            };

            if (editingProjectId) {
                const res = await apiRequest(`/projects/${Number(editingProjectId)}`, {
                    method: 'PUT',
                    body,
                });
                notify('success', `Updated project "${res.project.name}".`);
            } else {
                const res = await apiRequest('/projects', {
                    method: 'POST',
                    body,
                });
                notify('success', `Created project "${res.project.name}".`);
                setProjectId(res.project.id);
            }

            setSavingProject(false);
            setProjectModalOpen(false);
            setEditingProjectId(null);
            await Promise.all([onRefreshProjects(), onRefreshOverview()]);
        } catch (err) {
            setSavingProject(false);
            notify('error', err.message);
        }
    };

    const requestDeleteProject = (e, proj) => {
        e.stopPropagation();
        if (!canManageProjects) {
            notify('error', 'Manage Projects permission is required.');
            return;
        }
        setConfirmState({
            open: true,
            title: `Delete "${proj.name}"?`,
            message: `This will delete "${proj.name}" along with its tasks, annotations, assignments, and data sources.`,
            confirmLabel: 'Delete Project',
            loading: false,
            onConfirm: async () => {
                setConfirmState((prev) => ({ ...prev, loading: true }));
                try {
                    await apiRequest(`/projects/${Number(proj.id)}`, { method: 'DELETE' });
                    notify('success', `Deleted project "${proj.name}".`);
                    if (Number(projectId) === Number(proj.id)) {
                        const remaining = projects.filter((p) => Number(p.id) !== Number(proj.id));
                        setProjectId(remaining[0]?.id || '');
                    }
                    if (Number(popupProjectId) === Number(proj.id)) {
                        setActivePopup(null);
                    }
                    await Promise.all([onRefreshProjects(), onRefreshOverview()]);
                    closeConfirm();
                } catch (err) {
                    notify('error', err.message);
                    closeConfirm();
                }
            },
        });
    };

    const handleAssignAnnotators = async (e) => {
        e.preventDefault();
        if (!canManageProjects) {
            notify('error', 'Manage Projects permission is required.');
            return;
        }
        if (!selectedUserIds.length) {
            notify('error', 'Select at least one annotator to assign.');
            return;
        }
        try {
            const res = await apiRequest(`/projects/${Number(targetProjectId)}/assignments`, {
                method: 'POST',
                body: {
                    user_ids: selectedUserIds.map((id) => Number(id)),
                },
            });
            setAssignedWorkers(res.assignments || []);
            setSelectedUserIds([]);
            notify('success', `Assigned ${res.added} annotator(s) to ${targetProjectName}.`);
            await onRefreshProjects();
        } catch (err) {
            notify('error', err.message);
        }
    };

    const handleUnassignWorker = async (worker) => {
        if (!canManageProjects) {
            notify('error', 'Manage Projects permission is required.');
            return;
        }
        try {
            const res = await apiRequest(
                `/projects/${Number(targetProjectId)}/assignments/${Number(worker.id)}`,
                { method: 'DELETE' }
            );
            setAssignedWorkers(res.assignments || []);
            notify('success', `Removed @${worker.username} from ${targetProjectName}.`);
            await onRefreshProjects();
        } catch (err) {
            notify('error', err.message);
        }
    };

    const handleJsonlFileUpload = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => setJsonlInput(String(reader.result || ''));
        reader.readAsText(file);
    };

    const handleImportTasks = async (e) => {
        e.preventDefault();
        if (!canManageProjects) {
            notify('error', 'Manage Projects permission is required.');
            return;
        }
        if (!jsonlInput.trim()) {
            notify('error', 'Paste JSONL rows or upload a .jsonl/.txt file first.');
            return;
        }
        try {
            const lines = jsonlInput
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean);

            const tasks = lines.map((line, idx) => {
                if (line.startsWith('{')) {
                    return JSON.parse(line);
                }
                return { external_ref: `row_${idx + 1}`, text: line };
            });

            const res = await apiRequest(`/projects/${Number(targetProjectId)}/tasks/import`, {
                method: 'POST',
                body: { tasks },
            });
            setJsonlInput('');
            notify('success', `Imported ${res.imported_count} tasks into ${targetProjectName}.`);
            await Promise.all([onRefreshProjects(), onRefreshOverview()]);
        } catch (err) {
            notify('error', `Import failed: ${err.message}`);
        }
    };

    const handleCreateSource = async (e) => {
        e.preventDefault();
        if (!canManageProjects) {
            notify('error', 'Manage Projects permission is required.');
            return;
        }
        try {
            const res = await apiRequest(`/projects/${Number(targetProjectId)}/sources`, {
                method: 'POST',
                body: {
                    name: newSource.name.trim(),
                    provider: newSource.provider,
                    file_format: newSource.file_format,
                    source_uri: newSource.source_uri.trim(),
                    auto_sync_enabled: Boolean(newSource.auto_sync_enabled),
                    poll_interval_minutes: Number(newSource.poll_interval_minutes || 15),
                },
            });
            setNewSource((prev) => ({ ...prev, name: '', source_uri: '' }));
            notify(
                'success',
                `Connected source "${res.source.name}" to ${targetProjectName}.`
            );
            await loadSourcesFor(targetProjectId);
        } catch (err) {
            notify('error', err.message);
        }
    };

    const handleSyncSource = async (sourceId) => {
        if (!canManageProjects) {
            notify('error', 'Manage Projects permission is required.');
            return;
        }
        setSyncingSourceId(sourceId);
        try {
            const res = await apiRequest(`/sources/${Number(sourceId)}/sync`, {
                method: 'POST',
            });
            notify(
                'success',
                `${res.message}${res.skipped_duplicates ? ` (${res.skipped_duplicates} dupes skipped)` : ''}.`
            );
            await Promise.all([
                loadSourcesFor(targetProjectId),
                onRefreshProjects(),
                onRefreshOverview(),
            ]);
        } catch (err) {
            notify('error', `Sync failed: ${err.message}`);
            await loadSourcesFor(targetProjectId);
        } finally {
            setSyncingSourceId(null);
        }
    };

    const requestDeleteSource = (src) => {
        if (!canManageProjects) {
            notify('error', 'Manage Projects permission is required.');
            return;
        }
        setConfirmState({
            open: true,
            title: `Delete Source "${src.name}"?`,
            message: 'This removes the linked data source. Tasks already imported into the queue will remain.',
            confirmLabel: 'Delete Source',
            loading: false,
            onConfirm: async () => {
                setConfirmState((prev) => ({ ...prev, loading: true }));
                try {
                    await apiRequest(`/sources/${Number(src.id)}`, { method: 'DELETE' });
                    notify('success', `Deleted source "${src.name}".`);
                    await loadSourcesFor(targetProjectId);
                    closeConfirm();
                } catch (err) {
                    notify('error', err.message);
                    closeConfirm();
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

            {/* Create / Edit Project Modal Popup */}
            {projectModalOpen && (
                <div
                    className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
                    onClick={closeProjectModal}
                >
                    <form
                        onSubmit={handleSaveProject}
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-lg bg-[#161821] border border-white/[0.1] rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 text-white"
                    >
                        <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-2xl bg-blue-500/15 border border-blue-500/25 text-blue-300 flex items-center justify-center shrink-0">
                                    <FolderKanban className="w-4 h-4" />
                                </div>
                                <div>
                                    <h3 className="text-base font-semibold text-white">
                                        {editingProjectId ? `Edit ${projectForm.name || 'Project'}` : 'Create New Project'}
                                    </h3>
                                    <p className="text-[11px] text-[#8e92a4]">
                                        Configure task schema, labels, guidelines, and annotator payout rate
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                disabled={savingProject}
                                onClick={closeProjectModal}
                                className="p-1.5 rounded-xl text-[#8e92a4] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="space-y-3">
                            <div>
                                <label className="text-[11px] text-[#8e92a4]">Project Name</label>
                                <input
                                    required
                                    placeholder="e.g. Assamese ASR Batch 1"
                                    value={projectForm.name}
                                    onChange={(e) => setProjectForm({ ...projectForm, name: e.target.value })}
                                    className="w-full mt-1 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div>
                                    <label className="text-[11px] text-[#8e92a4]">Client Name</label>
                                    <input
                                        required
                                        placeholder="e.g. Northeast AI Labs"
                                        value={projectForm.client_name}
                                        onChange={(e) =>
                                            setProjectForm({ ...projectForm, client_name: e.target.value })
                                        }
                                        className="w-full mt-1 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                                    />
                                </div>
                                <div>
                                    <label className="text-[11px] text-[#8e92a4]">Task Type</label>
                                    <select
                                        value={projectForm.task_type}
                                        onChange={(e) => handleTaskTypeChange(e.target.value)}
                                        className="w-full mt-1 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                                    >
                                        <option value="classification">Classification</option>
                                        <option value="audio_asr">Audio ASR (Transcription &amp; QA)</option>
                                        <option value="rlhf_pair">RLHF Pair (A vs B)</option>
                                    </select>
                                </div>
                            </div>

                            <div>
                                <label className="text-[11px] text-[#8e92a4]">Allowed Labels (comma-separated)</label>
                                <input
                                    required
                                    placeholder="Positive, Neutral, Negative"
                                    value={projectForm.labels_csv}
                                    onChange={(e) =>
                                        setProjectForm({ ...projectForm, labels_csv: e.target.value })
                                    }
                                    className="w-full mt-1 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white"
                                />
                            </div>

                            <div>
                                <label className="text-[11px] text-[#8e92a4]">
                                    Annotator Guidelines (shown in Studio)
                                </label>
                                <textarea
                                    rows={3}
                                    placeholder="Instructions for annotators..."
                                    value={projectForm.guidelines_md}
                                    onChange={(e) =>
                                        setProjectForm({ ...projectForm, guidelines_md: e.target.value })
                                    }
                                    className="w-full mt-1 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white"
                                />
                            </div>

                            <div className="grid grid-cols-3 gap-2.5">
                                <div>
                                    <label className="text-[11px] text-[#8e92a4]">Rate ₹/task</label>
                                    <input
                                        type="number"
                                        step="0.1"
                                        min="0.1"
                                        required
                                        value={projectForm.rate_per_task_inr}
                                        onChange={(e) =>
                                            setProjectForm({
                                                ...projectForm,
                                                rate_per_task_inr: e.target.value,
                                            })
                                        }
                                        className="w-full mt-1 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white"
                                    />
                                </div>
                                <div>
                                    <label className="text-[11px] text-[#8e92a4]">Min Golden %</label>
                                    <input
                                        type="number"
                                        step="1"
                                        min="0"
                                        max="100"
                                        required
                                        value={projectForm.min_golden_accuracy_pct}
                                        onChange={(e) =>
                                            setProjectForm({
                                                ...projectForm,
                                                min_golden_accuracy_pct: e.target.value,
                                            })
                                        }
                                        className="w-full mt-1 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white"
                                    />
                                </div>
                                <div>
                                    <label className="text-[11px] text-[#8e92a4]">Overlap</label>
                                    <input
                                        type="number"
                                        min="1"
                                        max="10"
                                        required
                                        value={projectForm.overlap_count}
                                        onChange={(e) =>
                                            setProjectForm({
                                                ...projectForm,
                                                overlap_count: e.target.value,
                                            })
                                        }
                                        className="w-full mt-1 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white"
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-2.5 pt-2">
                            <button
                                type="button"
                                disabled={savingProject}
                                onClick={closeProjectModal}
                                className="px-4 py-2 rounded-xl bg-[#252836] hover:bg-[#313547] disabled:opacity-50 text-xs font-medium text-[#c5c9d6] cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={savingProject}
                                className="px-4 py-2 rounded-xl bg-[#2563eb] hover:bg-blue-500 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                            >
                                {savingProject
                                    ? 'Saving...'
                                    : editingProjectId
                                        ? 'Save Changes'
                                        : 'Create Project'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Assign Annotators Popup */}
            {activePopup === 'assign' && targetProject && (
                <div
                    className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
                    onClick={closeActivePopup}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-lg bg-[#161821] border border-white/[0.1] rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 text-white"
                    >
                        <div className="flex items-center justify-between gap-3">
                            <div>
                                <h3 className="text-base font-semibold text-white">
                                    Assign Annotators · {targetProjectName}
                                </h3>
                                <p className="text-[11px] text-[#8e92a4]">
                                    Allowed Labels: {(targetProject.labels || []).join(', ') || 'None'}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={closeActivePopup}
                                className="p-1.5 rounded-xl text-[#8e92a4] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                            {assignedWorkers.map((w) => (
                                <span
                                    key={w.id}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] bg-blue-500/15 text-blue-200 border border-blue-500/25"
                                >
                                    <span>
                                        {w.full_name} (@{w.username})
                                    </span>
                                    {canManageProjects && (
                                        <button
                                            type="button"
                                            title="Remove from project"
                                            onClick={() => handleUnassignWorker(w)}
                                            className="text-blue-200/70 hover:text-rose-300 cursor-pointer"
                                        >
                                            <X className="w-3 h-3" />
                                        </button>
                                    )}
                                </span>
                            ))}
                            {assignedWorkers.length === 0 && (
                                <span className="text-xs text-[#8e92a4]">
                                    No annotators assigned yet — workers will not see this project in Studio until assigned.
                                </span>
                            )}
                        </div>

                        <form onSubmit={handleAssignAnnotators} className="space-y-3">
                            <MultiSelectDropdown
                                label="Select Annotators"
                                placeholder="Choose annotators..."
                                options={annotatorOptions}
                                selected={selectedUserIds}
                                onChange={setSelectedUserIds}
                            />
                            <div className="flex items-center justify-end gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={closeActivePopup}
                                    className="px-4 py-2 rounded-xl bg-[#252836] hover:bg-[#313547] text-xs font-medium text-[#c5c9d6] cursor-pointer"
                                >
                                    Close
                                </button>
                                <button
                                    type="submit"
                                    className="bg-[#2563eb] hover:bg-blue-500 text-white font-semibold px-4 py-2 rounded-xl text-xs cursor-pointer transition"
                                >
                                    Assign Selected ({selectedUserIds.length})
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Data Import Popup */}
            {activePopup === 'import' && targetProject && (
                <div
                    className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
                    onClick={closeActivePopup}
                >
                    <form
                        onSubmit={handleImportTasks}
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-xl bg-[#161821] border border-white/[0.1] rounded-3xl p-5 sm:p-6 shadow-2xl space-y-3.5 text-white"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <h3 className="text-base font-semibold text-white">
                                Import Dataset Tasks · {targetProjectName}
                            </h3>
                            <div className="flex items-center gap-3">
                                <label className="inline-flex items-center gap-1.5 text-xs text-blue-300 hover:text-blue-200 cursor-pointer">
                                    <Upload className="w-3.5 h-3.5" />
                                    <span>Load .jsonl / .txt file</span>
                                    <input
                                        type="file"
                                        accept=".jsonl,.json,.txt"
                                        onChange={handleJsonlFileUpload}
                                        className="hidden"
                                    />
                                </label>
                                <button
                                    type="button"
                                    onClick={closeActivePopup}
                                    className="p-1.5 rounded-xl text-[#8e92a4] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                        </div>

                        <p className="text-[11px] text-[#8e92a4]">
                            Paste 1 JSON object per line (text, RLHF pair, or ASR{' '}
                            <code className="text-white">&quot;audio_url&quot;</code> +{' '}
                            <code className="text-white">&quot;pre_transcript&quot;</code>). Include{' '}
                            <code className="text-white">&quot;is_golden&quot;: true</code> and{' '}
                            <code className="text-white">&quot;expected_label&quot;</code> for hidden QA checks.
                        </p>

                        <textarea
                            rows={7}
                            placeholder={
                                '{"external_ref":"asr_001","audio_url":"s3://client-bucket/asr/clip_001.wav","pre_transcript":"মই আজি গুৱাহাটীলৈ যাম","is_golden":false}\n' +
                                '{"external_ref":"gold_1","text":"আপোনাৰ সেৱা বহুত ভাল লাগিল","is_golden":true,"expected_label":"Valid"}'
                            }
                            value={jsonlInput}
                            onChange={(e) => setJsonlInput(e.target.value)}
                            className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl p-3.5 text-xs font-mono text-white"
                        />

                        <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={closeActivePopup}
                                className="px-4 py-2 rounded-xl bg-[#252836] hover:bg-[#313547] text-xs font-medium text-[#c5c9d6] cursor-pointer"
                            >
                                Close
                            </button>
                            <button
                                type="submit"
                                className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-5 py-2 rounded-xl text-xs cursor-pointer transition"
                            >
                                Import into Queue
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* Client Data Sources Popup */}
            {activePopup === 'sources' && targetProject && (
                <div
                    className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
                    onClick={closeActivePopup}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto bg-[#161821] border border-white/[0.1] rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 text-white"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <h3 className="text-base font-semibold text-white">
                                Client Data Sources · {targetProjectName}
                            </h3>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => loadSourcesFor(targetProjectId)}
                                    className="inline-flex items-center gap-1.5 text-xs text-[#8e92a4] hover:text-white cursor-pointer"
                                >
                                    <RefreshCw className="w-3.5 h-3.5" />
                                    <span>Reload list</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={closeActivePopup}
                                    className="p-1.5 rounded-xl text-[#8e92a4] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                        </div>

                        <form
                            onSubmit={handleCreateSource}
                            className="space-y-2.5 bg-[#0e1016] border border-white/[0.06] rounded-2xl p-3.5"
                        >
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                                <input
                                    required
                                    placeholder="Source name"
                                    value={newSource.name}
                                    onChange={(e) => setNewSource({ ...newSource, name: e.target.value })}
                                    className="bg-[#161821] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white"
                                />
                                <select
                                    value={newSource.provider}
                                    onChange={(e) => setNewSource({ ...newSource, provider: e.target.value })}
                                    className="bg-[#161821] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white"
                                >
                                    <option value="s3">S3 Bucket</option>
                                    <option value="google_drive">Google Drive</option>
                                    <option value="url">Direct URL</option>
                                    <option value="local_folder">Local Folder</option>
                                </select>
                                <select
                                    value={newSource.file_format}
                                    onChange={(e) => setNewSource({ ...newSource, file_format: e.target.value })}
                                    className="bg-[#161821] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white"
                                >
                                    <option value="auto">Auto-detect</option>
                                    <option value="jsonl">JSONL</option>
                                    <option value="csv">CSV</option>
                                    <option value="json">JSON</option>
                                    <option value="txt">Text Lines</option>
                                    <option value="audio_files">Audio Clips</option>
                                </select>
                                <input
                                    type="number"
                                    min="1"
                                    max="1440"
                                    title="Poll interval in minutes"
                                    value={newSource.poll_interval_minutes}
                                    onChange={(e) =>
                                        setNewSource({ ...newSource, poll_interval_minutes: e.target.value })
                                    }
                                    className="bg-[#161821] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white"
                                />
                            </div>

                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                <input
                                    required
                                    placeholder="Source URI, link, or folder path..."
                                    value={newSource.source_uri}
                                    onChange={(e) => setNewSource({ ...newSource, source_uri: e.target.value })}
                                    className="flex-1 bg-[#161821] border border-white/[0.08] rounded-xl px-3 py-2 text-xs font-mono text-white"
                                />
                                <label className="inline-flex items-center gap-1.5 text-xs text-[#c5c9d6] px-2 cursor-pointer shrink-0">
                                    <input
                                        type="checkbox"
                                        checked={newSource.auto_sync_enabled}
                                        onChange={(e) =>
                                            setNewSource({ ...newSource, auto_sync_enabled: e.target.checked })
                                        }
                                    />
                                    <span>Auto-sync</span>
                                </label>
                                <button
                                    type="submit"
                                    className="bg-[#2563eb] hover:bg-blue-500 text-white font-semibold px-4 py-2 rounded-xl text-xs cursor-pointer transition shrink-0"
                                >
                                    Add Source
                                </button>
                            </div>
                        </form>

                        <div className="space-y-2">
                            {sources.map((src) => {
                                const isSyncing = syncingSourceId === src.id;
                                return (
                                    <div
                                        key={src.id}
                                        className="bg-[#1e212e] rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                                    >
                                        <div className="min-w-0 space-y-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="font-semibold text-white">{src.name}</span>
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono uppercase bg-blue-500/15 text-blue-300">
                                                    {src.provider}
                                                </span>
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-purple-500/15 text-purple-200">
                                                    {src.file_format || 'auto'}
                                                </span>
                                                <span className="text-[10px] text-[#8e92a4]">
                                                    {src.auto_sync_enabled ? `Every ${src.poll_interval_minutes}m` : 'Manual only'}
                                                </span>
                                            </div>
                                            <div className="text-[11px] font-mono text-[#8e92a4] truncate">
                                                {src.source_uri}
                                            </div>
                                            <div className="text-[11px] text-[#c5c9d6]">
                                                {src.last_sync_message || 'Not synced yet'} · {src.total_rows_imported ?? 0} rows imported
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-2 shrink-0">
                                            <button
                                                type="button"
                                                disabled={isSyncing}
                                                onClick={() => handleSyncSource(src.id)}
                                                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer transition"
                                            >
                                                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                                                <span>{isSyncing ? 'Checking...' : 'Refresh'}</span>
                                            </button>

                                            {canManageProjects && (
                                                <button
                                                    type="button"
                                                    title="Delete source"
                                                    onClick={() => requestDeleteSource(src)}
                                                    className="p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/20 cursor-pointer transition"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}

                            {sources.length === 0 && (
                                <div className="text-xs text-[#8e92a4] py-3 text-center">
                                    No external data sources linked to {targetProjectName} yet.
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Main Projects Directory */}
            <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-base font-medium text-white">
                            Projects ({projects.length})
                        </h2>
                        <p className="text-[11px] text-[#8e92a4]">
                            Active selection: <strong className="text-white">{selectedProject?.name || 'None'}</strong>
                        </p>
                    </div>

                    {canManageProjects && (
                        <button
                            type="button"
                            onClick={openCreateProjectModal}
                            className="inline-flex items-center gap-1.5 bg-[#2563eb] hover:bg-blue-500 text-white font-semibold px-4 py-2 rounded-xl text-xs cursor-pointer transition shrink-0"
                        >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Create New Project</span>
                        </button>
                    )}
                </div>

                <div className="space-y-2.5">
                    {projects.map((p) => {
                        const isSelected = Number(selectedProject?.id) === Number(p.id);
                        return (
                            <div
                                key={p.id}
                                onClick={() => setProjectId(p.id)}
                                className={`rounded-2xl p-4 text-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 cursor-pointer border transition ${isSelected
                                    ? 'bg-[#22273a] border-blue-500/50 text-white'
                                    : 'bg-[#1e212e] hover:bg-[#232736] border-transparent text-[#c5c9d6]'
                                    }`}
                            >
                                <div className="min-w-0 space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-sm font-semibold text-white truncate">
                                            {p.name}
                                        </span>
                                        {isSelected && (
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                                                Selected
                                            </span>
                                        )}
                                        <span className="text-emerald-400 font-semibold font-mono">
                                            ₹{p.rate_per_task_inr}/task
                                        </span>
                                    </div>
                                    <div className="text-[11px] text-[#8e92a4]">
                                        Client: <span className="text-[#c5c9d6]">{p.client_name || '—'}</span> ·{' '}
                                        <span className="font-mono">{p.task_type || 'classification'}</span> ·{' '}
                                        {p.open_tasks ?? 0}/{p.total_tasks ?? 0} open ·{' '}
                                        {p.assigned_workers ?? 0} annotators
                                    </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                    <button
                                        type="button"
                                        onClick={(e) => openProjectPopup(e, p, 'assign')}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#252836] hover:bg-[#313547] text-[11px] font-medium text-blue-200 cursor-pointer transition"
                                    >
                                        <Users className="w-3.5 h-3.5" />
                                        <span>Assign Annotators</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={(e) => openProjectPopup(e, p, 'import')}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#252836] hover:bg-[#313547] text-[11px] font-medium text-emerald-300 cursor-pointer transition"
                                    >
                                        <Upload className="w-3.5 h-3.5" />
                                        <span>Import Data</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={(e) => openProjectPopup(e, p, 'sources')}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#252836] hover:bg-[#313547] text-[11px] font-medium text-purple-200 cursor-pointer transition"
                                    >
                                        <Database className="w-3.5 h-3.5" />
                                        <span>Data Sources</span>
                                    </button>
                                    {canManageProjects && (
                                        <>
                                            <button
                                                type="button"
                                                onClick={(e) => openEditProjectModal(e, p)}
                                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#252836] hover:bg-[#313547] text-[11px] font-medium text-white cursor-pointer transition"
                                            >
                                                <Pencil className="w-3 h-3 text-blue-300" />
                                                <span>Edit</span>
                                            </button>
                                            <button
                                                type="button"
                                                title="Delete project"
                                                onClick={(e) => requestDeleteProject(e, p)}
                                                className="p-1.5 rounded-xl text-[#8e92a4] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer transition"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        </>
                                    )}
                                </div>
                            </div>
                        );
                    })}

                    {projects.length === 0 && (
                        <div className="rounded-2xl bg-[#1e212e] p-6 text-center space-y-2.5">
                            <p className="text-xs text-[#8e92a4]">No annotation projects created yet.</p>
                            {canManageProjects && (
                                <button
                                    type="button"
                                    onClick={openCreateProjectModal}
                                    className="inline-flex items-center gap-1.5 bg-[#2563eb] hover:bg-blue-500 text-white font-semibold px-3.5 py-2 rounded-xl text-xs cursor-pointer"
                                >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Create First Project</span>
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </>
    );
}