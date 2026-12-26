import { getClubStyle } from '../utils/clubColors'

export function JerseyIcon({ shortName, isGk = false, className = 'jersey-svg' }) {
  const club = getClubStyle(shortName)
  const fill = isGk ? '#eab308' : club.primary
  const trim = isGk ? '#111827' : club.accent

  return (
    <svg viewBox="0 0 40 34" className={className} aria-hidden="true">
      <path
        d="M12 3 L4 8 L1 16 L7 19 L10 14 L10 31 L30 31 L30 14 L33 19 L39 16 L36 8 L28 3 C26 6 23 7 20 7 C17 7 14 6 12 3 Z"
        fill={fill}
        stroke="rgba(255,255,255,0.22)"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M13 3.5 C15 6.5 17.5 8 20 8 C22.5 8 25 6.5 27 3.5"
        fill="none"
        stroke={trim}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path d="M10 13.5 L6.5 18.2" stroke={trim} strokeWidth="2" strokeLinecap="round" />
      <path d="M30 13.5 L33.5 18.2" stroke={trim} strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}
