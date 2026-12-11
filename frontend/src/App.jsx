import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest, clearAuthSession, getApiConfig } from './api/client';
import LoginScreen from './components/LoginScreen';
import StudioLoginScreen from './components/StudioLoginScreen';
import AnnotatorStudio from './annotator/AnnotatorStudio';
import HeaderBar from './components/HeaderBar';
import HeroMetrics from './components/HeroMetrics';
import OverviewTab from './components/OverviewTab';
import ProjectsArgillaTab from './components/ProjectsArgillaTab';
import AdjudicationTab from './components/AdjudicationTab';
import AnnotatorsTab from './components/AnnotatorsTab';
import PayoutsTab from './components/PayoutsTab';
import OperationsTab from './components/OperationsTab';
import SignupsManagementTab from './components/SignupsManagementTab';

const NOTIFICATION_TIMEOUT_MS = 5000;

function getRouteMode() {
  return window.location.pathname.startsWith('/studio') ? 'studio' : 'ops';
}

export default function App() {
  const [routeMode, setRouteMode] = useState(getRouteMode);
  const [currentUser, setCurrentUser] = useState(() => getApiConfig().user);
  const [activeTab, setActiveTab] = useState('overview');
  const [projectId, setProjectId] = useState(1);
  const [adjudicationProjectFilter, setAdjudicationProjectFilter] = useState('all');
  const [statusBanner, setStatusBanner] = useState(null);
  const [loading, setLoading] = useState(false);
  const [serverStatus, setServerStatus] = useState(null);

  const [projects, setProjects] = useState([]);
  const [stats, setStats] = useState([]);
  const [kappaInfo, setKappaInfo] = useState(null);
  const [adjudicationTasks, setAdjudicationTasks] = useState([]);
  const [adjudicateLabels, setAdjudicateLabels] = useState({});
  const [workspacesData, setWorkspacesData] = useState({ workspaces: [], users: [] });
  const [annotators, setAnnotators] = useState([]);
  const [unpaidPayouts, setUnpaidPayouts] = useState([]);
  const [payoutBatches, setPayoutBatches] = useState([]);
  const [exportResult, setExportResult] = useState(null);
  const [backupResult, setBackupResult] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [panelUsers, setPanelUsers] = useState([]);

  const [allStats, setAllStats] = useState([]);
  const [allAdjudicationCount, setAllAdjudicationCount] = useState(0);

  const bannerTimerRef = useRef(null);
  const projectsRef = useRef([]);

  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  const isOwner = currentUser?.role === 'owner';
  const isAnnotator = currentUser?.role === 'annotator';

  useEffect(() => {
    const onPopState = () => setRouteMode(getRouteMode());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const clearBannerTimer = useCallback(() => {
    if (bannerTimerRef.current) {
      clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
  }, []);

  const notify = useCallback(
    (type, message, timeoutMs = NOTIFICATION_TIMEOUT_MS) => {
      clearBannerTimer();
      setStatusBanner({ type, message });
      if (timeoutMs > 0) {
        bannerTimerRef.current = setTimeout(() => {
          setStatusBanner(null);
          bannerTimerRef.current = null;
        }, timeoutMs);
      }
    },
    [clearBannerTimer]
  );

  const dismissBanner = useCallback(() => {
    clearBannerTimer();
    setStatusBanner(null);
  }, [clearBannerTimer]);

  useEffect(() => () => clearBannerTimer(), [clearBannerTimer]);

  const handleLogout = useCallback(() => {
    clearBannerTimer();
    clearAuthSession();
    setCurrentUser(null);
    setPanelUsers([]);
    setExportResult(null);
    setBackupResult(null);
    setAdjudicateLabels({});
    setStatusBanner(null);
  }, [clearBannerTimer]);

  const handleOpenAdjudicationPage = useCallback((targetPid = 'all') => {
    setAdjudicationProjectFilter(targetPid && targetPid !== 'all' ? String(targetPid) : 'all');
    setActiveTab('adjudication');
  }, []);

  const loadWholePortfolioMetrics = useCallback(async (projectList) => {
    const list = Array.isArray(projectList) ? projectList : [];
    if (!list.length) {
      setAllStats([]);
      setAllAdjudicationCount(0);
      return;
    }

    const perProject = await Promise.all(
      list.map(async (proj) => {
        const [sRes, aRes] = await Promise.all([
          apiRequest('/stats', { params: { project_id: Number(proj.id) } }).catch(() => ({
            annotators: [],
          })),
          apiRequest('/qa/adjudication', { params: { project_id: Number(proj.id) } }).catch(() => ({
            tasks: [],
          })),
        ]);
        return {
          annotators: Array.isArray(sRes?.annotators) ? sRes.annotators : [],
          adjCount: Array.isArray(aRes?.tasks) ? aRes.tasks.length : 0,
        };
      })
    );

    setAllStats(perProject.flatMap((item) => item.annotators));
    setAllAdjudicationCount(perProject.reduce((sum, item) => sum + item.adjCount, 0));
  }, []);

  const loadOverviewAndQa = useCallback(async () => {
    const [projRes, statsRes, adjRes] = await Promise.all([
      apiRequest('/projects').catch(() => ({ projects: [] })),
      apiRequest('/stats', { params: { project_id: projectId } }).catch(() => ({ annotators: [] })),
      apiRequest('/qa/adjudication', { params: { project_id: projectId } }).catch(() => ({ tasks: [] })),
    ]);
    const loadedProjects = projRes.projects || [];
    setProjects(loadedProjects);
    if (loadedProjects.length > 0) {
      setProjectId((prev) =>
        loadedProjects.some((p) => Number(p.id) === Number(prev))
          ? prev
          : Number(loadedProjects[0].id)
      );
    }
    setStats(statsRes.annotators || []);
    setAdjudicationTasks(adjRes.tasks || []);
    setKappaInfo(null);
    await loadWholePortfolioMetrics(loadedProjects);
  }, [projectId, loadWholePortfolioMetrics]);

  const loadProjectsAndArgilla = useCallback(async () => {
    const [projRes, annRes] = await Promise.all([
      apiRequest('/projects').catch(() => ({ projects: [] })),
      apiRequest('/annotators').catch(() => ({ annotators: [] })),
    ]);
    const loadedProjects = projRes.projects || [];
    setProjects(loadedProjects);
    if (loadedProjects.length > 0) {
      setProjectId((prev) =>
        loadedProjects.some((p) => Number(p.id) === Number(prev))
          ? prev
          : Number(loadedProjects[0].id)
      );
    }
    setWorkspacesData({
      workspaces: ['assam_intent_p3', 'default'],
      users: (annRes.annotators || []).map((a) => ({
        id: a.id,
        username: a.username,
        full_name: a.full_name,
        role: a.role || 'annotator',
        workspaces: [],
      })),
    });
    await loadWholePortfolioMetrics(loadedProjects);
  }, [loadWholePortfolioMetrics]);

  const loadAnnotators = useCallback(async () => {
    const res = await apiRequest('/annotators');
    setAnnotators(res.annotators || []);
  }, []);

  const loadPayouts = useCallback(async () => {
    const currentProjects = projectsRef.current;
    const [projRes, unpaidRes, batchRes] = await Promise.all([
      apiRequest('/projects').catch(() => ({ projects: currentProjects })),
      apiRequest('/payouts/unpaid', { params: { project_id: projectId } }).catch(() => ({
        unpaid_payouts: [],
      })),
      apiRequest('/payouts/batches', { params: { project_id: projectId } }).catch(() => ({
        batches: [],
      })),
    ]);
    const latestProjects = projRes.projects || currentProjects;
    setUnpaidPayouts(unpaidRes.unpaid_payouts || []);
    setPayoutBatches(batchRes.batches || []);
    await loadWholePortfolioMetrics(latestProjects);
  }, [projectId, loadWholePortfolioMetrics]);

  const loadOps = useCallback(async () => {
    const res = await apiRequest('/ops/audit', { params: { limit: 35 } });
    setAuditLogs(res.audit_logs || []);
  }, []);

  const loadPanelUsers = useCallback(async () => {
    if (!isOwner) {
      setPanelUsers([]);
      return;
    }
    const res = await apiRequest('/auth/users').catch(() => ({ users: [] }));
    setPanelUsers(res.users || []);
  }, [isOwner]);

  const loadServerStatus = useCallback(async () => {
    const res = await apiRequest('/ops/status');
    setServerStatus(res);
  }, []);

  const currentUsername = currentUser?.username || null;

  const refreshAllData = useCallback(async () => {
    if (!currentUsername || isAnnotator) return;
    setLoading(true);
    try {
      try {
        const meRes = await apiRequest('/auth/me');
        if (meRes?.user) {
          setCurrentUser((prev) =>
            JSON.stringify(prev) === JSON.stringify(meRes.user) ? prev : meRes.user
          );
          sessionStorage.setItem('indicops_user', JSON.stringify(meRes.user));
        }
      } catch (meErr) {
        const meMsg = String(meErr.message || '');
        if (meMsg.includes('401') || meMsg.toLowerCase().includes('expired')) {
          handleLogout();
          notify('error', 'Session expired. Please sign in again.');
          return;
        }
      }

      await Promise.all([
        loadOverviewAndQa(),
        loadProjectsAndArgilla(),
        loadAnnotators(),
        loadPayouts(),
        loadOps(),
        loadPanelUsers(),
        loadServerStatus(),
      ]);
    } catch (err) {
      notify('error', String(err.message || 'Failed to load dashboard data'));
    } finally {
      setLoading(false);
    }
  }, [
    currentUsername,
    isAnnotator,
    loadOverviewAndQa,
    loadProjectsAndArgilla,
    loadAnnotators,
    loadPayouts,
    loadOps,
    loadPanelUsers,
    loadServerStatus,
    handleLogout,
    notify,
  ]);

  useEffect(() => {
    if (currentUsername && !isAnnotator && routeMode === 'ops') {
      refreshAllData();
    }
  }, [currentUsername, isAnnotator, routeMode, refreshAllData]);

  const handleAdjudicate = async (taskId) => {
    const finalLabel = (adjudicateLabels[taskId] || '').trim();
    if (!finalLabel) {
      notify('error', 'Enter a final label before resolving.');
      return;
    }
    try {
      await apiRequest('/qa/adjudicate', {
        method: 'POST',
        body: {
          project_id: Number(projectId),
          task_id: taskId,
          final_label: finalLabel,
        },
      });
      notify('success', `Task #${taskId} resolved as '${finalLabel}'.`);
      await loadOverviewAndQa();
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleExport = async () => {
    try {
      const res = await apiRequest(`/export/${Number(projectId)}`, { method: 'POST' });
      setExportResult(res);
      notify('success', `Exported ${res.exported_count} verified rows.`);
    } catch (err) {
      notify('error', err.message);
    }
  };

  const handleBackup = async () => {
    try {
      const res = await apiRequest('/ops/backup', { method: 'POST' });
      setBackupResult(res);
      notify('success', `Snapshot created at ${res.backup_path}.`);
      await loadOps();
    } catch (err) {
      notify('error', err.message);
    }
  };

  // Whole-portfolio totals across all projects and annotators
  const totalSubmitted = useMemo(
    () => allStats.reduce((sum, r) => sum + Number(r.total_submitted || 0), 0),
    [allStats]
  );
  const totalUnpaid = useMemo(
    () =>
      Number(
        allStats.reduce((sum, r) => sum + Number(r.unpaid_payout_inr || 0), 0).toFixed(2)
      ),
    [allStats]
  );
  const totalPaid = useMemo(
    () =>
      Number(
        allStats.reduce((sum, r) => sum + Number(r.paid_payout_inr || 0), 0).toFixed(2)
      ),
    [allStats]
  );
  const compliantAnnotatorsCount = useMemo(
    () => annotators.filter((a) => a.active && a.nda_signed && a.kyc_verified).length,
    [annotators]
  );

  if (!currentUser) {
    if (routeMode === 'studio') {
      return (
        <StudioLoginScreen
          onLoginSuccess={(user) => {
            setCurrentUser(user);
            window.history.pushState({}, '', '/studio');
            setRouteMode('studio');
          }}
        />
      );
    }

    return (
      <LoginScreen
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          if (user.role === 'annotator') {
            window.history.pushState({}, '', '/studio');
            setRouteMode('studio');
          } else {
            window.history.pushState({}, '', '/');
            setRouteMode('ops');
            setActiveTab('overview');
            notify('success', `Signed in as ${user.full_name} (${user.role}).`);
          }
        }}
      />
    );
  }

  if (routeMode === 'studio' || isAnnotator) {
    return (
      <AnnotatorStudio
        currentUser={currentUser}
        onUserUpdated={(updated) => {
          setCurrentUser(updated);
          sessionStorage.setItem('indicops_user', JSON.stringify(updated));
        }}
        onLogout={handleLogout}
      />
    );
  }

  const perms = currentUser.permissions || {};
  const canSettlePayouts = isOwner || Boolean(perms.settle_payouts);
  const canManageProjects = isOwner || Boolean(perms.manage_projects);
  const canManageAnnotators = isOwner || Boolean(perms.manage_annotators);
  const canAdjudicateQa = isOwner || Boolean(perms.adjudicate_qa);

  return (
    <div className="min-h-screen bg-[#0c0d12] text-[#f4f5f7] pb-12 overflow-x-hidden">
      <HeaderBar
        currentUser={currentUser}
        onLogout={handleLogout}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        adjudicationCount={allAdjudicationCount}
        serverStatus={serverStatus}
        onRefresh={refreshAllData}
        loading={loading}
        statusBanner={statusBanner}
        onDismissBanner={dismissBanner}
      />

      <main className="w-full max-w-[1380px] mx-auto px-4 sm:px-6 mt-5 sm:mt-6 space-y-5 sm:space-y-6">
        <HeroMetrics
          currentUser={currentUser}
          annotatorsCount={annotators.length}
          compliantCount={compliantAnnotatorsCount}
          kappaInfo={kappaInfo}
          totalPaid={totalPaid}
          totalUnpaid={totalUnpaid}
          totalSubmitted={totalSubmitted}
          projectsCount={projects.length}
          disputesCount={allAdjudicationCount}
        />

        {activeTab === 'overview' && (
          <OverviewTab
            currentUser={currentUser}
            canAdjudicateQa={canAdjudicateQa}
            projectId={projectId}
            setProjectId={setProjectId}
            projects={projects}
            serverStatus={serverStatus}
            stats={stats}
            adjudicationTasks={adjudicationTasks}
            adjudicateLabels={adjudicateLabels}
            setAdjudicateLabels={setAdjudicateLabels}
            onAdjudicate={handleAdjudicate}
            totalSubmitted={totalSubmitted}
            totalPaid={totalPaid}
            totalUnpaid={totalUnpaid}
            compliantAnnotatorsCount={compliantAnnotatorsCount}
            unpaidPayoutsCount={unpaidPayouts.length}
            annotatorsCount={annotators.length}
            setActiveTab={setActiveTab}
            onExport={handleExport}
            onBackup={handleBackup}
          />
        )}

        {activeTab === 'projects' && (
          <ProjectsArgillaTab
            canManageProjects={canManageProjects}
            projects={projects}
            workspacesData={workspacesData}
            onRefreshProjects={loadProjectsAndArgilla}
            onRefreshOverview={loadOverviewAndQa}
            onOpenAdjudicationPage={handleOpenAdjudicationPage}
            notify={notify}
          />
        )}
        {activeTab === 'signups' && (
          <SignupsManagementTab
            canManageAnnotators={canManageAnnotators}
            onRefreshAnnotators={loadAnnotators}
            notify={notify}
          />
        )}

        {activeTab === 'adjudication' && (
          <AdjudicationTab
            canAdjudicateQa={canAdjudicateQa}
            projects={projects}
            initialProjectId={adjudicationProjectFilter}
            onRefreshOverview={loadOverviewAndQa}
            notify={notify}
          />
        )}

        {activeTab === 'annotators' && (
          <AnnotatorsTab
            canManageAnnotators={canManageAnnotators}
            annotators={annotators}
            onRefreshAnnotators={loadAnnotators}
            notify={notify}
          />
        )}

        {activeTab === 'payouts' && (
          <PayoutsTab
            canSettle={canSettlePayouts}
            projects={projects}
            onRefreshPayouts={loadPayouts}
            notify={notify}
          />
        )}

        {activeTab === 'ops' && (
          <OperationsTab
            currentUser={currentUser}
            projectId={projectId}
            panelUsers={panelUsers}
            onRefreshPanelUsers={loadPanelUsers}
            exportResult={exportResult}
            backupResult={backupResult}
            auditLogs={auditLogs}
            onExport={handleExport}
            onBackup={handleBackup}
            notify={notify}
          />
        )}
      </main>
    </div>
  );
}

