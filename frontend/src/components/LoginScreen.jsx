import { useState } from 'react';
import { Lock, Server, Sparkles, User } from 'lucide-react';
import { apiRequest, getApiConfig, setAuthSession } from '../api/client';

export default function LoginScreen({ onLoginSuccess }) {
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
            setAuthSession({
                baseUrl: cleanUrl,
                token: res.access_token,
                user: res.user,
            });
            onLoginSuccess(res.user);
        } catch (err) {
            setError(err.message || 'Login failed');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="min-h-screen bg-[#0c0d12] text-[#f4f5f7] flex items-center justify-center px-4">
            <div className="w-full max-w-md bg-[#161821] border border-white/[0.07] rounded-[28px] p-6 sm:p-8 shadow-2xl space-y-6">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-400 flex items-center justify-center shadow-lg shadow-blue-900/30">
                        <Sparkles className="w-5 h-5 text-white" />
                    </div>
                    <div>
                        <h1 className="text-xl font-semibold text-white">IndicOps Console</h1>
                        <p className="text-xs text-[#8e92a4]">Sign in with your Owner or Admin account</p>
                    </div>
                </div>

                {error && (
                    <div className="bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs rounded-2xl px-4 py-3">
                        {error}
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                        <label className="text-xs text-[#8e92a4]">Username</label>
                        <div className="relative flex items-center">
                            <User className="w-4 h-4 text-[#8e92a4] left-3.5 absolute" />
                            <input
                                required
                                autoFocus
                                placeholder="davidson"
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl pl-10 pr-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-blue-500"
                            />
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <label className="text-xs text-[#8e92a4]">Password</label>
                        <div className="relative flex items-center">
                            <Lock className="w-4 h-4 text-[#8e92a4] left-3.5 absolute" />
                            <input
                                required
                                type="password"
                                placeholder="••••••••"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl pl-10 pr-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-blue-500"
                            />
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <label className="text-xs text-[#8e92a4]">Backend API URL</label>
                        <div className="relative flex items-center">
                            <Server className="w-4 h-4 text-[#8e92a4] left-3.5 absolute" />
                            <input
                                required
                                value={baseUrl}
                                onChange={(e) => setBaseUrl(e.target.value)}
                                className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl pl-10 pr-3.5 py-2.5 text-xs font-mono text-[#c5c9d6] focus:outline-none focus:border-blue-500"
                            />
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={submitting}
                        className="w-full bg-[#2563eb] hover:bg-blue-500 disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl text-xs cursor-pointer transition"
                    >
                        {submitting ? 'Signing in...' : 'Sign In'}
                    </button>
                </form>
            </div>
        </div>
    );
}