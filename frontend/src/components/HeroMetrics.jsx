export default function HeroMetrics({
    currentUser,
    annotatorsCount = 0,
    compliantCount = 0,
    kappaInfo = null,
    totalPaid = 0,
    totalUnpaid = 0,
    totalSubmitted = 0,
    projectsCount = 0,
    disputesCount = 0,
}) {
    const paidAmount = Number(totalPaid || 0);
    const unpaidAmount = Number(totalUnpaid || 0);
    const submittedCount = Number(totalSubmitted || 0);
    const activeProjectsCount = Number(projectsCount || 0);
    const openDisputesCount = Number(disputesCount || 0);

    const compliancePct = annotatorsCount
        ? `${Math.round((compliantCount / annotatorsCount) * 100)}%`
        : '0%';
    const consensusPct =
        kappaInfo?.agreement_pct !== undefined && kappaInfo?.agreement_pct !== null
            ? `${Math.round(Number(kappaInfo.agreement_pct))}%`
            : '0%';
    const payoutClearedPct =
        paidAmount + unpaidAmount > 0
            ? `${Math.round((paidAmount / (paidAmount + unpaidAmount)) * 100)}%`
            : '100%';

    const displayName =
        currentUser?.full_name?.trim()?.split(/\s+/)[0] ||
        currentUser?.username ||
        'User';

    const kappaValue =
        kappaInfo?.cohens_kappa !== undefined && kappaInfo?.cohens_kappa !== null
            ? Number(kappaInfo.cohens_kappa).toFixed(2)
            : '0.00';

    return (
        <section className="flex flex-col xl:flex-row xl:items-end justify-between gap-5 sm:gap-6">
            <div className="space-y-3.5 sm:space-y-4 w-full xl:max-w-2xl">
                <h1 className="text-2xl sm:text-3xl lg:text-[34px] font-semibold tracking-tight text-white">
                    Welcome in, {displayName}
                </h1>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
                    <div className="space-y-1">
                        <div className="text-[11px] text-[#8e92a4] truncate">NDA &amp; KYC Ready</div>
                        <div className="h-9 rounded-full bg-[#e91e63] px-3.5 flex items-center justify-between text-xs font-semibold text-white">
                            <span>{compliancePct}</span>
                        </div>
                    </div>

                    <div className="space-y-1">
                        <div className="text-[11px] text-[#8e92a4] truncate">Consensus Rate</div>
                        <div className="h-9 rounded-full bg-white px-3.5 flex items-center justify-between text-xs font-semibold text-[#0c0d12]">
                            <span>{consensusPct}</span>
                        </div>
                    </div>

                    <div className="space-y-1">
                        <div className="text-[11px] text-[#8e92a4] truncate">Payout Cleared</div>
                        <div className="h-9 rounded-full bg-[#5b65f6] px-3.5 flex items-center justify-between text-xs font-semibold text-white">
                            <span>{payoutClearedPct}</span>
                        </div>
                    </div>

                    <div className="space-y-1">
                        <div className="text-[11px] text-[#8e92a4] truncate">Disputes Open</div>
                        <div className="h-9 rounded-full bg-[#1c1f2b] border border-white/[0.08] px-3.5 flex items-center justify-between text-xs font-semibold text-[#c5c9d6]">
                            <span>{openDisputesCount}</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* 3 Big Numbers with Circular Badges */}
            <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-3 sm:gap-8 lg:gap-10 pt-1">
                <div className="bg-[#161821] sm:bg-transparent border border-white/[0.05] sm:border-0 rounded-2xl p-3 sm:p-0">
                    <div className="flex items-center gap-2">
                        <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-[#8be34a] text-[#0c0d12] text-[10px] font-bold flex items-center justify-center shrink-0">
                            κ
                        </span>
                        <span className="text-2xl sm:text-4xl font-semibold tracking-tight text-white">
                            {kappaValue}
                        </span>
                    </div>
                    <div className="text-[11px] sm:text-xs text-[#8e92a4] mt-1 truncate">
                        Cohen&apos;s Kappa
                    </div>
                </div>

                <div className="bg-[#161821] sm:bg-transparent border border-white/[0.05] sm:border-0 rounded-2xl p-3 sm:p-0">
                    <div className="flex items-center gap-2">
                        <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-[#8be34a] text-[#0c0d12] text-[10px] font-bold flex items-center justify-center shrink-0">
                            {submittedCount}
                        </span>
                        <span className="text-2xl sm:text-4xl font-semibold tracking-tight text-white">
                            {activeProjectsCount}
                        </span>
                    </div>
                    <div className="text-[11px] sm:text-xs text-[#8e92a4] mt-1 truncate">
                        Total projects
                    </div>
                </div>

                <div className="bg-[#161821] sm:bg-transparent border border-white/[0.05] sm:border-0 rounded-2xl p-3 sm:p-0">
                    <div className="flex items-center gap-2">
                        <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-[#f43f5e] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                            ₹
                        </span>
                        <span className="text-2xl sm:text-4xl font-semibold tracking-tight text-white">
                            {Math.round(unpaidAmount)}
                        </span>
                    </div>
                    <div className="text-[11px] sm:text-xs text-[#8e92a4] mt-1 truncate">Unpaid INR</div>
                </div>
            </div>
        </section>
    );
}