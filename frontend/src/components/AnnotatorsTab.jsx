import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { apiRequest } from '../api/client';

export default function AnnotatorsTab({ annotators, onRefreshAnnotators, notify }) {
    const [searchQuery, setSearchQuery] = useState('');
    const [provisionInArgilla, setProvisionInArgilla] = useState(true);
    const [annForm, setAnnForm] = useState({
        argilla_user_id: '',
        username: '',
        password: '',
        full_name: '',
        upi_id: '',
        workspace_name: 'assam_intent_p3',
        active: true,
        nda_signed: true,
        kyc_verified: true,
    });

    const [editingUserId, setEditingUserId] = useState(null);
    const [editDraft, setEditDraft] = useState({
        full_name: '',
        upi_id: '',
        active: true,
        nda_signed: false,
        kyc_verified: false,
    });

    const filteredAnnotators = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return annotators;
        return annotators.filter(
            (a) =>
                (a.full_name || '').toLowerCase().includes(q) ||
                (a.username || '').toLowerCase().includes(q) ||
                (a.upi_id || '').toLowerCase().includes(q) ||
                (a.argilla_user_id || '').toLowerCase().includes(q)
        );
    }, [annotators, searchQuery]);

    const handleSaveNewAnnotator = async (e) => {
        e.preventDefault();
        try {
            if (provisionInArgilla) {
                const res = await apiRequest('/argilla/users', {
                    method: 'POST',
                    body: {
                        username: annForm.username.trim(),
                        password: annForm.password,
                        full_name: annForm.full_name.trim(),
                        upi_id: annForm.upi_id.trim(),
                        workspace_name: annForm.workspace_name.trim() || null,
                        active: annForm.active,
                        nda_signed: annForm.nda_signed,
                        kyc_verified: annForm.kyc_verified,
                    },
                });
                notify(
                    'success',
                    `${res.created_in_argilla ? 'Created in Argilla & registered' : 'Linked existing Argilla user'} @${annForm.username} (UUID: ${res.argilla_user_id.slice(0, 8)}…).`
                );
            } else {
                const res = await apiRequest('/annotators', {
                    method: 'POST',
                    body: {
                        argilla_user_id: annForm.argilla_user_id.trim(),
                        username: annForm.username.trim(),
                        full_name: annForm.full_name.trim(),
                        upi_id: annForm.upi_id.trim(),
                        active: annForm.active,
                        nda_signed: annForm.nda_signed,
                        kyc_verified: annForm.kyc_verified,
                    },
                });
                notify('success', `Saved annotator ${res.annotator?.username || annForm.username}.`);
            }

            setAnnForm({
                argilla_user_id: '',
                username: '',
                password: '',
                full_name: '',
                upi_id: '',
                workspace_name: 'assam_intent_p3',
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
        try {
            await apiRequest('/annotators', {
                method: 'POST',
                body: {
                    argilla_user_id: row.argilla_user_id,
                    username: row.username,
                    full_name: row.full_name,
                    upi_id: row.upi_id,
                    active: field === 'active' ? !row.active : Boolean(row.active),
                    nda_signed: field === 'nda_signed' ? !row.nda_signed : Boolean(row.nda_signed),
                    kyc_verified:
                        field === 'kyc_verified' ? !row.kyc_verified : Boolean(row.kyc_verified),
                },
            });
            notify('success', `Updated ${field} for ${row.username}.`);
            await onRefreshAnnotators();
        } catch (err) {
            notify('error', err.message);
        }
    };

    const startEditingAnnotator = (row) => {
        setEditingUserId(row.argilla_user_id);
        setEditDraft({
            full_name: row.full_name || '',
            upi_id: row.upi_id || '',
            active: Boolean(row.active),
            nda_signed: Boolean(row.nda_signed),
            kyc_verified: Boolean(row.kyc_verified),
        });
    };

    const handleSaveListEdit = async (e, row) => {
        e.preventDefault();
        try {
            await apiRequest('/annotators', {
                method: 'POST',
                body: {
                    argilla_user_id: row.argilla_user_id,
                    username: row.username,
                    full_name: editDraft.full_name.trim(),
                    upi_id: editDraft.upi_id.trim(),
                    active: editDraft.active,
                    nda_signed: editDraft.nda_signed,
                    kyc_verified: editDraft.kyc_verified,
                },
            });
            notify('success', `Updated ${row.username} (${row.argilla_user_id.slice(0, 8)}…).`);
            setEditingUserId(null);
            await onRefreshAnnotators();
        } catch (err) {
            notify('error', err.message);
        }
    };

    return (
        <div className="space-y-5">
            <form
                onSubmit={handleSaveNewAnnotator}
                className="bg-[#161821] border border-white/[0.06] rounded-[24px] sm:rounded-[26px] p-4 sm:p-5 space-y-4"
            >
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-medium text-white">Onboard Annotator</h2>
                    <div className="flex items-center gap-1 bg-[#0e1016] border border-white/[0.06] rounded-full p-1 text-xs">
                        <button
                            type="button"
                            onClick={() => setProvisionInArgilla(true)}
                            className={`px-3 py-1 rounded-full cursor-pointer transition ${provisionInArgilla ? 'bg-[#2563eb] text-white font-medium' : 'text-[#8e92a4]'
                                }`}
                        >
                            Create in Argilla + Ops
                        </button>
                        <button
                            type="button"
                            onClick={() => setProvisionInArgilla(false)}
                            className={`px-3 py-1 rounded-full cursor-pointer transition ${!provisionInArgilla ? 'bg-[#2563eb] text-white font-medium' : 'text-[#8e92a4]'
                                }`}
                        >
                            Existing UUID Only
                        </button>
                    </div>
                </div>

                <div
                    className={`grid grid-cols-1 sm:grid-cols-2 ${provisionInArgilla ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
                        } gap-2.5`}
                >
                    {provisionInArgilla ? (
                        <input
                            required
                            type="password"
                            minLength={8}
                            placeholder="Argilla Password (min 8 chars)"
                            value={annForm.password}
                            onChange={(e) => setAnnForm({ ...annForm, password: e.target.value })}
                            className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                        />
                    ) : (
                        <input
                            required
                            placeholder="Argilla User UUID"
                            value={annForm.argilla_user_id}
                            onChange={(e) => setAnnForm({ ...annForm, argilla_user_id: e.target.value })}
                            className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs font-mono text-white"
                        />
                    )}

                    <input
                        required
                        placeholder="Username (e.g. annotator_3)"
                        value={annForm.username}
                        onChange={(e) => setAnnForm({ ...annForm, username: e.target.value })}
                        className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                    />
                    <input
                        required
                        placeholder="Full Name"
                        value={annForm.full_name}
                        onChange={(e) => setAnnForm({ ...annForm, full_name: e.target.value })}
                        className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                    />
                    <input
                        required
                        placeholder="UPI ID (e.g. name@okaxis)"
                        value={annForm.upi_id}
                        onChange={(e) => setAnnForm({ ...annForm, upi_id: e.target.value })}
                        className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                    />
                    {provisionInArgilla && (
                        <input
                            placeholder="Workspace (e.g. assam_intent_p3)"
                            value={annForm.workspace_name}
                            onChange={(e) => setAnnForm({ ...annForm, workspace_name: e.target.value })}
                            className="bg-[#0e1016] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-white"
                        />
                    )}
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
                        {provisionInArgilla ? 'Create & Register' : 'Save Annotator'}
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
                            placeholder="Filter by name, UPI, UUID..."
                            className="w-full bg-[#0e1016] border border-white/[0.08] rounded-full pl-8 pr-4 py-2 text-xs text-white"
                        />
                    </div>
                </div>

                <ul className="divide-y divide-white/[0.06] rounded-2xl bg-[#1e212e] overflow-hidden">
                    {filteredAnnotators.map((row) => {
                        const isEditing = editingUserId === row.argilla_user_id;
                        return (
                            <li key={row.argilla_user_id} className="p-4 transition hover:bg-[#232736]">
                                {isEditing ? (
                                    <form onSubmit={(e) => handleSaveListEdit(e, row)} className="space-y-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="text-xs font-semibold text-blue-300">
                                                @{row.username}
                                            </span>
                                            <span className="text-[11px] font-mono text-[#8e92a4]">
                                                {row.argilla_user_id}
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
                                                required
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
                                                    onClick={() => setEditingUserId(null)}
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
                                ) : (
                                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                                        <div className="min-w-0 space-y-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-sm font-semibold text-white">{row.full_name}</span>
                                                <span className="text-xs text-[#8e92a4]">@{row.username}</span>
                                                <span className="text-xs font-mono text-emerald-400">{row.upi_id}</span>
                                            </div>
                                            <div className="text-[11px] font-mono text-[#8e92a4] truncate">
                                                {row.argilla_user_id}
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
                                                onClick={() => startEditingAnnotator(row)}
                                                className="px-3 py-1 rounded-full bg-[#252836] hover:bg-[#313547] text-[11px] font-medium text-white cursor-pointer"
                                            >
                                                Edit
                                            </button>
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
    );
}