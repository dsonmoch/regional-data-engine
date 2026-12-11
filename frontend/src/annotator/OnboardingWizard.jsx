import { useMemo, useState } from 'react';
import {
    CheckCircle2,
    Download,
    FileText,
    LogOut,
    ShieldCheck,
    Sparkles,
    UserCheck,
} from 'lucide-react';
import { apiRequest } from '../api/client';

export const NDA_VERSION = 'v1.0-2026';
const COMPANY_ENTITY_NAME = 'D NorthEastern (IndicOps Data Operations)';

const DEFAULT_ONBOARDING_GUIDELINES = [
    'Read project guidelines carefully before labeling or transcribing any task.',
    'Follow the exact label set and formatting rules (including Assamese and Indic Unicode standards where required).',
    'Never copy, share, download, or expose client datasets, audio clips, or user PII outside the platform.',
    'Golden/honeypot tasks measure calibration—maintain consistent accuracy for approved payouts.',
    'Do not edit or fabricate data to bypass quality checks; flag ambiguous items via task notes.',
];

function buildOfficialNdaText({ annotatorName, username, email, acceptedDate }) {
    return `NON-DISCLOSURE, DATA PROTECTION & IP ASSIGNMENT AGREEMENT
Agreement Version: ${NDA_VERSION}
Effective Date: ${acceptedDate}

THIS NON-DISCLOSURE, DATA PROTECTION AND INTELLECTUAL PROPERTY ASSIGNMENT AGREEMENT ("Agreement") is entered into electronically as of the Effective Date above by and between:

1. ${COMPANY_ENTITY_NAME}, having its principal place of operations in Assam, India ("Company", "Disclosing Party"); and
2. ${annotatorName || '[Annotator Full Legal Name]'} (Platform Username: @${username || 'annotator'}${email ? `, Email: ${email}` : ''}) ("Annotator", "Receiving Party").

WHEREAS, the Company provides specialized data annotation, transcription, evaluation, and linguistic quality assurance services to enterprise clients and research organizations; and
WHEREAS, the Annotator seeks access to the Company's Annotator Studio platform as an independent contributor to perform assigned annotation tasks;

NOW, THEREFORE, in consideration of being granted access to the platform and eligible task compensation, the Annotator agrees as follows:

1. DEFINITION OF CONFIDENTIAL INFORMATION
"Confidential Information" includes all non-public information disclosed or made accessible to the Annotator through Annotator Studio or related communications, whether in text, audio, image, video, JSON, or electronic form, including without limitation:
(a) Client datasets, raw audio recordings, speech utterances, prompts, model outputs, documents, and metadata;
(b) Annotation guidelines, labeling taxonomies, golden/calibration test items, quality thresholds, pricing structures, and platform workflows;
(c) Identity of the Company's clients, partners, and business operations; and
(d) Any personal data or personally identifiable information ("PII") incidentally present in any dataset.

2. STRICT CONFIDENTIALITY & NON-USE OBLIGATIONS
The Annotator shall:
(a) Hold all Confidential Information in strict confidence using at least the same degree of care used to protect their own confidential information, and in no event less than reasonable care;
(b) Access and process Confidential Information solely within the authorized Annotator Studio browser interface and exclusively for completing assigned tasks;
(c) Not copy, download, record, screenshot, transcribe offline, export, publish, or transmit any Confidential Information to any external device, cloud storage, messaging app, or third party; and
(d) Not use any Confidential Information, prompts, or annotations to train, fine-tune, benchmark, or evaluate any external artificial intelligence or machine learning model.

3. PERSONAL DATA PROTECTION (DPDP ACT, 2023 COMPLIANCE)
To the extent any task contains personal data of individuals, the Annotator shall process such data strictly in accordance with the Digital Personal Data Protection Act, 2023 (India) and Company instructions. The Annotator shall immediately report any unredacted sensitive personal identifiers or suspected security incident to the Company and shall not attempt to re-identify any anonymized subject.

4. INTELLECTUAL PROPERTY & WORK-MADE-FOR-HIRE ASSIGNMENT
All annotations, labels, transcripts, evaluations, notes, and derivative outputs created by the Annotator in the course of performing tasks on the platform ("Work Product") shall be deemed work made for hire and the sole and exclusive property of the Company (and its applicable clients). To the extent any rights do not automatically vest in the Company by operation of law, the Annotator hereby irrevocably assigns to the Company all worldwide right, title, and interest (including all copyright and moral rights waivers to the fullest extent permitted by law) in and to such Work Product upon creation.

5. INDEPENDENT CONTRACTOR STATUS & ACCURACY
The Annotator acts as an independent contributor and not as an employee, partner, or agent of the Company. Payouts are governed by verified task completion, quality/golden calibration thresholds, and applicable statutory tax deductions (including TDS under Indian tax laws where applicable).

6. TERM, SURVIVAL & REMEDIES
The confidentiality, data protection, and intellectual property obligations under this Agreement shall commence upon acceptance and survive termination or deactivation of the Annotator's account for a period of five (5) years, and indefinitely with respect to personal data and trade secrets. Any breach of this Agreement shall entitle the Company to immediately revoke platform access, withhold pending payouts linked to compromised work, and seek injunctive relief and damages.

7. GOVERNING LAW & JURISDICTION
This Agreement shall be governed by and construed in accordance with the laws of India. Any dispute arising out of or in connection with this Agreement shall be subject to the exclusive jurisdiction of the competent courts in Udalguri / Guwahati, Assam, India.

8. ELECTRONIC EXECUTION
By typing their full legal name and selecting "I Accept & Sign Agreement" below, the Annotator acknowledges that they have read, understood, and agreed to be legally bound by this Agreement pursuant to the Information Technology Act, 2000 (India).`;
}

export default function OnboardingWizard({ currentUser, onUserUpdated, onLogout }) {
    const initialStep = !currentUser.guidelines_accepted
        ? 1
        : !currentUser.nda_signed
            ? 2
            : 3;

    const [step, setStep] = useState(initialStep);
    const [guidelinesChecked, setGuidelinesChecked] = useState(
        Boolean(currentUser.guidelines_accepted)
    );
    const [ndaChecked, setNdaChecked] = useState(Boolean(currentUser.nda_signed));
    const [ndaSignatureName, setNdaSignatureName] = useState(
        currentUser.nda_signature_name || currentUser.full_name || ''
    );

    const [fullName, setFullName] = useState(currentUser.full_name || '');
    const [phone, setPhone] = useState(currentUser.phone || '');
    const [upiId, setUpiId] = useState(currentUser.upi_id || '');
    const [bankAccountNumber, setBankAccountNumber] = useState(
        currentUser.bank_account_number || ''
    );
    const [ifscCode, setIfscCode] = useState(currentUser.ifsc_code || '');
    const [bankBranch, setBankBranch] = useState(currentUser.bank_branch || '');
    const [kycPanOrId, setKycPanOrId] = useState(currentUser.kyc_pan_or_id || '');
    const [kycAddress, setKycAddress] = useState(currentUser.kyc_address || '');

    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');

    const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

    const officialNdaText = useMemo(
        () =>
            buildOfficialNdaText({
                annotatorName: fullName.trim() || currentUser.full_name,
                username: currentUser.username,
                email: currentUser.email,
                acceptedDate: todayStr,
            }),
        [fullName, currentUser.full_name, currentUser.username, currentUser.email, todayStr]
    );

    const handleDownloadNdaCopy = () => {
        const footer = `\n\n------------------------------------------------------------\nELECTRONIC SIGNATURE RECORD\nSigned By: ${ndaSignatureName.trim() || fullName.trim()}\nUsername: @${currentUser.username}\nDate: ${todayStr}\nVersion: ${NDA_VERSION}\n`;
        const blob = new Blob([officialNdaText + footer], {
            type: 'text/plain;charset=utf-8;',
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `IndicOps_NDA_${currentUser.username}_${NDA_VERSION}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    const handleCompleteOnboarding = async (e) => {
        e.preventDefault();
        setError('');

        if (!guidelinesChecked || !ndaChecked) {
            setError('You must accept both the Annotator Guidelines and the NDA.');
            return;
        }
        if (!ndaSignatureName.trim() || ndaSignatureName.trim().length < 2) {
            setError('Please enter your full legal name as your electronic signature on the NDA.');
            setStep(2);
            return;
        }

        const cleanAccount = bankAccountNumber.trim();
        const cleanIfsc = ifscCode.trim().toUpperCase();
        const cleanBranch = bankBranch.trim();

        if (
            !fullName.trim() ||
            !phone.trim() ||
            !upiId.trim() ||
            !kycPanOrId.trim() ||
            !cleanAccount ||
            !cleanIfsc ||
            !cleanBranch ||
            !kycAddress.trim()
        ) {
            setError(
                'Please complete all required fields, including full bank account number, IFSC code, and branch name.'
            );
            return;
        }

        setSubmitting(true);
        try {
            const res = await apiRequest('/worker/onboarding', {
                method: 'POST',
                body: {
                    guidelines_accepted: true,
                    nda_signed: true,
                    nda_version: NDA_VERSION,
                    nda_signature_name: ndaSignatureName.trim(),
                    full_name: fullName.trim(),
                    phone: phone.trim(),
                    upi_id: upiId.trim(),
                    bank_account_number: cleanAccount,
                    bank_account_last4: cleanAccount.slice(-4),
                    ifsc_code: cleanIfsc,
                    bank_branch: cleanBranch,
                    kyc_pan_or_id: kycPanOrId.trim().toUpperCase(),
                    kyc_address: kycAddress.trim(),
                },
            });
            if (res?.user) {
                onUserUpdated(res.user);
            }
        } catch (err) {
            setError(err.message || 'Failed to save onboarding details.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="min-h-screen bg-[#f4f7f5] text-slate-900 py-8 px-4">
            <div className="max-w-3xl mx-auto space-y-6">
                <div className="flex items-center justify-between bg-white border border-slate-200/80 rounded-2xl px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                            <Sparkles className="w-4 h-4" />
                        </div>
                        <div>
                            <div className="text-xs font-bold text-slate-900">Annotator Onboarding</div>
                            <div className="text-[11px] text-slate-500">
                                Welcome, {currentUser.full_name} (@{currentUser.username})
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onLogout}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                        <LogOut className="w-3.5 h-3.5" /> Sign Out
                    </button>
                </div>

                {/* Stepper */}
                <div className="grid grid-cols-3 gap-2.5 text-xs">
                    {[
                        { num: 1, title: '1. Welcome & Guidelines' },
                        { num: 2, title: '2. Official NDA' },
                        { num: 3, title: '3. KYC & Bank Details' },
                    ].map((s) => (
                        <button
                            key={s.num}
                            type="button"
                            onClick={() => setStep(s.num)}
                            className={`py-2.5 px-3 rounded-2xl font-semibold border text-left cursor-pointer transition ${step === s.num
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-300'
                                }`}
                        >
                            {s.title}
                        </button>
                    ))}
                </div>

                {error && (
                    <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-medium text-rose-700">
                        {error}
                    </div>
                )}

                <form
                    onSubmit={handleCompleteOnboarding}
                    className="bg-white border border-slate-200/80 rounded-3xl p-6 space-y-5 shadow-xs"
                >
                    {step === 1 && (
                        <div className="space-y-4">
                            <div className="flex items-center gap-2 text-emerald-700 font-bold text-base">
                                <UserCheck className="w-5 h-5" />
                                <h2>Welcome to Annotator Studio — Core Guidelines</h2>
                            </div>
                            <p className="text-xs text-slate-600 leading-relaxed">
                                Congratulations on being registered as an annotator. Before accessing your task workbench, please review the essential guidelines required for all projects:
                            </p>
                            <ul className="list-disc pl-5 space-y-2 text-xs text-slate-700 bg-emerald-50/60 border border-emerald-200/70 rounded-2xl p-4">
                                {DEFAULT_ONBOARDING_GUIDELINES.map((rule, idx) => (
                                    <li key={idx}>{rule}</li>
                                ))}
                            </ul>
                            <label className="flex items-center gap-2.5 text-xs font-medium text-slate-800 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={guidelinesChecked}
                                    onChange={(e) => setGuidelinesChecked(e.target.checked)}
                                />
                                <span>I have read and understood the Annotator Guidelines.</span>
                            </label>
                            <div className="flex justify-end">
                                <button
                                    type="button"
                                    disabled={!guidelinesChecked}
                                    onClick={() => setStep(2)}
                                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white cursor-pointer"
                                >
                                    Continue to Official NDA
                                </button>
                            </div>
                        </div>
                    )}

                    {step === 2 && (
                        <div className="space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2 text-emerald-700 font-bold text-base">
                                    <FileText className="w-5 h-5" />
                                    <h2>Non-Disclosure &amp; IP Assignment Agreement</h2>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-mono text-[11px]">
                                        {NDA_VERSION}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={handleDownloadNdaCopy}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700 cursor-pointer"
                                    >
                                        <Download className="w-3.5 h-3.5" />
                                        <span>Download Copy</span>
                                    </button>
                                </div>
                            </div>

                            <pre className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-[11px] sm:text-xs text-slate-800 max-h-80 overflow-y-auto whitespace-pre-wrap font-sans leading-relaxed">
                                {officialNdaText}
                            </pre>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-emerald-50/50 border border-emerald-200/70 rounded-2xl p-4">
                                <div className="space-y-1">
                                    <label className="text-xs font-semibold text-slate-700">
                                        Type Full Legal Name as Electronic Signature *
                                    </label>
                                    <input
                                        required
                                        value={ndaSignatureName}
                                        onChange={(e) => setNdaSignatureName(e.target.value)}
                                        placeholder="Enter your full legal name"
                                        className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs font-medium"
                                    />
                                </div>
                                <div className="space-y-1 text-[11px] text-slate-600 flex flex-col justify-center">
                                    <div>
                                        <strong>Execution Date:</strong> {todayStr}
                                    </div>
                                    <div>
                                        <strong>Governing Law:</strong> Laws of India (IT Act, 2000 &amp; DPDP Act, 2023)
                                    </div>
                                </div>
                            </div>

                            <label className="flex items-start gap-2.5 text-xs font-medium text-slate-800 cursor-pointer">
                                <input
                                    type="checkbox"
                                    className="mt-0.5"
                                    checked={ndaChecked}
                                    onChange={(e) => setNdaChecked(e.target.checked)}
                                />
                                <span>
                                    I have read the entire Non-Disclosure, Data Protection &amp; IP Assignment Agreement ({NDA_VERSION}) and electronically sign and agree to be legally bound by its terms.
                                </span>
                            </label>

                            <div className="flex justify-between">
                                <button
                                    type="button"
                                    onClick={() => setStep(1)}
                                    className="px-4 py-2 rounded-xl text-xs font-medium bg-slate-100 text-slate-700 cursor-pointer"
                                >
                                    Back
                                </button>
                                <button
                                    type="button"
                                    disabled={!ndaChecked || !ndaSignatureName.trim()}
                                    onClick={() => setStep(3)}
                                    className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white cursor-pointer"
                                >
                                    Accept &amp; Continue to KYC Details
                                </button>
                            </div>
                        </div>
                    )}

                    {step === 3 && (
                        <div className="space-y-4">
                            <div className="flex items-center gap-2 text-emerald-700 font-bold text-base">
                                <ShieldCheck className="w-5 h-5" />
                                <h2>Mandatory KYC &amp; Payout Details</h2>
                            </div>
                            <p className="text-xs text-slate-600">
                                Complete your identity and bank/UPI payout details so your approved annotations can be settled.
                            </p>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label className="text-xs text-slate-600">Full Legal Name *</label>
                                    <input
                                        required
                                        value={fullName}
                                        onChange={(e) => setFullName(e.target.value)}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-xs text-slate-600">Phone Number *</label>
                                    <input
                                        required
                                        value={phone}
                                        onChange={(e) => setPhone(e.target.value)}
                                        placeholder="+91 98XXXXXXXX"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-xs text-slate-600">UPI ID *</label>
                                    <input
                                        required
                                        value={upiId}
                                        onChange={(e) => setUpiId(e.target.value)}
                                        placeholder="yourname@okaxis"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-mono"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-xs text-slate-600">PAN / Tax ID Reference *</label>
                                    <input
                                        required
                                        value={kycPanOrId}
                                        onChange={(e) => setKycPanOrId(e.target.value)}
                                        placeholder="ABCDE1234F"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-mono uppercase"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-xs text-slate-600">Bank Account Number *</label>
                                    <input
                                        required
                                        value={bankAccountNumber}
                                        onChange={(e) => setBankAccountNumber(e.target.value)}
                                        placeholder="Full bank account number"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-mono"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-xs text-slate-600">IFSC Code *</label>
                                    <input
                                        required
                                        value={ifscCode}
                                        onChange={(e) => setIfscCode(e.target.value)}
                                        placeholder="SBIN000XXXX"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-mono uppercase"
                                    />
                                </div>
                                <div className="space-y-1 sm:col-span-2">
                                    <label className="text-xs text-slate-600">Branch Name *</label>
                                    <input
                                        required
                                        value={bankBranch}
                                        onChange={(e) => setBankBranch(e.target.value)}
                                        placeholder="Bank branch name"
                                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                                    />
                                </div>
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs text-slate-600">Residential / KYC Address *</label>
                                <textarea
                                    rows={2}
                                    required
                                    value={kycAddress}
                                    onChange={(e) => setKycAddress(e.target.value)}
                                    placeholder="Street, town/district, state, PIN code"
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs"
                                />
                            </div>

                            <div className="flex items-center justify-between pt-2">
                                <button
                                    type="button"
                                    onClick={() => setStep(2)}
                                    className="px-4 py-2 rounded-xl text-xs font-medium bg-slate-100 text-slate-700 cursor-pointer"
                                >
                                    Back
                                </button>
                                <button
                                    type="submit"
                                    disabled={submitting || !guidelinesChecked || !ndaChecked}
                                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white cursor-pointer"
                                >
                                    <CheckCircle2 className="w-4 h-4" />
                                    {submitting ? 'Saving...' : 'Complete Onboarding & Open Studio'}
                                </button>
                            </div>
                        </div>
                    )}
                </form>
            </div>
        </div>
    );
}