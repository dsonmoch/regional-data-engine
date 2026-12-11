import { useMemo } from 'react';

function renderInlineFormatting(line, keyPrefix = 'inl') {
    const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
    return tokens.map((part, idx) => {
        const key = `${keyPrefix}-${idx}`;
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
            return (
                <strong key={key} className="font-semibold text-slate-900">
                    {part.slice(2, -2)}
                </strong>
            );
        }
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
            return (
                <code
                    key={key}
                    className="px-1.5 py-0.5 rounded-md bg-white border border-emerald-200/80 font-mono text-[11px] text-emerald-900"
                >
                    {part.slice(1, -1)}
                </code>
            );
        }
        return <span key={key}>{part}</span>;
    });
}

export default function FormattedGuidelines({ text }) {
    const blocks = useMemo(() => {
        const raw = String(text || '').replace(/\r\n/g, '\n').trim();
        if (!raw) return [];

        const lines = raw.split('\n');
        const parsed = [];
        let listType = null;
        let listItems = [];
        let paraLines = [];

        const flushPara = () => {
            if (paraLines.length > 0) {
                parsed.push({ type: 'p', lines: paraLines });
                paraLines = [];
            }
        };

        const flushList = () => {
            if (listType && listItems.length > 0) {
                parsed.push({ type: listType, items: listItems });
                listType = null;
                listItems = [];
            }
        };

        for (const rawLine of lines) {
            const trimmed = rawLine.trim();
            if (!trimmed) {
                flushPara();
                flushList();
                continue;
            }

            const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/);
            const orderedMatch = trimmed.match(/^\d+[.)]\s+(.*)$/);

            if (bulletMatch) {
                flushPara();
                if (listType && listType !== 'ul') flushList();
                listType = 'ul';
                listItems.push(bulletMatch[1]);
            } else if (orderedMatch) {
                flushPara();
                if (listType && listType !== 'ol') flushList();
                listType = 'ol';
                listItems.push(orderedMatch[1]);
            } else {
                flushList();
                paraLines.push(trimmed);
            }
        }

        flushPara();
        flushList();
        return parsed;
    }, [text]);

    if (!blocks.length) return null;

    return (
        <div className="bg-emerald-50/70 border border-emerald-200/70 rounded-2xl p-3.5 text-xs text-slate-700 space-y-2">
            <div className="font-semibold text-emerald-800">Guidelines</div>
            <div className="space-y-2 leading-relaxed">
                {blocks.map((block, bIdx) => {
                    if (block.type === 'ul') {
                        return (
                            <ul key={`b-${bIdx}`} className="list-disc pl-5 space-y-1 text-slate-700">
                                {block.items.map((item, iIdx) => (
                                    <li key={`li-${bIdx}-${iIdx}`}>
                                        {renderInlineFormatting(item, `ul-${bIdx}-${iIdx}`)}
                                    </li>
                                ))}
                            </ul>
                        );
                    }
                    if (block.type === 'ol') {
                        return (
                            <ol key={`b-${bIdx}`} className="list-decimal pl-5 space-y-1 text-slate-700">
                                {block.items.map((item, iIdx) => (
                                    <li key={`ol-${bIdx}-${iIdx}`}>
                                        {renderInlineFormatting(item, `ol-${bIdx}-${iIdx}`)}
                                    </li>
                                ))}
                            </ol>
                        );
                    }
                    return (
                        <p key={`b-${bIdx}`} className="text-slate-700">
                            {block.lines.map((ln, lIdx) => (
                                <span key={`ln-${bIdx}-${lIdx}`}>
                                    {lIdx > 0 && <br />}
                                    {renderInlineFormatting(ln, `p-${bIdx}-${lIdx}`)}
                                </span>
                            ))}
                        </p>
                    );
                })}
            </div>
        </div>
    );
}