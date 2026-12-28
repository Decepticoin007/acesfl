// Custom Geometric Ace Spade + Crown + Pitch Line SVG Mark for AcesFL
export function AcesLogo({ size = 36, className = '' }: { size?: number; className?: string }) {
  return (
    <div
      style={{ width: size, height: size }}
      className={`rounded-[10px] bg-[var(--aces-header-start)] border border-[#00FF87]/45 flex items-center justify-center shrink-0 shadow-sm ${className}`}
      aria-label="AcesFL Logo"
    >
      <svg
        width={Math.round(size * 0.66)}
        height={Math.round(size * 0.66)}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {/* Electric Mint Crown Peaks */}
        <path d="M4.5 7.5L8 3.8L12 7L16 3.8L19.5 7.5H4.5Z" fill="#00FF87" />
        {/* Pure White Ace Spade Body */}
        <path
          d="M12 8.5C9 11.2 5.5 13.6 5.5 16.5C5.5 18.4 7 19.7 8.8 19.7C10 19.7 11 19 11.5 18.2L10.4 21.5H13.6L12.5 18.2C13 19 14 19.7 15.2 19.7C17 19.7 18.5 18.4 18.5 16.5C18.5 13.6 15 11.2 12 8.5Z"
          fill="#FFFFFF"
        />
        {/* Crisp Pitch Halfway Line & Center Circle */}
        <line x1="7.2" y1="15.5" x2="16.8" y2="15.5" stroke="#320042" strokeWidth="1.25" />
        <circle cx="12" cy="15.5" r="1.7" stroke="#320042" strokeWidth="1.2" fill="#00FF87" />
      </svg>
    </div>
  )
}
