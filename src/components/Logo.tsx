/** Stamp-shaped Klikilig mark: perforated edge, heart lens, wordmark. */
export function StampMark({ size = 44, className = "" }: { size?: number; className?: string }) {
  const teeth = Array.from({ length: 10 }, (_, i) => i);
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className={className}>
      <defs>
        <mask id="perf">
          <rect width="64" height="64" fill="#fff" />
          {teeth.map((i) => (
            <g key={i} fill="#000">
              <circle cx={4 + i * 6.2} cy="0" r="2.4" />
              <circle cx={4 + i * 6.2} cy="64" r="2.4" />
              <circle cx="0" cy={4 + i * 6.2} r="2.4" />
              <circle cx="64" cy={4 + i * 6.2} r="2.4" />
            </g>
          ))}
        </mask>
      </defs>
      <rect width="64" height="64" fill="#B31936" mask="url(#perf)" />
      <rect x="7" y="7" width="50" height="50" rx="3" fill="none" stroke="#FFF8EF" strokeWidth="1.5" strokeDasharray="2 2" />
      <circle cx="32" cy="31" r="14" fill="#FFF8EF" />
      <path d="M32 39c-6-4.2-9-7.4-9-10.8 0-2.7 2-4.7 4.6-4.7 1.8 0 3.4 1 4.4 2.6 1-1.6 2.6-2.6 4.4-2.6 2.6 0 4.6 2 4.6 4.7 0 3.4-3 6.6-9 10.8z" fill="#B31936" />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return <span className={`font-serif text-2xl tracking-tight text-burgundy ${className}`}>Klikilig</span>;
}
