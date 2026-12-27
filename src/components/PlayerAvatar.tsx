import { useState } from 'react'
import { getPlayerCutoutUrl } from '../lib/fplApi'
import { JerseyIcon } from './JerseyIcon'

interface PlayerAvatarProps {
  player: {
    photo?: string
    web_name?: string
    element_type?: number
    teamObj?: { short_name?: string } | null
  }
  size?: number
  cutoutSize?: '110x140' | '250x250'
  ringState?: 'mint' | 'cyan' | 'magenta' | 'gold' | 'default'
  pulse?: boolean
  className?: string
}

export function PlayerAvatar({
  player,
  size = 46,
  cutoutSize = '110x140',
  ringState = 'default',
  pulse = false,
  className = '',
}: PlayerAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false)
  const url = getPlayerCutoutUrl(player?.photo, cutoutSize)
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

  return (
    <div
      style={{ width: size, height: size }}
      className={`relative rounded-full overflow-hidden bg-[#22002E] flex items-center justify-center shrink-0 shadow-md ${ringClass} ${
        pulse ? 'goal-pulse-ring' : ''
      } ${className}`}
    >
      {!imgFailed && url ? (
        <img
          src={url}
          alt={player?.web_name || 'Player'}
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover object-top scale-105"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-[#320042]/90 p-1.5">
          <JerseyIcon shortName={teamShort} isGk={isGk} />
        </div>
      )}
    </div>
  )
}
