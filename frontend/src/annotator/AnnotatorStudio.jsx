import { useCallback, useEffect, useState } from 'react';
import {
    Briefcase,
    CheckSquare,
    IndianRupee,
    LogOut,
    RefreshCw,
    Sparkles,
    User,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import OnboardingWizard from './OnboardingWizard';
import WorkbenchTab from './WorkbenchTab';
import SubmissionsTab from './SubmissionsTab';
import EarningsTab from './EarningsTab';
import ProfileTab from './ProfileTab';

export default function AnnotatorStudio({ currentUser, onUserUpdated, onLogout }) {
    const isOnboarded = Boolean(
        currentUser?.guidelines_accepted &&
        currentUser?.nda_signed &&
        currentUser?.kyc_verified
    );

    const [activeTab, setActiveTab] = useState('workbench');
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
    const [loading, setLoading] = useState(false);
    const [banner, setBanner] = useState(null);

    const notify = useCallback((type, message) => {
        setBanner({ type, message });
    }, []);

    const loadDashboard = useCallback(async () => {
        if (!isOnboarded) return;
        setLoading(true);
        try {
            const res = await apiRequest('/worker/dashboard');
            const projects = Array.isArray(res?.projects) ? res.projects : [];
            setDashboard({
                projects,
                metrics: res?.metrics || {
                    total_submitted: 0,
                    approved_unpaid_inr: 0,
                    pending_review_inr: 0,
                    paid_inr: 0,
                    golden_accuracy_pct: null,
                    golden_total: 0,
                },
                recent_submissions: Array.isArray(res?.recent_submissions)
                    ? res.recent_submissions
                    : [],
                payout_batches: Array.isArray(res?.payout_batches)
                    ? res.payout_batches
                    : [],
            });
            if (projects.length > 0) {
                setSelectedProjectId((prev) =>
                    projects.some((p) => Number(p.id) === Number(prev))
                        ? prev
                        : Number(projects[0].id)
                );
            } else {
                setSelectedProjectId(null);
            }
        } catch (err) {
            notify('error', err.message || 'Failed to load annotator workspace');
        } finally {
            setLoading(false);
        }
    }, [isOnboarded, notify]);

    useEffect(() => {
        if (isOnboarded) {
            loadDashboard();
        }
    }, [isOnboarded, loadDashboard]);

    if (!isOnboarded) {
        return (
            <OnboardingWizard
                currentUser={currentUser}
                onUserUpdated={(updated) => {
                    onUserUpdated?.(updated);
                }}
                onLogout={onLogout}
            />
        );
    }

    const activeProject =
        dashboard.projects.find((p) => Number(p.id) === Number(selectedProjectId)) ||
        dashboard.projects[0] ||
        null;

    const tabs = [
        { id: 'workbench', label: 'Workbench', icon: Briefcase },
        { id: 'submissions', label: 'Submissions', icon: CheckSquare },
        { id: 'earnings', label: 'Earnings', icon: IndianRupee },
        { id: 'profile', label: 'Profile & KYC', icon: User },
    ];

    return (
        <div className="min-h-screen bg-[#f4f7f5] text-slate-900 pb-12">
            <header className="bg-white border-b border-slate-200/80 sticky top-0 z-20">
                <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                            <Sparkles className="w-4 h-4" />
                        </div>
                        <div>
                            <div className="text-sm font-bold text-slate-900">Annotator Studio</div>
                            <div className="text-[11px] text-slate-500">
                                {currentUser?.full_name} (@{currentUser?.username})
                            </div>
                        </div>
                    </div>

                    <nav className="flex items-center gap-1 bg-slate-100 p-1 rounded-2xl overflow-x-auto max-w-full">
                        {tabs.map((t) => {
                            const Icon = t.icon;
                            const isActive = activeTab === t.id;
                            return (
                                <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => setActiveTab(t.id)}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer transition ${isActive
                                        ? 'bg-white text-emerald-700 shadow-xs'
                                        : 'text-slate-600 hover:text-slate-900'
                                        }`}
                                >
                                    <Icon className="w-3.5 h-3.5" />
                                    <span>{t.label}</span>
                                </button>
                            );
                        })}
                    </nav>

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={loadDashboard}
                            disabled={loading}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700 cursor-pointer"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                            <span>Refresh</span>
                        </button>
                        <button
                            type="button"
                            onClick={onLogout}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-700 cursor-pointer"
                        >
                            <LogOut className="w-3.5 h-3.5" />
                            <span>Sign Out</span>
                        </button>
                    </div>
                </div>
            </header>

            <main className="max-w-6xl mx-auto px-4 sm:px-6 mt-6 space-y-5">
                {banner && (
                    <div
                        className={`rounded-2xl px-4 py-3 text-xs font-medium flex items-center justify-between gap-2 ${banner.type === 'error'
                            ? 'bg-rose-50 border border-rose-200 text-rose-700'
                            : 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                            }`}
                    >
                        <span>{banner.message}</span>
                        <button
                            type="button"
                            onClick={() => setBanner(null)}
                            className="underline font-bold cursor-pointer"
                        >
                            ×
                        </button>
                    </div>
                )}

                {activeTab === 'workbench' && (
                    <WorkbenchTab
                        projects={dashboard.projects}
                        recentSubmissions={dashboard.recent_submissions}
                        selectedProjectId={activeProject?.id ?? null}
                        setSelectedProjectId={setSelectedProjectId}
                        onSelectProject={setSelectedProjectId}
                        onReloadDashboard={loadDashboard}
                        onRefresh={loadDashboard}
                        showToast={notify}
                        notify={notify}
                    />
                )}

                {activeTab === 'submissions' && (
                    <SubmissionsTab
                        projects={dashboard.projects}
                        submissions={dashboard.recent_submissions}
                        recentSubmissions={dashboard.recent_submissions}
                        onRefresh={loadDashboard}
                        onReloadDashboard={loadDashboard}
                        notify={notify}
                        showToast={notify}
                    />
                )}

                {activeTab === 'earnings' && (
                    <EarningsTab
                        metrics={dashboard.metrics}
                        batches={dashboard.payout_batches}
                        payoutBatches={dashboard.payout_batches}
                    />
                )}

                {activeTab === 'profile' && (
                    <ProfileTab
                        currentUser={currentUser}
                        onUserUpdated={(updated) => onUserUpdated?.(updated)}
                        notify={notify}
                        showToast={notify}
                    />
                )}
            </main>
        </div>
    );
}