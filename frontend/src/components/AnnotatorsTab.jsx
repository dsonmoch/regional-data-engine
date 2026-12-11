import { useCallback, useMemo, useState } from 'react';
import {
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Download,
    KeyRound,
    Search,
    ShieldCheck,
    Trash2,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import ConfirmModal from './ConfirmModal';

function downloadAnnotatorNdaProof(ann) {
    const lines = [
        'INDICOPS — ANNOTATOR NDA & KYC COMPLIANCE RECORD',
        `Annotator: ${ann.full_name} (@${ann.username})`,
        `Email: ${ann.email || '—'} | Phone: ${ann.phone || '—'}`,
        `Guidelines Accepted: ${ann.guidelines_accepted ? 'YES' : 'NO'}`,
        `NDA Signed: ${ann.nda_signed ? 'YES' : 'NO'}`,
        `NDA Version: ${ann.nda_version || '—'}`,
        `Electronic Signature: ${ann.nda_signature_name || '—'}`,
        `Accepted At (UTC): ${ann.nda_accepted_at || '—'}`,
        `Client IP Address: ${ann.nda_ip_address || '—'}`,
        `KYC Verified: ${ann.kyc_verified ? 'YES' : 'NO'} | PAN/ID: ${ann.kyc_pan_or_id || '—'}`,
        `Residential Address: ${ann.kyc_address || '—'}`,
        `Bank Account: ${ann.bank_account_number || '—'} | IFSC: ${ann.ifsc_code || '—'} | Branch: ${ann.bank_branch || '—'}`,
        `UPI ID: ${ann.upi_id || '—'}`,
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `NDA_Compliance_Record_${ann.username}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

export default function AnnotatorsTab({
    canManageAnnotators = true,
    annotators,
    onRefreshAnnotators,
    onRefreshUsers,
    notify,
}) {
    const [searchQuery, setSearchQuery] = useState('');
    const [expandedUsername, setExpandedUsername] = useState(null);

    const [annForm, setAnnForm] = useState({
        username: '',
        password: '',
        full_name: '',
        phone: '',
        upi_id: '',
        active: true,
        nda_signed: true,
        kyc_verified: true,
    });

    const [editingUsername, setEditingUsername] = useState(null);
    const [editDraft, setEditDraft] = useState({
        full_name: '',
        phone: '',
        upi_id: '',
        bank_account_number: '',
        ifsc_code: '',
        bank_branch: '',
        kyc_pan_or_id: '',
        kyc_address: '',
        active: true,
        nda_signed: false,
        kyc_verified: false,
    });

    const [resettingUser, setResettingUser] = useState(null);
    const [tempResetPassword, setTempResetPassword] = useState('');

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

    const filteredAnnotators = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return annotators;
        return annotators.filter(
            (a) =>
                (a.full_name || '').toLowerCase().includes(q) ||
                (a.username || '').toLowerCase().includes(q) ||
                (a.email || '').toLowerCase().includes(q) ||
                (a.upi_id || '').toLowerCase().includes(q) ||
                (a.phone || '').toLowerCase().includes(q) ||
                (a.kyc_pan_or_id || '').toLowerCase().includes(q) ||
                (a.nda_version || '').toLowerCase().includes(q) ||
                (a.nda_signature_name || '').toLowerCase().includes(q) ||
                String(a.id || '').includes(q)
        );
    }, [annotators, searchQuery]);

    const toggleExpandRow = (username) => {
        setExpandedUsername((prev) => (prev === username ? null : username));
    };

    const requestDeleteAnnotator = (annotator) => {
        setConfirmState({
            open: true,
            title: `Delete Annotator @${annotator.username}?`,
            message:
                'This permanently removes the annotator account and unsubmitted work. Deletion is blocked if they already have paid payouts.',
            confirmLabel: 'Delete Annotator',
            loading: false,
            onConfirm: async () => {
                setConfirmState((prev) => ({ ...prev, loading: true }));
                try {
                    await apiRequest(`/annotators/${encodeURIComponent(annotator.username)}`, {
                        method: 'DELETE',
                    });
                    notify('success', `Deleted annotator @${annotator.username}.`);
                    await onRefreshAnnotators();
                    closeConfirm();
                } catch (err) {
                    notify('error', err.message);
                    closeConfirm();
                }
            },
        });
    };

    const handleCreateAnnotator = async (e) => {
        e.preventDefault();
        try {
            const res = await apiRequest('/auth/users', {
                method: 'POST',
                body: {
                    username: annForm.username.trim().toLowerCase(),
                    password: annForm.password,
                    full_name: annForm.full_name.trim(),
                    phone: annForm.phone.trim(),
                    upi_id: annForm.upi_id.trim(),
                    role: 'annotator',
                    nda_signed: annForm.nda_signed,
                    kyc_verified: annForm.kyc_verified,
                },
            });

            if (!annForm.active) {
                await apiRequest(`/annotators/${encodeURIComponent(res.user.username)}`, {
                    method: 'PATCH',
                    body: { active: false },
                });
            }

            notify(
                'success',
                `Issued Studio account @${res.user.username} (#${res.user.id}) with mandatory first-login password reset.`
            );

            setAnnForm({
                username: '',
                password: '',
                full_name: '',
                phone: '',
                upi_id: '',
                active: true,
                nda_signed: true,
                kyc_verified: true,
            });
            await onRefreshAnnotators();
        } catch (err) {
            notify('error', err.message);
        }
    };

    const handleQuickComplianceToggle = async (row, field) => {
        if (!canManageAnnotators) {
            notify('error', 'Manage Annotators permission is required.');
            return;
        }
        try {
            await apiRequest(`/annotators/${encodeURIComponent(row.username)}`, {
                method: 'PATCH',
                body: { [field]: !row[field] },
            });
            notify('success', `Updated ${field} for @${row.username}.`);
            await onRefreshAnnotators();
        } catch (err) {
            notify('error', err.message);
        }
    };

    const startEditingAnnotator = (row) => {
        setEditingUsername(row.username);
        setEditDraft({
            full_name: row.full_name || '',
            phone: row.phone || '',
            upi_id: row.upi_id || '',
            bank_account_number: row.bank_account_number || '',
            ifsc_code: row.ifsc_code || '',
            bank_branch: row.bank_branch || '',
            kyc_pan_or_id: row.kyc_pan_or_id || '',
            kyc_address: row.kyc_address || '',
            active: Boolean(row.active),
            nda_signed: Boolean(row.nda_signed),
            kyc_verified: Boolean(row.kyc_verified),
        });
    };

    const handleSaveListEdit = async (e, row) => {
        e.preventDefault();
        try {
            await apiRequest(`/annotators/${encodeURIComponent(row.username)}`, {
                method: 'PATCH',
                body: {
                    full_name: editDraft.full_name.trim(),
                    phone: editDraft.phone.trim(),
                    upi_id: editDraft.upi_id.trim(),
                    bank_account_number: editDraft.bank_account_number.trim(),
                    ifsc_code: editDraft.ifsc_code.trim().toUpperCase(),
                    bank_branch: editDraft.bank_branch.trim(),
                    kyc_pan_or_id: editDraft.kyc_pan_or_id.trim().toUpperCase(),
                    kyc_address: editDraft.kyc_address.trim(),
                    active: editDraft.active,
                    nda_signed: editDraft.nda_signed,
                    kyc_verified: editDraft.kyc_verified,
                },
            });
            notify('success', `Updated @${row.username} (#${row.id}).`);
            setEditingUsername(null);
            await onRefreshAnnotators();
        } catch (err) {
            notify('error', err.message);
        }
    };

    const handleResetPassword = async (e, username) => {
        e.preventDefault();
        if (!tempResetPassword.trim()) return;
        try {
            await apiRequest(`/auth/users/${encodeURIComponent(username)}/reset-password`, {
                method: 'POST',
                body: {
                    new_password: tempResetPassword,
                    require_change: true,
                },
            });
            notify('success', `Reset temporary password for @${username}.`);
            setResettingUser(null);
            setTempResetPassword('');
            await onRefreshAnnotators();
        } catch (err) {
            notify('error', err.message);
        }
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
                <form
                    onSubmit={handleCreateAnnotator}
                    className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-4"
                >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-medium text-white">Issue Annotator Studio Account</h2>
                        <span className="text-[11px] text-[#8e92a4]">
                            Annotators sign in at <span className="font-mono text-emerald-400">/studio</span> and complete onboarding &amp; NDA
                        </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                        <input
                            required
                            placeholder="Username (e.g. ann_ritu)"
                            value={annForm.username}
                            onChange={(e) => setAnnForm({ ...annForm, username: e.target.value })}
                            className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs font-mono text-white"
                        />
                        <input
                            required
                            type="password"
                            minLength={6}
                            placeholder="Temp Password (min 6 chars)"
                            value={annForm.password}
                            onChange={(e) => setAnnForm({ ...annForm, password: e.target.value })}
                            className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs font-mono text-white"
                        />
                        <input
                            required
                            placeholder="Full Name"
                            value={annForm.full_name}
                            onChange={(e) => setAnnForm({ ...annForm, full_name: e.target.value })}
                            className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                        />
                        <input
                            placeholder="Phone (optional)"
                            value={annForm.phone}
                            onChange={(e) => setAnnForm({ ...annForm, phone: e.target.value })}
                            className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                        />
                        <input
                            placeholder="UPI ID (e.g. name@okaxis)"
                            value={annForm.upi_id}
                            onChange={(e) => setAnnForm({ ...annForm, upi_id: e.target.value })}
                            className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs font-mono text-white"
                        />
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-4 sm:gap-5 text-xs text-[#d6d9e4]">
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={annForm.active}
                                    onChange={(e) => setAnnForm({ ...annForm, active: e.target.checked })}
                                />
                                Active
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={annForm.nda_signed}
                                    onChange={(e) => setAnnForm({ ...annForm, nda_signed: e.target.checked })}
                                />
                                NDA Signed
                            </label>
                            <label className="flex items-center gap-2 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={annForm.kyc_verified}
                                    onChange={(e) => setAnnForm({ ...annForm, kyc_verified: e.target.checked })}
                                />
                                KYC Verified
                            </label>
                        </div>

                        <button
                            type="submit"
                            className="w-full sm:w-auto bg-[#2563eb] hover:bg-blue-500 text-white font-semibold px-5 py-2.5 rounded-xl text-xs cursor-pointer"
                        >
                            Issue Credentials
                        </button>
                    </div>
                </form>

                <div className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                            <h2 className="text-base font-medium text-white">
                                Annotator Directory ({filteredAnnotators.length})
                            </h2>
                            <p className="text-[11px] text-[#8e92a4]">
                                Click any annotator row to view full KYC, bank payout, and NDA signature details
                            </p>
                        </div>
                        <div className="relative flex items-center w-full sm:w-64">
                            <Search className="w-3.5 h-3.5 text-[#8e92a4] left-3 absolute" />
                            <input
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Filter by name, PAN, UPI, ID..."
                                className="w-full bg-[#0e1016] border border-white/[0.08] rounded-full pl-8 pr-4 py-2 text-xs text-white"
                            />
                        </div>
                    </div>

                    <ul className="divide-y divide-white/[0.06] rounded-2xl bg-[#1e212e] overflow-hidden">
                        {filteredAnnotators.map((row) => {
                            const isEditing = editingUsername === row.username;
                            const isResetting = resettingUser === row.username;
                            const isExpanded = expandedUsername === row.username;

                            return (
                                <li key={row.id || row.username} className="p-4 transition hover:bg-[#232736] space-y-3">
                                    {isEditing ? (
                                        <form onSubmit={(e) => handleSaveListEdit(e, row)} className="space-y-3">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span className="text-xs font-semibold text-blue-300">
                                                    @{row.username}
                                                </span>
                                                <span className="text-[11px] font-mono text-[#8e92a4]">
                                                    ID #{row.id}
                                                </span>
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                                <input
                                                    required
                                                    placeholder="Full Name"
                                                    value={editDraft.full_name}
                                                    onChange={(e) =>
                                                        setEditDraft((prev) => ({ ...prev, full_name: e.target.value }))
                                                    }
                                                    className="w-full bg-[#0e1016] border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-white"
                                                />
                                                <input
                                                    placeholder="Phone"
                                                    value={editDraft.phone}
                                                    onChange={(e) =>
                                                        setEditDraft((prev) => ({ ...prev, phone: e.target.value }))
                                                    }
                                                    className="w-full bg-[#0e1016] border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-white"
                                                />
                                                <input
                                                    placeholder="UPI ID"
                                                    value={editDraft.upi_id}
                                                    onChange={(e) =>
                                                        setEditDraft((prev) => ({ ...prev, upi_id: e.target.value }))
                                                    }
                                                    className="w-full bg-[#0e1016] border border-white/[0.1] rounded-xl px-3 py-2 text-xs font-mono text-white"
                                                />
                                                <input
                                                    placeholder="PAN / Tax ID"
                                                    value={editDraft.kyc_pan_or_id}
                                                    onChange={(e) =>
                                                        setEditDraft((prev) => ({
                                                            ...prev,
                                                            kyc_pan_or_id: e.target.value,
                                                        }))
                                                    }
                                                    className="w-full bg-[#0e1016] border border-white/[0.1] rounded-xl px-3 py-2 text-xs font-mono uppercase text-white"
                                                />
                                                <input
                                                    placeholder="Bank Account Number"
                                                    value={editDraft.bank_account_number}
                                                    onChange={(e) =>
                                                        setEditDraft((prev) => ({
                                                            ...prev,
                                                            bank_account_number: e.target.value,
                                                        }))
                                                    }
                                                    className="w-full bg-[#0e1016] border border-white/[0.1] rounded-xl px-3 py-2 text-xs font-mono text-white"
                                                />
                                                <input
                                                    placeholder="IFSC Code"
                                                    value={editDraft.ifsc_code}
                                                    onChange={(e) =>
                                                        setEditDraft((prev) => ({
                                                            ...prev,
                                                            ifsc_code: e.target.value,
                                                        }))
                                                    }
                                                    className="w-full bg-[#0e1016] border border-white/[0.1] rounded-xl px-3 py-2 text-xs font-mono uppercase text-white"
                                                />
                                                <input
                                                    placeholder="Bank Branch"
                                                    value={editDraft.bank_branch}
                                                    onChange={(e) =>
                                                        setEditDraft((prev) => ({
                                                            ...prev,
                                                            bank_branch: e.target.value,
                                                        }))
                                                    }
                                                    className="w-full bg-[#0e1016] border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-white"
                                                />
                                                <input
                                                    placeholder="Residential / KYC Address"
                                                    value={editDraft.kyc_address}
                                                    onChange={(e) =>
                                                        setEditDraft((prev) => ({
                                                            ...prev,
                                                            kyc_address: e.target.value,
                                                        }))
                                                    }
                                                    className="w-full sm:col-span-2 bg-[#0e1016] border border-white/[0.1] rounded-xl px-3 py-2 text-xs text-white"
                                                />
                                            </div>

                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                                                <div className="flex flex-wrap items-center gap-4 text-xs text-[#d6d9e4]">
                                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                                        <input
                                                            type="checkbox"
                                                            checked={editDraft.active}
                                                            onChange={(e) =>
                                                                setEditDraft((prev) => ({ ...prev, active: e.target.checked }))
                                                            }
                                                        />
                                                        Active
                                                    </label>
                                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                                        <input
                                                            type="checkbox"
                                                            checked={editDraft.nda_signed}
                                                            onChange={(e) =>
                                                                setEditDraft((prev) => ({ ...prev, nda_signed: e.target.checked }))
                                                            }
                                                        />
                                                        NDA Signed
                                                    </label>
                                                    <label className="flex items-center gap-1.5 cursor-pointer">
                                                        <input
                                                            type="checkbox"
                                                            checked={editDraft.kyc_verified}
                                                            onChange={(e) =>
                                                                setEditDraft((prev) => ({ ...prev, kyc_verified: e.target.checked }))
                                                            }
                                                        />
                                                        KYC Verified
                                                    </label>
                                                </div>

                                                <div className="flex items-center justify-end gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => setEditingUsername(null)}
                                                        className="px-3 py-1.5 rounded-xl bg-[#2a2e42] hover:bg-[#343952] text-xs text-[#c5c9d6] cursor-pointer"
                                                    >
                                                        Cancel
                                                    </button>
                                                    <button
                                                        type="submit"
                                                        className="px-3.5 py-1.5 rounded-xl bg-[#2563eb] hover:bg-blue-500 text-xs font-semibold text-white cursor-pointer"
                                                    >
                                                        Save Changes
                                                    </button>
                                                </div>
                                            </div>
                                        </form>
                                    ) : isResetting ? (
                                        <form
                                            onSubmit={(e) => handleResetPassword(e, row.username)}
                                            className="flex flex-wrap items-center justify-between gap-2.5"
                                        >
                                            <span className="text-xs text-white">
                                                New temp password for <strong className="font-mono">@{row.username}</strong>:
                                            </span>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    required
                                                    minLength={6}
                                                    placeholder="Temporary password"
                                                    value={tempResetPassword}
                                                    onChange={(e) => setTempResetPassword(e.target.value)}
                                                    className="bg-[#0e1016] border border-white/[0.1] rounded-xl px-3 py-1.5 text-xs font-mono text-white"
                                                />
                                                <button
                                                    type="submit"
                                                    className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white cursor-pointer"
                                                >
                                                    Reset
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setResettingUser(null);
                                                        setTempResetPassword('');
                                                    }}
                                                    className="px-3 py-1.5 rounded-xl bg-[#2a2e42] text-xs text-[#c5c9d6] cursor-pointer"
                                                >
                                                    Cancel
                                                </button>
                                            </div>
                                        </form>
                                    ) : (
                                        <>
                                            <div
                                                role="button"
                                                tabIndex={0}
                                                aria-expanded={isExpanded}
                                                onClick={() => toggleExpandRow(row.username)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter' || e.key === ' ') {
                                                        e.preventDefault();
                                                        toggleExpandRow(row.username);
                                                    }
                                                }}
                                                className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 cursor-pointer select-none"
                                            >
                                                <div className="min-w-0 space-y-1">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="text-sm font-semibold text-white">{row.full_name}</span>
                                                        <span className="text-xs text-[#8e92a4]">@{row.username}</span>
                                                        <span className="text-xs font-mono text-emerald-400">
                                                            {row.upi_id || 'No UPI yet'}
                                                        </span>
                                                        {row.nda_version && (
                                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-blue-500/15 text-blue-300 border border-blue-500/25">
                                                                NDA {row.nda_version}
                                                            </span>
                                                        )}
                                                        {row.must_change_password && (
                                                            <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-500/15 text-amber-300">
                                                                Pending First Reset
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="text-[11px] font-mono text-[#8e92a4] truncate">
                                                        ID #{row.id}
                                                        {row.phone ? ` · ${row.phone}` : ''}
                                                        {row.kyc_pan_or_id ? ` · PAN: ${row.kyc_pan_or_id}` : ''}
                                                        {row.nda_accepted_at ? ` · Signed ${row.nda_accepted_at}` : ''}
                                                    </div>
                                                </div>

                                                <div
                                                    onClick={(e) => e.stopPropagation()}
                                                    className="flex flex-wrap items-center gap-1.5 shrink-0"
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() => handleQuickComplianceToggle(row, 'active')}
                                                        className={`px-3 py-1 rounded-full text-[11px] font-medium cursor-pointer ${row.active
                                                            ? 'bg-emerald-500/15 text-emerald-300'
                                                            : 'bg-[#2a2e42] text-[#8e92a4]'
                                                            }`}
                                                    >
                                                        {row.active ? 'Active' : 'Inactive'}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleQuickComplianceToggle(row, 'nda_signed')}
                                                        className={`px-3 py-1 rounded-full text-[11px] font-medium cursor-pointer ${row.nda_signed
                                                            ? 'bg-blue-500/20 text-blue-300'
                                                            : 'bg-rose-500/15 text-rose-300'
                                                            }`}
                                                    >
                                                        NDA {row.nda_signed ? '✓' : '×'}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleQuickComplianceToggle(row, 'kyc_verified')}
                                                        className={`px-3 py-1 rounded-full text-[11px] font-medium cursor-pointer ${row.kyc_verified
                                                            ? 'bg-emerald-500/15 text-emerald-300'
                                                            : 'bg-rose-500/15 text-rose-300'
                                                            }`}
                                                    >
                                                        KYC {row.kyc_verified ? '✓' : '×'}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleExpandRow(row.username)}
                                                        className="px-2.5 py-1 rounded-full bg-[#252836] hover:bg-[#313547] text-[11px] font-medium text-[#d6d9e4] inline-flex items-center gap-1 cursor-pointer"
                                                    >
                                                        <ShieldCheck className="w-3 h-3 text-emerald-400" />
                                                        <span>Details</span>
                                                        {isExpanded ? (
                                                            <ChevronUp className="w-3 h-3" />
                                                        ) : (
                                                            <ChevronDown className="w-3 h-3" />
                                                        )}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setResettingUser(row.username);
                                                            setTempResetPassword('');
                                                        }}
                                                        className="px-2.5 py-1 rounded-full bg-[#252836] hover:bg-[#313547] text-[11px] font-medium text-amber-200 inline-flex items-center gap-1 cursor-pointer"
                                                    >
                                                        <KeyRound className="w-3 h-3" /> Reset PW
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => startEditingAnnotator(row)}
                                                        className="px-3 py-1 rounded-full bg-[#252836] hover:bg-[#313547] text-[11px] font-medium text-white cursor-pointer"
                                                    >
                                                        Edit
                                                    </button>
                                                    {canManageAnnotators && (
                                                        <button
                                                            type="button"
                                                            title={`Delete @${row.username}`}
                                                            onClick={() => requestDeleteAnnotator(row)}
                                                            className="px-2.5 py-1 rounded-full bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/20 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                                        >
                                                            <Trash2 className="w-3 h-3" /> Delete
                                                        </button>
                                                    )}
                                                </div>
                                            </div>

                                            {isExpanded && (
                                                <div className="bg-[#12141c] border border-white/[0.06] rounded-2xl p-4 text-[11px] space-y-3">
                                                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
                                                        <span className="font-semibold text-white inline-flex items-center gap-1.5">
                                                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                                            Full KYC, Bank Payout &amp; NDA Record
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => downloadAnnotatorNdaProof(row)}
                                                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 font-medium cursor-pointer"
                                                        >
                                                            <Download className="w-3 h-3" />
                                                            <span>Download NDA Record</span>
                                                        </button>
                                                    </div>

                                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-[#a6aab8] font-mono">
                                                        <div>
                                                            Full Name: <span className="text-white">{row.full_name || '—'}</span>
                                                        </div>
                                                        <div>
                                                            Email: <span className="text-white">{row.email || '—'}</span>
                                                        </div>
                                                        <div>
                                                            Phone: <span className="text-white">{row.phone || '—'}</span>
                                                        </div>
                                                        <div>
                                                            PAN / Tax ID: <span className="text-white">{row.kyc_pan_or_id || '—'}</span>
                                                        </div>
                                                        <div>
                                                            KYC Status: <span className={row.kyc_verified ? 'text-emerald-300' : 'text-rose-300'}>{row.kyc_verified ? 'Verified' : 'Unverified'}</span>
                                                        </div>
                                                        <div>
                                                            Guidelines: <span className="text-white">{row.guidelines_accepted ? 'Accepted' : 'Pending'}</span>
                                                        </div>
                                                        <div className="sm:col-span-2 lg:col-span-3">
                                                            Residential Address: <span className="text-white">{row.kyc_address || '—'}</span>
                                                        </div>
                                                        <div>
                                                            Bank Account #: <span className="text-white">{row.bank_account_number || (row.bank_account_last4 ? `••••${row.bank_account_last4}` : '—')}</span>
                                                        </div>
                                                        <div>
                                                            IFSC Code: <span className="text-white">{row.ifsc_code || '—'}</span>
                                                        </div>
                                                        <div>
                                                            Branch Name: <span className="text-white">{row.bank_branch || '—'}</span>
                                                        </div>
                                                        <div>
                                                            UPI ID: <span className="text-emerald-300">{row.upi_id || '—'}</span>
                                                        </div>
                                                        <div>
                                                            NDA Signed: <span className={row.nda_signed ? 'text-blue-300' : 'text-rose-300'}>{row.nda_signed ? 'Yes' : 'No'}</span>
                                                        </div>
                                                        <div>
                                                            NDA Version: <span className="text-white">{row.nda_version || '—'}</span>
                                                        </div>
                                                        <div>
                                                            NDA Signature: <span className="text-white">{row.nda_signature_name || '—'}</span>
                                                        </div>
                                                        <div>
                                                            NDA Accepted At: <span className="text-white">{row.nda_accepted_at || '—'}</span>
                                                        </div>
                                                        <div>
                                                            Client IP: <span className="text-white">{row.nda_ip_address || '—'}</span>
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                        </>
                                    )}
                                </li>
                            );
                        })}

                        {filteredAnnotators.length === 0 && (
                            <li className="p-6 text-center text-xs text-[#8e92a4]">
                                No matching annotators found.
                            </li>
                        )}
                    </ul>
                </div>
            </div>
        </>
    );
}
