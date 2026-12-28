import { JerseyIcon } from './JerseyIcon'

interface PlayerAvatarProps {
  player: {
    photo?: string
    web_name?: string
    element_type?: number
    teamObj?: { short_name?: string } | null
  }
  size?: number
  ringState?: 'mint' | 'cyan' | 'magenta' | 'gold' | 'default'
  pulse?: boolean
  className?: string
}

export function PlayerAvatar({
  player,
  size = 46,
  ringState = 'default',
  pulse = false,
  className = '',
}: PlayerAvatarProps) {
  const teamShort = player?.teamObj?.short_name || '—'
  const isGk = player?.element_type === 1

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

  // Prefer the player's portrait photo when the data provides one.
  if (player?.photo) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`relative rounded-full overflow-hidden shrink-0 shadow-md ${ringClass} ${className}`}
      >
        <img
          src={player.photo}
          alt={player.web_name || 'Player portrait'}
          draggable={false}
          className="w-full h-full object-cover"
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
        <JerseyIcon shortName={teamShort} isGk={isGk} />
      </div>
    </div>
  )
}
