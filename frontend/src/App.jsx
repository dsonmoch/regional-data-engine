import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest, getApiConfig, setApiConfig } from './api/client';
import HeaderBar from './components/HeaderBar';
import HeroMetrics from './components/HeroMetrics';
import OverviewTab from './components/OverviewTab';
import ProjectsArgillaTab from './components/ProjectsArgillaTab';
import AnnotatorsTab from './components/AnnotatorsTab';
import PayoutsTab from './components/PayoutsTab';
import OperationsTab from './components/OperationsTab';

export default function App() {
  const initialCfg = getApiConfig();
  const [baseUrl, setBaseUrl] = useState(initialCfg.baseUrl);
  const [adminKey, setAdminKey] = useState(initialCfg.adminKey);
  const [activeTab, setActiveTab] = useState('overview');
  const [projectId, setProjectId] = useState(3);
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

  const notify = useCallback((type, message) => {
    setStatusBanner({ type, message });
  }, []);

  const loadOverviewAndQa = useCallback(async () => {
    const [projRes, statsRes, adjRes] = await Promise.all([
      apiRequest('/projects').catch(() => ({ projects: [] })),
      apiRequest('/stats', { params: { project_id: projectId } }).catch(() => ({ annotators: [] })),
      apiRequest('/qa/adjudication', { params: { project_id: projectId } }).catch(() => ({ tasks: [] })),
    ]);
    setProjects(projRes.projects || []);
    setStats(statsRes.annotators || []);
    setAdjudicationTasks(adjRes.tasks || []);
    try {
      const kRes = await apiRequest('/qa/kappa', { params: { project_id: projectId } });
      setKappaInfo(kRes);
    } catch {
      setKappaInfo(null);
    }
  }, [projectId]);

  const loadProjectsAndArgilla = useCallback(async () => {
    const [projRes, wsRes] = await Promise.all([
      apiRequest('/projects').catch(() => ({ projects: [] })),
      apiRequest('/argilla/workspaces').catch(() => ({ workspaces: [], users: [] })),
    ]);
    setProjects(projRes.projects || []);
    setWorkspacesData({
      workspaces: wsRes.workspaces || [],
      users: wsRes.users || [],
    });
  }, []);

  const loadAnnotators = useCallback(async () => {
    const res = await apiRequest('/annotators');
    setAnnotators(res.annotators || []);
  }, []);

  const loadPayouts = useCallback(async () => {
    const [unpaidRes, batchRes] = await Promise.all([
      apiRequest('/payouts/unpaid', { params: { project_id: projectId } }).catch(() => ({
        unpaid_payouts: [],
      })),
      apiRequest('/payouts/batches', { params: { project_id: projectId } }).catch(() => ({
        batches: [],
      })),
    ]);
    setUnpaidPayouts(unpaidRes.unpaid_payouts || []);
    setPayoutBatches(batchRes.batches || []);
  }, [projectId]);

  const loadOps = useCallback(async () => {
    const res = await apiRequest('/ops/audit', { params: { limit: 35 } });
    setAuditLogs(res.audit_logs || []);
  }, []);

  const loadServerStatus = useCallback(async () => {
    const res = await apiRequest('/ops/status');
    setServerStatus(res);
  }, []);

  const refreshAllData = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([
        loadOverviewAndQa(),
        loadProjectsAndArgilla(),
        loadAnnotators(),
        loadPayouts(),
        loadOps(),
        loadServerStatus(),
      ]);
    } catch (err) {
      notify('error', err.message);
    } finally {
      setLoading(false);
    }
  }, [
    loadOverviewAndQa,
    loadProjectsAndArgilla,
    loadAnnotators,
    loadPayouts,
    loadOps,
    loadServerStatus,
    notify,
  ]);

  useEffect(() => {
    refreshAllData();
  }, [refreshAllData]);

  const handleSaveAuth = (e) => {
    e.preventDefault();
    setApiConfig({ baseUrl, adminKey });
    notify('success', 'API base URL and Admin Key updated for this session.');
    refreshAllData();
  };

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

  const totalSubmitted = useMemo(
    () => stats.reduce((sum, r) => sum + Number(r.total_submitted || 0), 0),
    [stats]
  );
  const totalUnpaid = useMemo(
    () => stats.reduce((sum, r) => sum + Number(r.unpaid_payout_inr || 0), 0),
    [stats]
  );
  const totalPaid = useMemo(
    () => stats.reduce((sum, r) => sum + Number(r.paid_payout_inr || 0), 0),
    [stats]
  );
  const compliantAnnotatorsCount = useMemo(
    () => annotators.filter((a) => a.active && a.nda_signed && a.kyc_verified).length,
    [annotators]
  );

  return (
    <div className="min-h-screen bg-[#0c0d12] text-[#f4f5f7] pb-12 overflow-x-hidden">
      <HeaderBar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        projectId={projectId}
        setProjectId={setProjectId}
        baseUrl={baseUrl}
        setBaseUrl={setBaseUrl}
        adminKey={adminKey}
        setAdminKey={setAdminKey}
        onSaveAuth={handleSaveAuth}
        onRefresh={refreshAllData}
        loading={loading}
        statusBanner={statusBanner}
        onDismissBanner={() => setStatusBanner(null)}
      />

      <main className="w-full max-w-[1380px] mx-auto px-4 sm:px-6 mt-5 sm:mt-6 space-y-5 sm:space-y-6">
        <HeroMetrics
          annotatorsCount={annotators.length}
          compliantCount={compliantAnnotatorsCount}
          kappaInfo={kappaInfo}
          totalPaid={totalPaid}
          totalUnpaid={totalUnpaid}
          totalSubmitted={totalSubmitted}
          projectsCount={projects.length}
          disputesCount={adjudicationTasks.length}
        />

        {activeTab === 'overview' && (
          <OverviewTab
            projectId={projectId}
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
            projectId={projectId}
            setProjectId={setProjectId}
            projects={projects}
            workspacesData={workspacesData}
            onRefreshProjects={loadProjectsAndArgilla}
            onRefreshOverview={loadOverviewAndQa}
            notify={notify}
          />
        )}

        {activeTab === 'annotators' && (
          <AnnotatorsTab
            annotators={annotators}
            onRefreshAnnotators={loadAnnotators}
            notify={notify}
          />
        )}

        {activeTab === 'payouts' && (
          <PayoutsTab
            projectId={projectId}
            unpaidPayouts={unpaidPayouts}
            payoutBatches={payoutBatches}
            onRefreshPayouts={loadPayouts}
            notify={notify}
          />
        )}

        {activeTab === 'ops' && (
          <OperationsTab
            projectId={projectId}
            exportResult={exportResult}
            backupResult={backupResult}
            auditLogs={auditLogs}
            onExport={handleExport}
            onBackup={handleBackup}
          />
        )}
      </main>
    </div>
  );
}