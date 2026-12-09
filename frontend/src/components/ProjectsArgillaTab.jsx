import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RotateCcw, Upload } from 'lucide-react';
import { apiRequest } from '../api/client';
import MultiSelectDropdown from './MultiSelectDropdown';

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

export default function ProjectsArgillaTab({
    canManageProjects = true,
    projectId,
    setProjectId,
    projects,
    workspacesData,
    newProjectTrigger = 0,
    onRefreshProjects,
    onRefreshOverview,
    notify,
}) {
    const [newProject, setNewProject] = useState(INITIAL_PROJECT_FORM);
    const [assignedWorkers, setAssignedWorkers] = useState([]);
    const [selectedUserIds, setSelectedUserIds] = useState([]);
    const [jsonlInput, setJsonlInput] = useState('');

    const resetProjectForm = useCallback(() => {
        setNewProject(INITIAL_PROJECT_FORM);
        setSelectedUserIds([]);
        setJsonlInput('');
    }, []);

    useEffect(() => {
        if (newProjectTrigger > 0) {
            resetProjectForm();
        }
    }, [newProjectTrigger, resetProjectForm]);

    const activeProject = useMemo(
        () => projects.find((p) => Number(p.id) === Number(projectId)) || null,
        [projects, projectId]
    );

    const annotatorOptions = useMemo(
        () =>
            (workspacesData.users || []).map((u) => ({
                value: String(u.id),
                label: `${u.full_name || u.username} (@${u.username})`,
                sublabel: `User ID #${u.id}`,
            })),
        [workspacesData.users]
    );

    useEffect(() => {
        if (!projectId) return;
        apiRequest(`/projects/${Number(projectId)}/assignments`)
            .then((res) => setAssignedWorkers(res.assignments || []))
            .catch(() => setAssignedWorkers([]));
    }, [projectId, projects]);

    const handleCreateProject = async (e) => {
        e.preventDefault();
        if (!canManageProjects) {
            notify('error', 'Manage Projects permission is required.');
            return;
        }
        try {
            const labels = newProject.labels_csv
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);

            const res = await apiRequest('/projects', {
                method: 'POST',
                body: {
                    name: newProject.name.trim(),
                    client_name: newProject.client_name.trim(),
                    task_type: newProject.task_type,
                    labels,
                    guidelines_md: newProject.guidelines_md.trim(),
                    rate_per_task_inr: Number(newProject.rate_per_task_inr),
                    min_golden_accuracy_pct: Number(newProject.min_golden_accuracy_pct),
                    overlap_count: Number(newProject.overlap_count),
                },
            });

            const created = res.project;
            notify('success', `Created project #${created.id} (${created.name}).`);
            setProjectId(created.id);
            resetProjectForm();
            await onRefreshProjects();
        } catch (err) {
            notify('error', err.message);
        }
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
            const res = await apiRequest(`/projects/${Number(projectId)}/assignments`, {
                method: 'POST',
                body: {
                    user_ids: selectedUserIds.map((id) => Number(id)),
                },
            });
            setAssignedWorkers(res.assignments || []);
            setSelectedUserIds([]);
            notify('success', `Assigned ${res.added} annotator(s) to Project #${projectId}.`);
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

            const res = await apiRequest(`/projects/${Number(projectId)}/tasks/import`, {
                method: 'POST',
                body: { tasks },
            });
            setJsonlInput('');
            notify('success', `Imported ${res.imported_count} tasks into Project #${projectId}.`);
            await Promise.all([onRefreshProjects(), onRefreshOverview()]);
        } catch (err) {
            notify('error', `Import failed: ${err.message}`);
        }
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
            {/* Left: Create & Select Project */}
            <form
                onSubmit={handleCreateProject}
                className="lg:col-span-5 bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-3"
            >
                <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-medium text-white">Create Annotation Project</h2>
                    <button
                        type="button"
                        onClick={resetProjectForm}
                        className="inline-flex items-center gap-1 text-[11px] text-[#8e92a4] hover:text-white cursor-pointer"
                    >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset</span>
                    </button>
                </div>

                <input
                    required
                    placeholder="Project name (e.g. Assamese Intent Batch 1)"
                    value={newProject.name}
                    onChange={(e) => setNewProject({ ...newProject, name: e.target.value })}
                    className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                        required
                        placeholder="Client name"
                        value={newProject.client_name}
                        onChange={(e) => setNewProject({ ...newProject, client_name: e.target.value })}
                        className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                    />
                    <select
                        value={newProject.task_type}
                        onChange={(e) => setNewProject({ ...newProject, task_type: e.target.value })}
                        className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                    >
                        <option value="classification">Classification</option>
                        <option value="rlhf_pair">RLHF Pair (A vs B)</option>
                    </select>
                </div>

                <div>
                    <label className="text-[11px] text-[#8e92a4]">Allowed Labels (comma-separated)</label>
                    <input
                        required
                        placeholder="Positive, Neutral, Negative"
                        value={newProject.labels_csv}
                        onChange={(e) => setNewProject({ ...newProject, labels_csv: e.target.value })}
                        className="w-full mt-1 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white"
                    />
                </div>

                <div>
                    <label className="text-[11px] text-[#8e92a4]">Annotator Guidelines (shown in Studio)</label>
                    <textarea
                        rows={2}
                        placeholder="Instructions for annotators..."
                        value={newProject.guidelines_md}
                        onChange={(e) => setNewProject({ ...newProject, guidelines_md: e.target.value })}
                        className="w-full mt-1 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs text-white"
                    />
                </div>

                <div className="grid grid-cols-3 gap-2">
                    <div>
                        <label className="text-[11px] text-[#8e92a4]">Rate ₹/task</label>
                        <input
                            type="number"
                            step="0.1"
                            value={newProject.rate_per_task_inr}
                            onChange={(e) =>
                                setNewProject({ ...newProject, rate_per_task_inr: e.target.value })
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
                            value={newProject.min_golden_accuracy_pct}
                            onChange={(e) =>
                                setNewProject({ ...newProject, min_golden_accuracy_pct: e.target.value })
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
                            value={newProject.overlap_count}
                            onChange={(e) =>
                                setNewProject({ ...newProject, overlap_count: e.target.value })
                            }
                            className="w-full mt-1 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3 py-2 text-xs text-white"
                        />
                    </div>
                </div>
                <button
                    type="submit"
                    className="w-full bg-[#2563eb] hover:bg-blue-500 text-white font-semibold py-2.5 rounded-xl text-xs cursor-pointer transition"
                >
                    Save Project
                </button>

                <div className="pt-3 border-t border-white/[0.06] space-y-2">
                    <div className="flex items-center justify-between text-xs text-[#8e92a4]">
                        <span>Projects ({projects.length}) — click to select</span>
                        <button
                            type="button"
                            onClick={resetProjectForm}
                            className="inline-flex items-center gap-1 text-[11px] text-blue-300 hover:text-blue-200 cursor-pointer"
                        >
                            <Plus className="w-3 h-3" />
                            <span>New</span>
                        </button>
                    </div>
                    {projects.map((p) => (
                        <div
                            key={p.id}
                            onClick={() => setProjectId(p.id)}
                            className={`rounded-2xl px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 cursor-pointer border ${Number(projectId) === Number(p.id)
                                ? 'bg-[#22273a] border-blue-500/50 text-white'
                                : 'bg-[#1e212e] border-transparent text-[#c5c9d6]'
                                }`}
                        >
                            <div className="min-w-0">
                                <div className="font-semibold truncate">
                                    #{p.id} {p.name}
                                </div>
                                <div className="text-[10px] text-[#8e92a4]">
                                    {p.open_tasks ?? 0}/{p.total_tasks ?? 0} open · {p.assigned_workers ?? 0} annotators
                                </div>
                            </div>
                            <span className="text-emerald-400 font-semibold shrink-0">
                                ₹{p.rate_per_task_inr}
                            </span>
                        </div>
                    ))}
                </div>
            </form>

            {/* Right: Assign Annotators & Import Dataset */}
            <div className="lg:col-span-7 space-y-4 sm:space-y-5">
                <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-medium text-white">
                            Assign Annotators to Project #{projectId}
                            {activeProject ? ` · ${activeProject.name}` : ''}
                        </h2>
                        {activeProject && (
                            <span className="text-[11px] text-[#8e92a4]">
                                Labels: {(activeProject.labels || []).join(', ') || 'None'}
                            </span>
                        )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                        {assignedWorkers.map((w) => (
                            <span
                                key={w.id}
                                className="px-2.5 py-1 rounded-full text-[11px] bg-blue-500/15 text-blue-200 border border-blue-500/25"
                            >
                                {w.full_name} (@{w.username})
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
                        <button
                            type="submit"
                            className="w-full sm:w-auto bg-[#2563eb] hover:bg-blue-500 text-white font-semibold px-5 py-2.5 rounded-xl text-xs cursor-pointer transition"
                        >
                            Assign Selected ({selectedUserIds.length})
                        </button>
                    </form>
                </div>

                <form
                    onSubmit={handleImportTasks}
                    className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-3"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-medium text-white">
                            Import Dataset Tasks (Project #{projectId})
                        </h2>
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
                    </div>

                    <p className="text-[11px] text-[#8e92a4]">
                        Paste 1 JSON object per line (or plain text lines). Include{' '}
                        <code className="text-white">&quot;is_golden&quot;: true</code> and{' '}
                        <code className="text-white">&quot;expected_label&quot;</code> for hidden QA checks.
                    </p>

                    <textarea
                        rows={7}
                        placeholder={
                            '{"external_ref":"item_1","text":"মই আজি গুৱাহাটীলৈ যাম","is_golden":false}\n' +
                            '{"external_ref":"gold_1","text":"আপোনাৰ সেৱা বহুত ভাল লাগিল","is_golden":true,"expected_label":"Positive"}'
                        }
                        value={jsonlInput}
                        onChange={(e) => setJsonlInput(e.target.value)}
                        className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl p-3.5 text-xs font-mono text-white"
                    />

                    <button
                        type="submit"
                        className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-5 py-2.5 rounded-xl text-xs cursor-pointer transition"
                    >
                        Import into Queue
                    </button>
                </form>
            </div>
        </div>
    );
}