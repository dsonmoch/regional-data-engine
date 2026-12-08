import { KeyRound, RefreshCw, Sparkles } from 'lucide-react';

export const NAV_ITEMS = [
    { id: 'overview', label: 'Overview' },
    { id: 'projects', label: 'Projects & Argilla' },
    { id: 'annotators', label: 'Annotators' },
    { id: 'payouts', label: 'Payouts & TDS' },
    { id: 'ops', label: 'Operations' },
];

export default function HeaderBar({
    activeTab,
    setActiveTab,
    projectId,
    setProjectId,
    baseUrl,
    setBaseUrl,
    adminKey,
    setAdminKey,
    onSaveAuth,
    onRefresh,
    loading,
    statusBanner,
    onDismissBanner,
}) {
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

                    {/* Mobile quick controls */}
                    <div className="flex items-center gap-2 lg:hidden">
                        <div className="flex items-center gap-1.5 bg-[#161821] border border-white/[0.06] rounded-full px-3 py-1.5">
                            <span className="text-[11px] text-[#8e92a4]">PID</span>
                            <input
                                type="number"
                                min="1"
                                value={projectId}
                                onChange={(e) => setProjectId(Number(e.target.value || 3))}
                                className="w-10 bg-transparent text-xs font-semibold text-white focus:outline-none text-center"
                            />
                        </div>

                        <button
                            type="button"
                            onClick={onRefresh}
                            title="Sync latest data"
                            className="w-9 h-9 rounded-full bg-[#161821] hover:bg-[#202330] border border-white/[0.06] flex items-center justify-center text-[#c5c9d6] cursor-pointer transition shrink-0"
                        >
                            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-400' : ''}`} />
                        </button>

                        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-amber-400 to-orange-600 flex items-center justify-center text-xs font-bold text-slate-950 shrink-0">
                            DM
                        </div>
                    </div>
                </div>

                {/* Scrollable Pill Navigation */}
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

                {/* Desktop right controls */}
                <div className="hidden lg:flex items-center gap-2">
                    <div className="flex items-center gap-2 bg-[#161821] border border-white/[0.06] rounded-full px-3.5 py-1.5">
                        <span className="text-[11px] text-[#8e92a4]">Project</span>
                        <input
                            type="number"
                            min="1"
                            value={projectId}
                            onChange={(e) => setProjectId(Number(e.target.value || 3))}
                            className="w-11 bg-transparent text-xs font-semibold text-white focus:outline-none text-center"
                        />
                    </div>

                    <button
                        type="button"
                        onClick={onRefresh}
                        title="Sync latest data"
                        className="w-9 h-9 rounded-full bg-[#161821] hover:bg-[#202330] border border-white/[0.06] flex items-center justify-center text-[#c5c9d6] cursor-pointer transition"
                    >
                        <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-400' : ''}`} />
                    </button>

                    <div className="w-9 h-9 rounded-full bg-gradient-to-br from-amber-400 to-orange-600 flex items-center justify-center text-xs font-bold text-slate-950">
                        DM
                    </div>
                </div>
            </header>

            {/* API Target & Admin Key Bar */}
            <div className="w-full max-w-[1380px] mx-auto px-4 sm:px-6 mt-2">
                <form
                    onSubmit={onSaveAuth}
                    className="bg-[#161821]/85 border border-white/[0.06] rounded-2xl p-3 sm:px-4 sm:py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2.5 text-xs"
                >
                    <div className="grid grid-cols-1 sm:grid-cols-12 md:flex md:flex-wrap items-center gap-2 w-full md:w-auto">
                        <span className="text-[#8e92a4] font-medium sm:col-span-12 md:w-auto">API Target</span>
                        <input
                            type="text"
                            value={baseUrl}
                            onChange={(e) => setBaseUrl(e.target.value)}
                            placeholder="http://127.0.0.1:8000"
                            className="sm:col-span-5 md:w-52 bg-[#0e1016] border border-white/[0.08] rounded-xl px-3 py-2 sm:py-1.5 text-xs text-white focus:outline-none focus:border-blue-500"
                        />
                        <div className="relative flex items-center sm:col-span-5 md:w-48">
                            <KeyRound className="w-3.5 h-3.5 text-[#8e92a4] left-2.5 absolute" />
                            <input
                                type="password"
                                value={adminKey}
                                onChange={(e) => setAdminKey(e.target.value)}
                                placeholder="X-Admin-Key"
                                className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl pl-8 pr-3 py-2 sm:py-1.5 text-xs text-white focus:outline-none focus:border-blue-500"
                            />
                        </div>
                        <button
                            type="submit"
                            className="sm:col-span-2 md:w-auto bg-[#252836] hover:bg-[#313547] text-white font-medium px-3.5 py-2 sm:py-1.5 rounded-xl cursor-pointer transition text-center"
                        >
                            Connect
                        </button>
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
                </form>
            </div>
        </>
    );
}