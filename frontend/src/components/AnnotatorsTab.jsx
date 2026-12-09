import { useCallback, useMemo, useState } from 'react';
import { KeyRound, Search, Trash2 } from 'lucide-react';
import { apiRequest } from '../api/client';
import ConfirmModal from './ConfirmModal';

export default function AnnotatorsTab({
    canManageAnnotators = true,
    annotators,
    onRefreshAnnotators,
    onRefreshUsers,
    notify,
}) {
    const [searchQuery, setSearchQuery] = useState('');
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
                (a.upi_id || '').toLowerCase().includes(q) ||
                (a.phone || '').toLowerCase().includes(q) ||
                String(a.id || '').includes(q)
        );
    }, [annotators, searchQuery]);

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

    const requestDeleteUserAccount = (targetUser) => {
        setConfirmState({
            open: true,
            title: `Delete User @${targetUser.username}?`,
            message: `Permanently delete user @${targetUser.username} (${targetUser.role})?`,
            confirmLabel: 'Delete User',
            loading: false,
            onConfirm: async () => {
                setConfirmState((prev) => ({ ...prev, loading: true }));
                try {
                    await apiRequest(`/auth/users/${encodeURIComponent(targetUser.username)}`, {
                        method: 'DELETE',
                    });
                    notify('success', `Deleted user @${targetUser.username}.`);
                    if (typeof onRefreshUsers === 'function') {
                        await onRefreshUsers();
                    }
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
                            Annotators sign in at <span className="font-mono text-emerald-400">/studio</span> and set a permanent password on first login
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
                        <h2 className="text-base font-medium text-white">
                            Annotator Directory ({filteredAnnotators.length})
                        </h2>
                        <div className="relative flex items-center w-full sm:w-64">
                            <Search className="w-3.5 h-3.5 text-[#8e92a4] left-3 absolute" />
                            <input
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Filter by name, UPI, ID..."
                                className="w-full bg-[#0e1016] border border-white/[0.08] rounded-full pl-8 pr-4 py-2 text-xs text-white"
                            />
                        </div>
                    </div>

                    <ul className="divide-y divide-white/[0.06] rounded-2xl bg-[#1e212e] overflow-hidden">
                        {filteredAnnotators.map((row) => {
                            const isEditing = editingUsername === row.username;
                            const isResetting = resettingUser === row.username;
                            return (
                                <li key={row.id || row.username} className="p-4 transition hover:bg-[#232736]">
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
                                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                                            <div className="min-w-0 space-y-1">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="text-sm font-semibold text-white">{row.full_name}</span>
                                                    <span className="text-xs text-[#8e92a4]">@{row.username}</span>
                                                    <span className="text-xs font-mono text-emerald-400">
                                                        {row.upi_id || 'No UPI yet'}
                                                    </span>
                                                    {row.must_change_password && (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-500/15 text-amber-300">
                                                            Pending First Reset
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-[11px] font-mono text-[#8e92a4] truncate">
                                                    ID #{row.id}
                                                    {row.phone ? ` · ${row.phone}` : ''}
                                                </div>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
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