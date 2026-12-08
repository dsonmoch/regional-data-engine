import { useState } from 'react';
import { ArrowRightLeft, Briefcase, Eye, EyeOff, Headphones, Lock, Server, User } from 'lucide-react';
import { apiRequest, getApiConfig, setAuthSession } from '../api/client';

export default function PortalLogin({ mode = 'ops', mismatchMessage = '', onSwitchPortal, onLoginSuccess }) {
    const isStudio = mode === 'studio';
    const initial = getApiConfig();

    const [baseUrl, setBaseUrl] = useState(initial.baseUrl);
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [showServer, setShowServer] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState(mismatchMessage);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setSubmitting(true);
        try {
            const cleanUrl = baseUrl.trim();
            setAuthSession({ baseUrl: cleanUrl, token: '', user: null });
            const res = await apiRequest('/auth/login', {
                method: 'POST',
                body: { username: username.trim().toLowerCase(), password },
            });
            if (!res?.access_token || !res?.user) {
                throw new Error('Invalid login response from server.');
            }
            setAuthSession({
                baseUrl: cleanUrl,
                token: res.access_token,
                user: res.user,
            });
            onLoginSuccess(res.user);
        } catch (err) {
            setError(err.message || 'Sign in failed');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div
            className={
                isStudio
                    ? 'min-h-screen bg-[#f4f7f5] text-slate-900 flex items-center justify-center px-4 py-10'
                    : 'min-h-screen bg-[#0c0d12] text-[#f4f5f7] flex items-center justify-center px-4 py-10'
            }
        >
            <div
                className={
                    isStudio
                        ? 'w-full max-w-md bg-white border border-emerald-900/10 rounded-3xl p-7 shadow-xl shadow-emerald-950/5 space-y-6'
                        : 'w-full max-w-md bg-[#161821] border border-white/[0.08] rounded-[28px] p-7 shadow-2xl space-y-6'
                }
            >
                <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div
                            className={
                                isStudio
                                    ? 'w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-sm'
                                    : 'w-11 h-11 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-950/40'
                            }
                        >
                            {isStudio ? <Headphones className="w-5 h-5" /> : <Briefcase className="w-5 h-5" />}
                        </div>
                        <div>
                            <h1 className="text-lg font-bold tracking-tight">
                                {isStudio ? 'Annotator Studio' : 'Internal Ops Console'}
                            </h1>
                            <p className={isStudio ? 'text-xs text-slate-500' : 'text-xs text-[#8e92a4]'}>
                                {isStudio
                                    ? 'Labeling workbench, earnings & payout profile'
                                    : 'Restricted to Owner & Operations Admins'}
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={onSwitchPortal}
                        className={
                            isStudio
                                ? 'inline-flex items-center gap-1.5 text-[11px] font-medium px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer'
                                : 'inline-flex items-center gap-1.5 text-[11px] font-medium px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-[#c5c9d6] cursor-pointer'
                        }
                    >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        {isStudio ? 'Ops Login' : 'Annotator Studio'}
                    </button>
                </div>

                {(error || mismatchMessage) && (
                    <div
                        className={
                            isStudio
                                ? 'bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-2xl px-4 py-3'
                                : 'bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs rounded-2xl px-4 py-3'
                        }
                    >
                        {error || mismatchMessage}
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                        <label className={isStudio ? 'text-xs font-medium text-slate-700' : 'text-xs text-[#8e92a4]'}>
                            Username
                        </label>
                        <div className="relative flex items-center">
                            <User className="w-4 h-4 text-slate-400 left-3.5 absolute" />
                            <input
                                required
                                autoFocus
                                autoComplete="username"
                                placeholder={isStudio ? 'e.g. ann_ritu' : 'e.g. owner or ops_lead'}
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                className={
                                    isStudio
                                        ? 'w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-emerald-600'
                                        : 'w-full bg-[#0e1016] border border-white/[0.08] rounded-xl pl-10 pr-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-indigo-500'
                                }
                            />
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <label className={isStudio ? 'text-xs font-medium text-slate-700' : 'text-xs text-[#8e92a4]'}>
                            Password
                        </label>
                        <div className="relative flex items-center">
                            <Lock className="w-4 h-4 text-slate-400 left-3.5 absolute" />
                            <input
                                required
                                type={showPassword ? 'text' : 'password'}
                                autoComplete="current-password"
                                placeholder="••••••••"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                className={
                                    isStudio
                                        ? 'w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-10 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-emerald-600'
                                        : 'w-full bg-[#0e1016] border border-white/[0.08] rounded-xl pl-10 pr-10 py-2.5 text-xs text-white focus:outline-none focus:border-indigo-500'
                                }
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword((v) => !v)}
                                className="right-3 absolute text-slate-400 hover:text-emerald-600 cursor-pointer"
                                aria-label="Toggle password visibility"
                            >
                                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                        </div>
                    </div>

                    <div>
                        <button
                            type="button"
                            onClick={() => setShowServer((v) => !v)}
                            className="text-[11px] text-slate-400 hover:underline cursor-pointer"
                        >
                            {showServer ? 'Hide API server URL' : 'API server URL'}
                        </button>
                        {showServer && (
                            <div className="mt-2 relative flex items-center">
                                <Server className="w-4 h-4 text-slate-400 left-3.5 absolute" />
                                <input
                                    required
                                    value={baseUrl}
                                    onChange={(e) => setBaseUrl(e.target.value)}
                                    className={
                                        isStudio
                                            ? 'w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3.5 py-2 text-xs font-mono text-slate-700'
                                            : 'w-full bg-[#0e1016] border border-white/[0.08] rounded-xl pl-10 pr-3.5 py-2 text-xs font-mono text-[#c5c9d6]'
                                    }
                                />
                            </div>
                        )}
                    </div>

                    <button
                        type="submit"
                        disabled={submitting}
                        className={
                            isStudio
                                ? 'w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl text-xs cursor-pointer transition'
                                : 'w-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl text-xs cursor-pointer transition'
                        }
                    >
                        {submitting ? 'Signing in...' : 'Sign In'}
                    </button>
                </form>
            </div>
        </div>
    );
}