import { useMemo, useState } from 'react';
import { apiRequest } from '../api/client';
import MultiSelectDropdown from './MultiSelectDropdown';

export default function ProjectsArgillaTab({
    projectId,
    setProjectId,
    projects,
    workspacesData,
    onRefreshProjects,
    onRefreshOverview,
    notify,
}) {
    const [newProject, setNewProject] = useState({
        name: '',
        client_name: '',
        task_type: 'classification',
        rate_per_task_inr: 4.5,
        min_golden_accuracy: 0.85,
        overlap_count: 2,
    });
    const [newWorkspaceName, setNewWorkspaceName] = useState('');
    const [selectedUsers, setSelectedUsers] = useState([]);
    const [selectedWorkspaces, setSelectedWorkspaces] = useState(['assam_intent_p3']);
    const [syncForm, setSyncForm] = useState({
        dataset_name: '',
        workspace: 'assam_intent_p3',
    });

    const userOptions = useMemo(
        () =>
            (workspacesData.users || []).map((u) => ({
                value: u.username,
                label: u.username,
                sublabel: u.role ? String(u.role).replace('Role.', '') : 'argilla user',
            })),
        [workspacesData.users]
    );

    const workspaceList = useMemo(
        () =>
            workspacesData.workspaces?.length
                ? workspacesData.workspaces
                : ['default', 'assam_intent_p3'],
        [workspacesData.workspaces]
    );

    const workspaceOptions = useMemo(
        () => workspaceList.map((ws) => ({ value: ws, label: ws })),
        [workspaceList]
    );

    const handleCreateProject = async (e) => {
        e.preventDefault();
        try {
            const res = await apiRequest('/projects', {
                method: 'POST',
                body: {
                    ...newProject,
                    rate_per_task_inr: Number(newProject.rate_per_task_inr),
                    min_golden_accuracy: Number(newProject.min_golden_accuracy),
                    overlap_count: Number(newProject.overlap_count),
                },
            });
            notify('success', `Created project #${res.project_id} (${res.name}).`);
            setNewProject({ ...newProject, name: '', client_name: '' });
            await onRefreshProjects();
        } catch (err) {
            notify('error', err.message);
        }
    };

    const handleCreateWorkspace = async (e) => {
        e.preventDefault();
        if (!newWorkspaceName.trim()) return;
        try {
            const res = await apiRequest('/argilla/workspaces', {
                method: 'POST',
                body: { name: newWorkspaceName.trim() },
            });
            notify('success', `Workspace '${res.workspace}' is ready.`);
            setNewWorkspaceName('');
            await onRefreshProjects();
        } catch (err) {
            notify('error', err.message);
        }
    };

    const handleBulkAssignWorkspaces = async (e) => {
        e.preventDefault();
        if (!selectedUsers.length || !selectedWorkspaces.length) {
            notify('error', 'Select at least one user and one workspace.');
            return;
        }
        try {
            const res = await apiRequest('/argilla/users/assign-workspaces', {
                method: 'POST',
                body: {
                    usernames: selectedUsers,
                    workspace_names: selectedWorkspaces,
                },
            });
            notify(
                'success',
                `Assigned ${selectedUsers.length} user(s) across ${selectedWorkspaces.length} workspace(s) (${res.count} links).`
            );
            await onRefreshProjects();
        } catch (err) {
            notify('error', err.message);
        }
    };

    const handleSyncArgilla = async (e) => {
        e.preventDefault();
        try {
            const res = await apiRequest('/sync/argilla', {
                method: 'POST',
                body: {
                    project_id: Number(projectId),
                    dataset_name: syncForm.dataset_name.trim(),
                    workspace: syncForm.workspace,
                },
            });
            notify('success', `Synced ${res.synced_count} records from '${res.dataset_name}'.`);
            await onRefreshOverview();
        } catch (err) {
            notify('error', err.message);
        }
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
            {/* Left: Project Selector & Creation */}
            <form
                onSubmit={handleCreateProject}
                className="lg:col-span-5 bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-3"
            >
                <h2 className="text-base font-medium text-white">Create Project</h2>
                <input
                    required
                    placeholder="Project name (e.g. Assamese Intent P4)"
                    value={newProject.name}
                    onChange={(e) => setNewProject({ ...newProject, name: e.target.value })}
                    className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                />
                <input
                    required
                    placeholder="Client name"
                    value={newProject.client_name}
                    onChange={(e) => setNewProject({ ...newProject, client_name: e.target.value })}
                    className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                />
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
                        <label className="text-[11px] text-[#8e92a4]">Min Golden</label>
                        <input
                            type="number"
                            step="0.05"
                            min="0"
                            max="1"
                            value={newProject.min_golden_accuracy}
                            onChange={(e) =>
                                setNewProject({ ...newProject, min_golden_accuracy: e.target.value })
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
                    <div className="text-xs text-[#8e92a4]">Projects ({projects.length})</div>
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
                                <span className="font-semibold">
                                    #{p.id} {p.name}
                                </span>
                                <span className="text-[#8e92a4] ml-1.5">· {p.client_name}</span>
                            </div>
                            <span className="text-emerald-400 font-semibold shrink-0">
                                ₹{p.rate_per_task_inr}
                            </span>
                        </div>
                    ))}
                </div>
            </form>

            {/* Right: Multiselect Workspaces & Dataset Sync */}
            <div className="lg:col-span-7 space-y-4 sm:space-y-5">
                <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-4">
                    <h2 className="text-base font-medium text-white">
                        Argilla Workspaces &amp; Bulk User Assignment
                    </h2>

                    <form onSubmit={handleCreateWorkspace} className="flex flex-col sm:flex-row gap-2">
                        <input
                            placeholder="New workspace slug (e.g. assam_regional_language)"
                            value={newWorkspaceName}
                            onChange={(e) => setNewWorkspaceName(e.target.value)}
                            className="flex-1 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                        />
                        <button
                            type="submit"
                            className="bg-[#252836] hover:bg-[#313547] text-white font-medium px-4 py-2.5 rounded-xl text-xs cursor-pointer shrink-0"
                        >
                            Create Workspace
                        </button>
                    </form>

                    <form onSubmit={handleBulkAssignWorkspaces} className="space-y-3 pt-1">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <MultiSelectDropdown
                                label="Annotators (Multiselect)"
                                placeholder="Select annotators..."
                                options={userOptions}
                                selected={selectedUsers}
                                onChange={setSelectedUsers}
                            />
                            <MultiSelectDropdown
                                label="Workspaces (Multiselect)"
                                placeholder="Select workspaces..."
                                options={workspaceOptions}
                                selected={selectedWorkspaces}
                                onChange={setSelectedWorkspaces}
                            />
                        </div>

                        <button
                            type="submit"
                            className="w-full sm:w-auto bg-[#2563eb] hover:bg-blue-500 text-white font-semibold px-5 py-2.5 rounded-xl text-xs cursor-pointer transition"
                        >
                            Assign Selected ({selectedUsers.length} × {selectedWorkspaces.length})
                        </button>
                    </form>
                </div>

                <form
                    onSubmit={handleSyncArgilla}
                    className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-3"
                >
                    <h2 className="text-base font-medium text-white">
                        Sync Argilla Dataset (Project #{projectId})
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <input
                            required
                            placeholder="Argilla dataset name"
                            value={syncForm.dataset_name}
                            onChange={(e) => setSyncForm({ ...syncForm, dataset_name: e.target.value })}
                            className="sm:col-span-6 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                        />
                        <select
                            value={syncForm.workspace}
                            onChange={(e) => setSyncForm({ ...syncForm, workspace: e.target.value })}
                            className="sm:col-span-4 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                        >
                            {workspaceList.map((ws) => (
                                <option key={ws} value={ws}>
                                    {ws}
                                </option>
                            ))}
                        </select>
                        <button
                            type="submit"
                            className="sm:col-span-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-4 py-2.5 rounded-xl text-xs cursor-pointer"
                        >
                            Sync
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}