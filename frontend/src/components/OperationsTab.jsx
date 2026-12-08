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
    if (eventType === 'project_created') {
        return `Created project #${detailsObj.project_id ?? '?'} (${detailsObj.name ?? 'Unnamed'})`;
    }
    if (eventType === 'argilla_workspace_ensured') {
        return `Ensured Argilla workspace "${detailsObj.workspace ?? ''}"`;
    }
    if (eventType === 'argilla_workspace_assigned') {
        return `Assigned user "${detailsObj.username ?? ''}" to workspace "${detailsObj.workspace_name ?? detailsObj.workspace ?? ''}"`;
    }

    const entries = Object.entries(detailsObj);
    if (!entries.length) return 'Recorded operational event';
    return entries.map(([k, v]) => `${k.replace(/_/g, ' ')}: ${String(v)}`).join(' · ');
}

function formatTimestamp(isoString) {
    if (!isoString) return '';
    const dt = new Date(isoString);
    if (Number.isNaN(dt.getTime())) return String(isoString);
    return dt.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
}

export default function OperationsTab({
    projectId,
    exportResult,
    backupResult,
    auditLogs,
    onExport,
    onBackup,
}) {
    return (
        <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
                <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-medium text-white">
                            Deliverable Export (Project #{projectId})
                        </h2>
                        <button
                            type="button"
                            onClick={onExport}
                            className="bg-[#2563eb] hover:bg-blue-500 text-white font-semibold px-4 py-1.5 rounded-full text-xs cursor-pointer"
                        >
                            Export JSONL
                        </button>
                    </div>
                    {exportResult && (
                        <div className="bg-[#0e1016] border border-white/[0.06] rounded-2xl p-3.5 text-xs space-y-1.5">
                            <div className="flex items-center justify-between">
                                <span className="text-[#8e92a4]">Client</span>
                                <span className="font-medium text-white">{exportResult.client_name}</span>
                            </div>
                            <div className="flex items-center justify-between">
                                <span className="text-[#8e92a4]">Exported Rows</span>
                                <span className="font-semibold text-emerald-400">
                                    {exportResult.exported_count}
                                </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[#8e92a4] shrink-0">File</span>
                                <span className="font-mono text-[11px] text-[#c5c9d6] truncate">
                                    {exportResult.file_path}
                                </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[#8e92a4] shrink-0">SHA-256</span>
                                <span className="font-mono text-[11px] text-blue-300 truncate">
                                    {exportResult.sha256}
                                </span>
                            </div>
                        </div>
                    )}
                </div>

                <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-medium text-white">SQLite Backup Snapshot</h2>
                        <button
                            type="button"
                            onClick={onBackup}
                            className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-4 py-1.5 rounded-full text-xs cursor-pointer"
                        >
                            Run Backup
                        </button>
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
                                                    <span className="font-mono text-white">{String(val)}</span>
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

                    {auditLogs.length === 0 && (
                        <li className="bg-[#1e212e] rounded-2xl p-6 text-center text-xs text-[#8e92a4]">
                            No audit events recorded yet.
                        </li>
                    )}
                </ul>
            </div>
        </div>
    );
}