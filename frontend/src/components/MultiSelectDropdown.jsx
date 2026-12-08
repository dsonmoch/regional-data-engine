import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export default function MultiSelectDropdown({
    label = 'Select items',
    placeholder = 'Choose options...',
    options = [],
    selected = [],
    onChange,
}) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const containerRef = useRef(null);

    useEffect(() => {
        const onDocClick = (e) => {
            if (containerRef.current && !containerRef.current.contains(e.target)) {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', onDocClick);
        return () => document.removeEventListener('mousedown', onDocClick);
    }, []);

    const filteredOptions = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return options;
        return options.filter(
            (opt) =>
                opt.label.toLowerCase().includes(q) ||
                (opt.sublabel || '').toLowerCase().includes(q) ||
                opt.value.toLowerCase().includes(q)
        );
    }, [options, query]);

    const toggleValue = (val) => {
        if (selected.includes(val)) {
            onChange(selected.filter((item) => item !== val));
        } else {
            onChange([...selected, val]);
        }
    };

    const selectAllFiltered = () => {
        const merged = new Set([...selected, ...filteredOptions.map((o) => o.value)]);
        onChange([...merged]);
    };

    const clearAll = () => onChange([]);

    const selectedLabels = options
        .filter((o) => selected.includes(o.value))
        .map((o) => o.label);

    return (
        <div ref={containerRef} className="relative space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[#8e92a4]">
                <span>{label}</span>
                {selected.length > 0 && (
                    <button
                        type="button"
                        onClick={clearAll}
                        className="text-blue-300 hover:underline cursor-pointer"
                    >
                        Clear ({selected.length})
                    </button>
                )}
            </div>

            <button
                type="button"
                onClick={() => setOpen((prev) => !prev)}
                className="w-full min-h-[42px] bg-[#0e1016] border border-white/[0.1] hover:border-blue-500/50 rounded-xl px-3.5 py-2 text-xs text-left flex items-center justify-between gap-2 cursor-pointer transition"
            >
                <div className="flex flex-wrap gap-1.5 min-w-0">
                    {selectedLabels.length > 0 ? (
                        selectedLabels.map((lbl) => (
                            <span
                                key={lbl}
                                className="bg-[#252836] text-white px-2 py-0.5 rounded-md text-[11px] font-medium"
                            >
                                {lbl}
                            </span>
                        ))
                    ) : (
                        <span className="text-[#8e92a4] truncate">{placeholder}</span>
                    )}
                </div>
                <ChevronDown
                    className={`w-4 h-4 text-[#8e92a4] shrink-0 transition-transform ${open ? 'rotate-180' : ''
                        }`}
                />
            </button>

            {open && (
                <div className="absolute z-30 mt-1 w-full bg-[#191c27] border border-white/[0.12] rounded-2xl shadow-2xl p-2.5 space-y-2">
                    <div className="relative flex items-center">
                        <Search className="w-3.5 h-3.5 text-[#8e92a4] left-2.5 absolute" />
                        <input
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Search..."
                            className="w-full bg-[#0e1016] border border-white/[0.08] rounded-xl pl-8 pr-7 py-1.5 text-xs text-white focus:outline-none"
                        />
                        {query && (
                            <button
                                type="button"
                                onClick={() => setQuery('')}
                                className="right-2 absolute text-[#8e92a4] hover:text-white cursor-pointer"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>

                    <div className="flex items-center justify-between px-1 text-[11px]">
                        <button
                            type="button"
                            onClick={selectAllFiltered}
                            className="text-blue-300 hover:underline cursor-pointer"
                        >
                            Select all ({filteredOptions.length})
                        </button>
                        <button
                            type="button"
                            onClick={clearAll}
                            className="text-[#8e92a4] hover:text-white cursor-pointer"
                        >
                            Reset
                        </button>
                    </div>

                    <div className="max-h-48 overflow-y-auto divide-y divide-white/[0.04]">
                        {filteredOptions.map((opt) => {
                            const checked = selected.includes(opt.value);
                            return (
                                <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => toggleValue(opt.value)}
                                    className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-left text-xs cursor-pointer transition ${checked ? 'bg-blue-600/20 text-white' : 'hover:bg-[#232736] text-[#d6d9e4]'
                                        }`}
                                >
                                    <div className="min-w-0">
                                        <div className="font-medium truncate">{opt.label}</div>
                                        {opt.sublabel && (
                                            <div className="text-[10px] text-[#8e92a4] truncate">{opt.sublabel}</div>
                                        )}
                                    </div>
                                    <span
                                        className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${checked
                                            ? 'bg-[#2563eb] border-[#2563eb] text-white'
                                            : 'border-white/20 bg-transparent'
                                            }`}
                                    >
                                        {checked && <Check className="w-3 h-3" />}
                                    </span>
                                </button>
                            );
                        })}

                        {filteredOptions.length === 0 && (
                            <div className="py-4 text-center text-xs text-[#8e92a4]">No matching options</div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}