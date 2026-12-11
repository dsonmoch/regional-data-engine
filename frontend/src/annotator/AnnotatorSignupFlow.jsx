import { useEffect, useState } from 'react';
import {
    AlertTriangle,
    ArrowLeft,
    BookOpen,
    CheckCircle2,
    ClipboardCheck,
    MailCheck,
    Sparkles,
    UserPlus,
} from 'lucide-react';
import { apiRequest } from '../api/client';

export default function AnnotatorSignupFlow({
    initialMode = 'signup',
    initialTestToken = '',
    initialQuestions = [],
    initialApplicant = null,
    onBackToLogin,
}) {
    const [mode, setMode] = useState(initialMode);
    const [fullName, setFullName] = useState(initialApplicant?.full_name || '');
    const [username, setUsername] = useState(initialApplicant?.username || '');
    const [email, setEmail] = useState(initialApplicant?.email || '');
    const [phone, setPhone] = useState(initialApplicant?.phone || '');
    const [password, setPassword] = useState('');

    const [testToken, setTestToken] = useState(initialTestToken);
    const [questions, setQuestions] = useState(initialQuestions);
    const [answersByQuestionId, setAnswersByQuestionId] = useState({});
    const [justificationsByQuestionId, setJustificationsByQuestionId] = useState({});
    const [applicantInfo, setApplicantInfo] = useState(initialApplicant);

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        setMode(initialMode);
    }, [initialMode]);

    useEffect(() => {
        if (initialTestToken) setTestToken(initialTestToken);
    }, [initialTestToken]);

    useEffect(() => {
        if (Array.isArray(initialQuestions) && initialQuestions.length > 0) {
            setQuestions(initialQuestions);
        }
    }, [initialQuestions]);

    useEffect(() => {
        if (initialApplicant) setApplicantInfo(initialApplicant);
    }, [initialApplicant]);

    useEffect(() => {
        if (mode === 'test' && questions.length === 0) {
            apiRequest('/auth/signup/test-questions')
                .then((res) => {
                    if (Array.isArray(res?.questions)) {
                        setQuestions(res.questions);
                    }
                })
                .catch(() => { });
        }
    }, [mode, questions.length]);

    const handleSignupSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setLoading(true);
        try {
            const res = await apiRequest('/auth/signup', {
                method: 'POST',
                body: {
                    full_name: fullName.trim(),
                    username: username.trim(),
                    email: email.trim(),
                    phone: phone.trim(),
                    password,
                },
            });
            setApplicantInfo(res.applicant || null);
            setTestToken(res.test_token || '');
            setQuestions(Array.isArray(res.questions) ? res.questions : []);
            setAnswersByQuestionId({});
            setJustificationsByQuestionId({});
            setMode('test');
        } catch (err) {
            setError(err.message || 'Could not complete sign up.');
        } finally {
            setLoading(false);
        }
    };

    const handleTestSubmit = async (e) => {
        e.preventDefault();
        setError('');

        for (let i = 0; i < questions.length; i++) {
            const q = questions[i];
            if (!answersByQuestionId[q.id]) {
                setError(`Please select an option for Question ${i + 1} before submitting.`);
                return;
            }
            if (q.requires_justification) {
                const text = (justificationsByQuestionId[q.id] || '').trim();
                const minLen = Number(q.min_justification_chars || 40);
                if (text.length < minLen) {
                    setError(
                        `Question ${i + 1} requires a written justification of at least ${minLen} characters (currently ${text.length}).`
                    );
                    return;
                }
            }
        }

        setLoading(true);
        try {
            const payloadAnswers = questions.map((q) => ({
                question_id: Number(q.id),
                selected_option: answersByQuestionId[q.id],
                justification: (justificationsByQuestionId[q.id] || '').trim(),
            }));

            const res = await apiRequest('/auth/signup/test-submit', {
                method: 'POST',
                headers: testToken ? { Authorization: `Bearer ${testToken}` } : {},
                body: { answers: payloadAnswers },
            });

            setApplicantInfo(res.applicant || applicantInfo);
            setMode('awaiting_review');
        } catch (err) {
            setError(err.message || 'Failed to submit qualification test.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen bg-[#f4f7f5] text-slate-900 flex items-center justify-center p-4">
            <div className="w-full max-w-3xl bg-white border border-slate-200/90 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
                <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center">
                            <Sparkles className="w-5 h-5" />
                        </div>
                        <div>
                            <h1 className="text-base sm:text-lg font-bold text-slate-900">
                                {mode === 'signup' && 'Annotator Self-Signup'}
                                {mode === 'test' && 'Universal Annotator Qualification Assessment'}
                                {mode === 'awaiting_review' && 'Qualification Test Submitted'}
                            </h1>
                            <p className="text-xs text-slate-500">
                                {mode === 'signup' && 'Create an applicant account and complete the multi-domain screening test.'}
                                {mode === 'test' && 'Covers Classification, RLHF Ranking, Indic ASR, NER, PII Redaction, SFT & AI Safety.'}
                                {mode === 'awaiting_review' && 'Your test and written justifications have been recorded for admin review.'}
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={onBackToLogin}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                        <ArrowLeft className="w-3.5 h-3.5" /> Back to Login
                    </button>
                </div>

                {error && (
                    <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-medium text-rose-700 flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{error}</span>
                    </div>
                )}

                {mode === 'signup' && (
                    <form onSubmit={handleSignupSubmit} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            <div className="space-y-1">
                                <label className="text-xs font-medium text-slate-700">Full Name *</label>
                                <input
                                    required
                                    value={fullName}
                                    onChange={(e) => setFullName(e.target.value)}
                                    placeholder="Your full name"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs"
                                />
                            </div>
                            <div className="space-y-1">
                                <label className="text-xs font-medium text-slate-700">Username *</label>
                                <input
                                    required
                                    value={username}
                                    onChange={(e) => setUsername(e.target.value)}
                                    placeholder="e.g. ritu_das"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-mono"
                                />
                            </div>
                            <div className="space-y-1">
                                <label className="text-xs font-medium text-slate-700">Email Address *</label>
                                <input
                                    required
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    placeholder="you@example.com"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs"
                                />
                            </div>
                            <div className="space-y-1">
                                <label className="text-xs font-medium text-slate-700">Phone Number</label>
                                <input
                                    value={phone}
                                    onChange={(e) => setPhone(e.target.value)}
                                    placeholder="+91 98XXXXXXXX"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs"
                                />
                            </div>
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-medium text-slate-700">Password (min. 6 characters) *</label>
                            <input
                                required
                                type="password"
                                minLength={6}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="Create a password"
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs"
                            />
                        </div>

                        <div className="flex items-center justify-between pt-2">
                            <button
                                type="button"
                                onClick={onBackToLogin}
                                className="text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                            >
                                Already signed up? Sign in
                            </button>
                            <button
                                type="submit"
                                disabled={loading}
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white cursor-pointer"
                            >
                                <UserPlus className="w-4 h-4" />
                                {loading ? 'Creating Profile...' : 'Continue to Qualification Test'}
                            </button>
                        </div>
                    </form>
                )}

                {mode === 'test' && (
                    <form onSubmit={handleTestSubmit} className="space-y-5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 bg-emerald-50/70 border border-emerald-200/70 rounded-2xl px-4 py-3">
                            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-900">
                                <ClipboardCheck className="w-4 h-4 text-emerald-700" />
                                Applicant: <strong>{applicantInfo?.full_name || fullName}</strong> (@{applicantInfo?.username || username})
                            </span>
                            <span className="font-mono text-[11px]">
                                Answered: {Object.keys(answersByQuestionId).length}/{questions.length} · Pass Threshold: 75%
                            </span>
                        </div>

                        <div className="space-y-5 max-h-[62vh] overflow-y-auto pr-1">
                            {questions.map((q, index) => {
                                const ctx = q.context || {};
                                const justText = justificationsByQuestionId[q.id] || '';
                                const minChars = Number(q.min_justification_chars || 0);

                                return (
                                    <div
                                        key={q.id}
                                        className="bg-slate-50 border border-slate-200/90 rounded-2xl p-4 sm:p-5 space-y-3.5"
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="text-xs font-bold text-slate-900">
                                                Question {index + 1} of {questions.length}
                                            </span>
                                            <div className="flex items-center gap-1.5">
                                                {q.difficulty && (
                                                    <span
                                                        className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border ${q.difficulty === 'hard'
                                                            ? 'bg-amber-50 border-amber-200 text-amber-800'
                                                            : 'bg-blue-50 border-blue-200 text-blue-700'
                                                            }`}
                                                    >
                                                        {q.difficulty}
                                                    </span>
                                                )}
                                                {q.task_type && (
                                                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                                                        {q.task_type}
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        {q.rubric_excerpt && (
                                            <div className="bg-amber-50/80 border border-amber-200/80 rounded-xl p-3 text-xs text-amber-950 space-y-1">
                                                <div className="font-semibold inline-flex items-center gap-1.5 text-amber-900">
                                                    <BookOpen className="w-3.5 h-3.5" />
                                                    <span>Project Rubric Rule</span>
                                                </div>
                                                <p className="leading-relaxed">{q.rubric_excerpt}</p>
                                            </div>
                                        )}

                                        {Object.keys(ctx).length > 0 && (
                                            <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs">
                                                {Object.entries(ctx).map(([key, val]) => (
                                                    <div key={key} className="space-y-0.5">
                                                        <div className="text-[10px] font-mono uppercase tracking-wide text-slate-400">
                                                            {key.replace(/_/g, ' ')}
                                                        </div>
                                                        <div className="text-slate-800 whitespace-pre-wrap leading-relaxed bg-slate-50/80 p-2.5 rounded-lg border border-slate-100">
                                                            {String(val)}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}

                                        <p className="text-xs sm:text-sm font-semibold text-slate-900 leading-relaxed">
                                            {q.prompt_text}
                                        </p>

                                        <div className="space-y-2">
                                            {(q.options || []).map((opt) => {
                                                const checked = answersByQuestionId[q.id] === opt;
                                                return (
                                                    <label
                                                        key={opt}
                                                        className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs cursor-pointer transition ${checked
                                                            ? 'bg-emerald-50 border-emerald-500 text-emerald-950 font-semibold'
                                                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                                                            }`}
                                                    >
                                                        <input
                                                            type="radio"
                                                            className="mt-0.5"
                                                            name={`question-${q.id}`}
                                                            checked={checked}
                                                            onChange={() =>
                                                                setAnswersByQuestionId((prev) => ({
                                                                    ...prev,
                                                                    [q.id]: opt,
                                                                }))
                                                            }
                                                        />
                                                        <span className="leading-relaxed">{opt}</span>
                                                    </label>
                                                );
                                            })}
                                        </div>

                                        {q.requires_justification && (
                                            <div className="space-y-1.5 pt-1">
                                                <div className="flex items-center justify-between text-[11px]">
                                                    <label className="font-semibold text-slate-700">
                                                        Written Justification (Cite specific rubric rules or response flaws) *
                                                    </label>
                                                    <span
                                                        className={`font-mono ${justText.trim().length >= minChars
                                                            ? 'text-emerald-700'
                                                            : 'text-amber-700'
                                                            }`}
                                                    >
                                                        {justText.trim().length}/{minChars} min chars
                                                    </span>
                                                </div>
                                                <textarea
                                                    rows={3}
                                                    required
                                                    value={justText}
                                                    onChange={(e) =>
                                                        setJustificationsByQuestionId((prev) => ({
                                                            ...prev,
                                                            [q.id]: e.target.value,
                                                        }))
                                                    }
                                                    placeholder="Explain your choice clearly in 2–3 sentences referencing specific facts, constraints, or rubric clauses..."
                                                    className="w-full bg-white border border-slate-300 rounded-xl p-3 text-xs text-slate-900 focus:outline-none focus:border-emerald-600"
                                                />
                                            </div>
                                        )}
                                    </div>
                                );
                            })}

                            {questions.length === 0 && (
                                <div className="py-8 text-center text-xs text-slate-500">
                                    Loading qualification test questions...
                                </div>
                            )}
                        </div>

                        <div className="flex items-center justify-end gap-2.5 pt-2">
                            <button
                                type="submit"
                                disabled={loading || questions.length === 0}
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white cursor-pointer"
                            >
                                <CheckCircle2 className="w-4 h-4" />
                                {loading ? 'Grading & Submitting...' : 'Submit Qualification Assessment'}
                            </button>
                        </div>
                    </form>
                )}

                {mode === 'awaiting_review' && (
                    <div className="py-6 text-center space-y-4">
                        <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                            <MailCheck className="w-6 h-6" />
                        </div>
                        <div className="space-y-1.5">
                            <h2 className="text-base font-bold text-slate-900">
                                You will be mailed when you are selected as an annotator.
                            </h2>
                            <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                                {applicantInfo?.email
                                    ? `We have recorded your qualification test and written justifications for review, and will notify ${applicantInfo.email} once approved.`
                                    : 'We have recorded your qualification test and written justifications for review.'}
                            </p>
                        </div>
                        <div className="pt-2">
                            <button
                                type="button"
                                onClick={onBackToLogin}
                                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white cursor-pointer"
                            >
                                Return to Studio Login
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}