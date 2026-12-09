/**
 * Original illustrated sample artwork (not photographs), clearly labelled as samples.
 * Two stylised people each making half a heart, one per photo half.
 */
const SKIN = ["#E8B597", "#C98B6B", "#F1C9A8", "#A86B4C"];
const HAIR = ["#2B1A17", "#4A2C22", "#1A1210", "#5C3A2A"];
const BG = [["#F6C9C0", "#FBE1DA"], ["#E9D8F2", "#FFF0E6"], ["#FFE1C7", "#F8D2D9"]];

function Person({ x, flip, skin, hair, bg }: { x: number; flip: boolean; skin: string; hair: string; bg: string }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <rect width="120" height="160" fill={bg} />
      <g transform={flip ? "translate(120 0) scale(-1 1)" : undefined}>
        <path d="M10 160c4-30 22-44 50-44s46 14 50 44z" fill="#B31936" opacity=".85" />
        <circle cx="60" cy="70" r="27" fill={skin} />
        <path d="M33 68c0-20 12-32 28-32s27 12 27 30c-8-9-20-13-34-12-9 1-15 6-21 14z" fill={hair} />
        <circle cx="51" cy="72" r="2.4" fill="#2b1a17" />
        <circle cx="69" cy="72" r="2.4" fill="#2b1a17" />
        <path d="M52 84c5 4 11 4 16 0" stroke="#7a2b33" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        {/* half heart made with the hand, toward the seam */}
        <path d="M120 96c-12-10-24-8-26 2-2 9 8 18 26 30" stroke={skin} strokeWidth="9" fill="none" strokeLinecap="round" />
      </g>
    </g>
  );
}

export function SampleStrip({ className = "" }: { className?: string }) {
  return (
    <figure className={className}>
      <svg viewBox="0 0 270 610" role="img" aria-label="Sample photo strip illustration: two people making a heart with their hands across three photos" className="h-auto w-full drop-shadow-xl">
        <rect width="270" height="610" rx="6" fill="#FFFCF7" />
        {[0, 1, 2].map((i) => (
          <g key={i} transform={`translate(15 ${15 + i * 170})`}>
            <clipPath id={`c${i}`}><rect width="240" height="160" rx="4" /></clipPath>
            <g clipPath={`url(#c${i})`}>
              <Person x={0} flip={false} skin={SKIN[i % 4]} hair={HAIR[i % 4]} bg={BG[i][0]} />
              <Person x={120} flip skin={SKIN[(i + 1) % 4]} hair={HAIR[(i + 2) % 4]} bg={BG[i][1]} />
            </g>
          </g>
        ))}
        <text x="135" y="545" textAnchor="middle" fontFamily="var(--font-dm-serif)" fontSize="17" fill="#431820">Closer, even from here.</text>
        <text x="135" y="572" textAnchor="middle" fontFamily="var(--font-caveat)" fontSize="19" fill="#B31936">Manila ♡ Cebu</text>
        <text x="135" y="596" textAnchor="middle" fontFamily="var(--font-dm-sans)" fontSize="8" letterSpacing="2" fill="#431820" opacity=".6">KLIKILIG</text>
      </svg>
      <figcaption className="mt-2 text-center text-xs text-ink-soft">Sample illustration — not a real photo</figcaption>
    </figure>
  );
}
