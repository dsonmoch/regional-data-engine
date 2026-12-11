import { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

export default function ConfirmModal({
    open,
    title = 'Confirm Action',
    message = '',
    confirmLabel = 'Delete',
    cancelLabel = 'Cancel',
    tone = 'danger', // 'danger' | 'primary'
    loading = false,
    onConfirm,
    onCancel,
}) {
    useEffect(() => {
        if (!open) return;
        const handleKeyDown = (e) => {
            if (e.key === 'Escape' && !loading) {
                onCancel?.();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [open, loading, onCancel]);

    if (!open) return null;

    const confirmBtnClass =
        tone === 'primary'
            ? 'bg-[#2563eb] hover:bg-blue-500 text-white'
            : 'bg-rose-600 hover:bg-rose-500 text-white';

    return (
        <div
            className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => {
                if (!loading) onCancel?.();
            }}
        >
            <div
                className="w-full max-w-md bg-[#161821] border border-white/[0.1] rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 text-white"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-2xl bg-rose-500/15 border border-rose-500/25 text-rose-300 flex items-center justify-center shrink-0">
                            <AlertTriangle className="w-4 h-4" />
                        </div>
                        <h3 className="text-base font-semibold text-white">{title}</h3>
                    </div>
                    <button
                        type="button"
                        disabled={loading}
                        onClick={onCancel}
                        className="p-1.5 rounded-xl text-[#8e92a4] hover:text-white hover:bg-white/[0.06] cursor-pointer transition"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <p className="text-xs text-[#c5c9d6] leading-relaxed whitespace-pre-line">
                    {message}
                </p>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                    <button
                        type="button"
                        disabled={loading}
                        onClick={onCancel}
                        className="px-4 py-2 rounded-xl bg-[#252836] hover:bg-[#313547] disabled:opacity-50 text-xs font-medium text-[#c5c9d6] cursor-pointer transition"
                    >
                        {cancelLabel}
                    </button>
                    <button
                        type="button"
                        disabled={loading}
                        onClick={onConfirm}
                        className={`px-4 py-2 rounded-xl disabled:opacity-50 text-xs font-semibold cursor-pointer transition ${confirmBtnClass}`}
                    >
                        {loading ? 'Processing...' : confirmLabel}
                    </button>
                </div>
            </div>
        </div>
    );
}