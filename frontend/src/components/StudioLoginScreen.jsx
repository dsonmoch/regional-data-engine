import { useState } from 'react';
import { Headphones, Lock, Server, User } from 'lucide-react';
import { apiRequest, getApiConfig, setAuthSession } from '../api/client';

export default function StudioLoginScreen({ onLoginSuccess, onBackToOps }) {
    const initial = getApiConfig();
    const [baseUrl, setBaseUrl] = useState(initial.baseUrl);
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setSubmitting(true);
        try {
            const cleanUrl = baseUrl.trim();
            setAuthSession({ baseUrl: cleanUrl, token: '', user: null });
            const res = await apiRequest('/auth/login', {
                method: 'POST',
                body: { username: username.trim(), password },
            });

            if (res.user?.role !== 'annotator') {
                clearAuthSessionLikeReject();
                setError('This login screen is for Annotator Studio accounts only. Use the Internal Ops login for staff.');
                return;
            }

            setAuthSession({
                baseUrl: cleanUrl,
                token: res.access_token,
                user: res.user,
            });
            onLoginSuccess(res.user);
        } catch (err) {
            setError(err.message || 'Invalid annotator credentials');
        } finally {
            setSubmitting(false);
        }
    };

    function clearAuthSessionLikeReject() {
        setAuthSession({ baseUrl: baseUrl.trim(), token: '', user: null });
    }

    return (
        <div className="min-h-screen bg-[#faf7f2] text-[#1c1917] flex items-center justify-center px-4">
            <div className="w-full max-w-md bg-white border border-stone-200 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-sm">
                        <Headphones className="w-5 h-5" />
                    </div>
                    <div>
                        <h1 className="text-xl font-semibold text-stone-900">Annotator Studio</h1>
                        <p className="text-xs text-stone-500">Sign in to your worker workspace &amp; task queue</p>
                    </div>
                </div>

                {error && (
                    <div className="bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-2xl px-4 py-3">
                        {error}
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                        <label className="text-xs font-medium text-stone-700">Annotator Username</label>
                        <div className="relative flex items-center">
                            <User className="w-4 h-4 text-stone-400 left-3.5 absolute" />
                            <input
                                required
                                autoFocus
                                placeholder="ann_ritu"
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                className="w-full bg-stone-50 border border-stone-200 rounded-xl pl-10 pr-3.5 py-2.5 text-xs text-stone-900 focus:outline-none focus:border-emerald-600"
                            />
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <label className="text-xs font-medium text-stone-700">Password</label>
                        <div className="relative flex items-center">
                            <Lock className="w-4 h-4 text-stone-400 left-3.5 absolute" />
                            <input
                                required
                                type="password"
                                placeholder="••••••••"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                className="w-full bg-stone-50 border border-stone-200 rounded-xl pl-10 pr-3.5 py-2.5 text-xs text-stone-900 focus:outline-none focus:border-emerald-600"
                            />
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <label className="text-xs font-medium text-stone-700">Backend API URL</label>
                        <div className="relative flex items-center">
                            <Server className="w-4 h-4 text-stone-400 left-3.5 absolute" />
                            <input
                                required
                                value={baseUrl}
                                onChange={(e) => setBaseUrl(e.target.value)}
                                className="w-full bg-stone-50 border border-stone-200 rounded-xl pl-10 pr-3.5 py-2.5 text-xs font-mono text-stone-600 focus:outline-none focus:border-emerald-600"
                            />
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={submitting}
                        className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl text-xs cursor-pointer transition"
                    >
                        {submitting ? 'Signing in...' : 'Enter Annotator Studio'}
                    </button>
                </form>

                <div className="pt-2 border-t border-stone-100 flex items-center justify-between text-[11px] text-stone-500">
                    <span>First time here? Use your issued temp password.</span>
                    <button
                        type="button"
                        onClick={onBackToOps}
                        className="text-stone-700 hover:text-stone-900 underline cursor-pointer"
                    >
                        Staff Login
                    </button>
                </div>
            </div>
        </div>
    );
}