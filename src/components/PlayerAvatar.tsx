import { useState } from 'react'
import { JerseyIcon } from './JerseyIcon'

interface PlayerAvatarProps {
  player: {
    photo?: string
    code?: number
    web_name?: string
    element_type?: number
    teamObj?: { short_name?: string } | null
  }
  size?: number
  ringState?: 'mint' | 'cyan' | 'magenta' | 'gold' | 'default'
  pulse?: boolean
  className?: string
}

/**
 * FPL bootstrap elements expose `photo` as a bare file name (e.g. "154561.jpg"),
 * while the actual headshot lives at .../players/110x140/p154561.png.
 */
function playerPhotoUrl(photo?: string, code?: number): string | null {
  if (photo && /^https?:\/\//i.test(photo)) return photo
  const raw = photo ? photo.replace(/\.[a-z0-9]+$/i, '') : code != null ? String(code) : ''
  const id = raw.replace(/^p/i, '')
  if (!id) return null
  return `https://resources.premierleague.com/premierleague/photos/players/110x140/p${id}.png`
}

export function PlayerAvatar({
  player,
  size = 46,
  ringState = 'default',
  pulse = false,
  className = '',
}: PlayerAvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const teamShort = player?.teamObj?.short_name || '—'
  const isGk = player?.element_type === 1
  const photoUrl = playerPhotoUrl(player?.photo, player?.code)

  const ringClass =
    ringState === 'mint'
      ? 'border-2 border-[#00FF87]'
      : ringState === 'cyan'
      ? 'border-2 border-[#04F5FF] cyan-ring-glow'
      : ringState === 'magenta'
      ? 'border-2 border-[#FF2882]'
      : ringState === 'gold'
      ? 'border-2 border-[#F59E0B]'
      : 'border-[1.5px] border-white/85'

  // Prefer the player's real FPL portrait, falling back to the jersey icon
  // if the image is missing or fails to load.
  if (photoUrl && failedSrc !== photoUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`relative rounded-full overflow-hidden shrink-0 shadow-md bg-[var(--aces-card-bg)] ${ringClass} ${className}`}
      >
        <img
          src={photoUrl}
          alt={player.web_name || 'Player portrait'}
          draggable={false}
          decoding="async"
          onError={() => setFailedSrc(photoUrl)}
          className="w-full h-full object-cover object-center"
        />
      </div>
    )
  }

  return (
    <div
      style={{ width: size, height: size }}
      className={`relative rounded-full overflow-hidden bg-[var(--aces-header-end)] flex items-center justify-center shrink-0 shadow-md ${ringClass} ${
        pulse ? 'goal-pulse-ring' : ''
      } ${className}`}
    >
      <div className="w-full h-full flex items-center justify-center bg-[var(--aces-header-start)]/90 p-1.5">
        <JerseyIcon shortName={teamShort} isGk={isGk} className="w-full h-full" />
      </div>
    </div>
  )
}
