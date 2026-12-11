import { useState } from 'react';
import { KeyRound, ShieldCheck, UserCog } from 'lucide-react';
import { apiRequest } from '../api/client';

export default function ProfileTab({ currentUser, onUserUpdated, showToast, notify }) {
    const emitToast = showToast || notify || (() => { });

    const [fullName, setFullName] = useState(currentUser?.full_name || '');
    const [phone, setPhone] = useState(currentUser?.phone || '');
    const [upiId, setUpiId] = useState(currentUser?.upi_id || '');
    const [bankAccountNumber, setBankAccountNumber] = useState(
        currentUser?.bank_account_number || ''
    );
    const [ifscCode, setIfscCode] = useState(currentUser?.ifsc_code || '');
    const [bankBranch, setBankBranch] = useState(currentUser?.bank_branch || '');
    const [savingProfile, setSavingProfile] = useState(false);

    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [savingPassword, setSavingPassword] = useState(false);

    const handleSaveProfile = async (e) => {
        e.preventDefault();
        setSavingProfile(true);
        try {
            const cleanAccount = bankAccountNumber.trim();
            const res = await apiRequest('/worker/profile', {
                method: 'PUT',
                body: {
                    full_name: fullName.trim(),
                    phone: phone.trim(),
                    upi_id: upiId.trim(),
                    bank_account_number: cleanAccount,
                    bank_account_last4: cleanAccount.slice(-4),
                    ifsc_code: ifscCode.trim().toUpperCase(),
                    bank_branch: bankBranch.trim(),
                },
            });
            if (res?.user) onUserUpdated?.(res.user);
            emitToast('success', 'Profile and bank/UPI payout details saved.');
        } catch (err) {
            emitToast('error', err.message);
        } finally {
            setSavingProfile(false);
        }
    };

    const handleChangePassword = async (e) => {
        e.preventDefault();
        if (newPassword !== confirmPassword) {
            emitToast('error', 'New passwords do not match.');
            return;
        }
        setSavingPassword(true);
        try {
            const res = await apiRequest('/worker/change-password', {
                method: 'POST',
                body: {
                    current_password: currentPassword,
                    new_password: newPassword,
                },
            });
            if (res?.user) onUserUpdated?.(res.user);
            setCurrentPassword('');
            setNewPassword('');
            setConfirmPassword('');
            emitToast('success', 'Password updated successfully.');
        } catch (err) {
            emitToast('error', err.message);
        } finally {
            setSavingPassword(false);
        }
    };

    return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <form
                onSubmit={handleSaveProfile}
                className="bg-white rounded-3xl p-6 border border-slate-200/80 space-y-4"
            >
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                        <UserCog className="w-4 h-4 text-emerald-600" />
                        <span>Personal &amp; Payment Details</span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {currentUser?.kyc_verified ? 'KYC Verified' : 'Standard'}
                    </span>
                </div>

                <div className="space-y-1">
                    <label className="text-xs text-slate-600">Full Name</label>
                    <input
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                    />
                </div>

                <div className="space-y-1">
                    <label className="text-xs text-slate-600">Phone Number</label>
                    <input
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+91 98XXXXXXXX"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                    />
                </div>

                <div className="space-y-1">
                    <label className="text-xs text-slate-600">UPI ID (for payouts)</label>
                    <input
                        value={upiId}
                        onChange={(e) => setUpiId(e.target.value)}
                        placeholder="yourname@okaxis"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-mono"
                    />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                        <label className="text-xs text-slate-600">Bank Account Number</label>
                        <input
                            required
                            value={bankAccountNumber}
                            onChange={(e) => setBankAccountNumber(e.target.value)}
                            placeholder="Full bank account number"
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-mono"
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="text-xs text-slate-600">IFSC Code</label>
                        <input
                            required
                            value={ifscCode}
                            onChange={(e) => setIfscCode(e.target.value)}
                            placeholder="SBIN000XXXX"
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-mono uppercase"
                        />
                    </div>
                </div>

                <div className="space-y-1">
                    <label className="text-xs text-slate-600">Branch Name</label>
                    <input
                        required
                        value={bankBranch}
                        onChange={(e) => setBankBranch(e.target.value)}
                        placeholder="Bank branch name"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                    />
                </div>

                {(currentUser?.kyc_pan_or_id || currentUser?.kyc_address || currentUser?.nda_version) && (
                    <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 text-[11px] text-slate-600 space-y-1 font-mono">
                        {currentUser?.kyc_pan_or_id && (
                            <div>PAN / Tax ID: <span className="text-slate-900">{currentUser.kyc_pan_or_id}</span></div>
                        )}
                        {currentUser?.nda_version && (
                            <div>NDA Signed: <span className="text-slate-900">{currentUser.nda_version}</span></div>
                        )}
                        {currentUser?.kyc_address && (
                            <div>Address: <span className="text-slate-900">{currentUser.kyc_address}</span></div>
                        )}
                    </div>
                )}

                <button
                    type="submit"
                    disabled={savingProfile}
                    className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                >
                    {savingProfile ? 'Saving...' : 'Save Profile & Payment Details'}
                </button>
            </form>

            <form
                onSubmit={handleChangePassword}
                className="bg-white rounded-3xl p-6 border border-slate-200/80 space-y-4 h-fit"
            >
                <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                    <KeyRound className="w-4 h-4 text-emerald-600" />
                    <span>Change Password</span>
                </div>
                <p className="text-xs text-slate-500">
                    Update your password anytime. Use at least 8 characters.
                </p>
                <input
                    required
                    type="password"
                    placeholder="Current password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                />
                <input
                    required
                    type="password"
                    minLength={8}
                    placeholder="New password (8+ chars)"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                />
                <input
                    required
                    type="password"
                    minLength={8}
                    placeholder="Confirm new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                />
                <button
                    type="submit"
                    disabled={savingPassword}
                    className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white cursor-pointer"
                >
                    {savingPassword ? 'Updating...' : 'Update Password'}
                </button>
            </form>
        </div>
    );
}