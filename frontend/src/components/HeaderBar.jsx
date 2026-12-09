import { LogOut, Plus, RefreshCw, Shield, Sparkles } from 'lucide-react';

export const NAV_ITEMS = [
    { id: 'overview', label: 'Overview' },
    { id: 'projects', label: 'Projects & Argilla' },
    { id: 'annotators', label: 'Annotators' },
    { id: 'payouts', label: 'Payouts & TDS' },
    { id: 'ops', label: 'Operations' },
];

function statusDotClass(status) {
    if (status === 'online') return 'bg-[#8be34a] shadow-[0_0_8px_rgba(139,227,74,0.7)]';
    if (status === 'degraded') return 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.6)]';
    if (status === 'offline') return 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.7)]';
    return 'bg-slate-400 animate-pulse';
}

export default function HeaderBar({
    currentUser,
    onLogout,
    activeTab,
    setActiveTab,
    projectId,
    setProjectId,
    projects = [],
    onNewProject,
    serverStatus,
    onRefresh,
    loading,
    statusBanner,
    onDismissBanner,
}) {
    const isOwner = currentUser?.role === 'owner';

    return (
        <>
            <header className="w-full max-w-[1380px] mx-auto px-4 sm:px-6 pt-4 sm:pt-5 pb-2 flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-400 flex items-center justify-center shadow-lg shadow-blue-900/30 shrink-0">
                            <Sparkles className="w-4 h-4 text-white" />
                        </div>
                        <span className="text-lg sm:text-xl font-semibold tracking-tight text-white">
                            IndicOps
                        </span>
                    </div>

                    {/* Mobile Controls */}
                    <div className="flex items-center gap-2 lg:hidden">
                        <select
                            value={projectId}
                            onChange={(e) => setProjectId(Number(e.target.value))}
                            className="max-w-[140px] bg-[#161821] border border-white/[0.06] rounded-full px-3 py-1.5 text-xs font-semibold text-white focus:outline-none truncate"
                        >
                            {projects.length > 0 ? (
                                projects.map((p) => (
                                    <option key={p.id} value={p.id} className="bg-[#161821] text-white">
                                        #{p.id} {p.name}
                                    </option>
                                ))
                            ) : (
                                <option value={projectId} className="bg-[#161821] text-white">
                                    Project #{projectId}
                                </option>
                            )}
                        </select>

                        <button
                            type="button"
                            onClick={onNewProject}
                            title="New Project"
                            className="w-9 h-9 rounded-full bg-[#2563eb] hover:bg-blue-500 flex items-center justify-center text-white cursor-pointer transition shrink-0"
                        >
                            <Plus className="w-4 h-4" />
                        </button>

                        <button
                            type="button"
                            onClick={onRefresh}
                            title="Sync latest data"
                            className="w-9 h-9 rounded-full bg-[#161821] hover:bg-[#202330] border border-white/[0.06] flex items-center justify-center text-[#c5c9d6] cursor-pointer transition shrink-0"
                        >
                            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-400' : ''}`} />
                        </button>

                        <button
                            type="button"
                            onClick={onLogout}
                            title="Sign Out"
                            className="w-9 h-9 rounded-full bg-[#161821] hover:bg-rose-500/20 border border-white/[0.06] flex items-center justify-center text-rose-300 cursor-pointer transition shrink-0"
                        >
                            <LogOut className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                <nav className="flex items-center gap-1 bg-[#161821] border border-white/[0.06] rounded-full p-1 overflow-x-auto max-w-full">
                    {NAV_ITEMS.map((item) => {
                        const active = activeTab === item.id;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => setActiveTab(item.id)}
                                className={`px-3.5 sm:px-4 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition cursor-pointer shrink-0 ${active
                                    ? 'bg-[#252836] text-white shadow-sm'
                                    : 'text-[#8e92a4] hover:text-white'
                                    }`}
                            >
                                {item.label}
                            </button>
                        );
                    })}
                </nav>

                {/* Desktop Controls */}
                <div className="hidden lg:flex items-center gap-2">
                    <div className="flex items-center gap-2 bg-[#161821] border border-white/[0.06] rounded-full pl-3.5 pr-2.5 py-1.5">
                        <span className="text-[11px] text-[#8e92a4]">Project</span>
                        <select
                            value={projectId}
                            onChange={(e) => setProjectId(Number(e.target.value))}
                            className="max-w-[190px] bg-transparent text-xs font-semibold text-white focus:outline-none cursor-pointer truncate"
                        >
                            {projects.length > 0 ? (
                                projects.map((p) => (
                                    <option key={p.id} value={p.id} className="bg-[#161821] text-white">
                                        #{p.id} {p.name}
                                    </option>
                                ))
                            ) : (
                                <option value={projectId} className="bg-[#161821] text-white">
                                    #{projectId} (No projects)
                                </option>
                            )}
                        </select>
                    </div>

                    <button
                        type="button"
                        onClick={onNewProject}
                        className="px-3 py-1.5 rounded-full bg-[#2563eb] hover:bg-blue-500 flex items-center gap-1 text-xs font-semibold text-white cursor-pointer transition"
                    >
                        <Plus className="w-3.5 h-3.5" />
                        <span>New Project</span>
                    </button>

                    <button
                        type="button"
                        onClick={onRefresh}
                        title="Sync latest data"
                        className="w-9 h-9 rounded-full bg-[#161821] hover:bg-[#202330] border border-white/[0.06] flex items-center justify-center text-[#c5c9d6] cursor-pointer transition"
                    >
                        <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-400' : ''}`} />
                    </button>

                    <button
                        type="button"
                        onClick={onLogout}
                        title="Sign Out"
                        className="px-3 py-1.5 rounded-full bg-[#161821] hover:bg-rose-500/20 border border-white/[0.06] flex items-center gap-1.5 text-xs text-rose-300 cursor-pointer transition"
                    >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign out</span>
                    </button>
                </div>
            </header>

            {/* Session Role + Live Server Status + Notification Bar */}
            <div className="w-full max-w-[1380px] mx-auto px-4 sm:px-6 mt-2">
                <div className="bg-[#161821]/85 border border-white/[0.06] rounded-2xl p-3 sm:px-4 sm:py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                        <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold uppercase ${isOwner
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-blue-500/15 text-blue-300 border border-blue-500/30'
                                }`}
                        >
                            <Shield className="w-3 h-3" />
                            {currentUser?.role}
                        </span>
                        <span className="text-[#c5c9d6] font-medium">
                            {currentUser?.full_name} (@{currentUser?.username})
                        </span>

                        <div className="flex flex-wrap items-center gap-1.5 ml-1">
                            {(serverStatus?.services || []).map((svc) => (
                                <div
                                    key={svc.id}
                                    title={svc.detail || svc.status}
                                    className="flex items-center gap-1.5 bg-[#0e1016] border border-white/[0.07] rounded-full px-2.5 py-1 text-[11px]"
                                >
                                    <span className={`w-2 h-2 rounded-full shrink-0 ${statusDotClass(svc.status)}`} />
                                    <span className="text-[#d6d9e4] font-medium">{svc.name.split(' ')[0]}</span>
                                    {svc.latency_ms !== null && svc.latency_ms !== undefined && (
                                        <span className="text-[10px] font-mono text-[#8e92a4]">{svc.latency_ms}ms</span>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>

                    {statusBanner && (
                        <div
                            className={`px-3 py-1.5 rounded-xl sm:rounded-full text-[11px] font-medium flex items-center justify-between gap-2 ${statusBanner.type === 'error'
                                ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                                : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                }`}
                        >
                            <span className="break-words">{statusBanner.message}</span>
                            <button
                                type="button"
                                onClick={onDismissBanner}
                                className="underline cursor-pointer shrink-0 font-bold"
                            >
                                ×
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </>
    );
}