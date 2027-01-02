import { useRef, useState } from 'react'
import { Award, Copy, Download, Share2, Trophy, X } from 'lucide-react'
import { shareGeneratedImage, hapticSuccess, hapticTap } from '../lib/capacitorBridge'
import { formatRank } from '../utils/clubColors'
import { AcesLogo } from './AcesLogo'
import { useEscapeKey } from '../lib/useEscapeKey'
import { useFocusTrap } from '../lib/useFocusTrap'

export type ShareCardVariant = 'brag' | 'hindsight' | 'career' | 'podium'

interface ShareCardModalProps {
  open: boolean
  initialVariant?: ShareCardVariant
  onClose: () => void
  entry: any
  gw: number
  mySquad: any
  safetyDelta: number
  hindsight: any
  seasonHindsight: any
  careerStats: {
    bestRank: number | null
    peakPoints: number | null
    seasonsCount: number
    badges: string[]
  }
  leagueName: string
  leagueRows: any[]
}

export function ShareCardModal({
  open,
  initialVariant = 'brag',
  onClose,
  entry,
  gw,
  mySquad,
  safetyDelta,
  hindsight,
  seasonHindsight,
  careerStats,
  leagueName,
  leagueRows,
}: ShareCardModalProps) {
  const [variant, setVariant] = useState<ShareCardVariant>(initialVariant)
  const [exporting, setExporting] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const cardRef = useRef<HTMLDivElement | null>(null)

  useEscapeKey(onClose, open)
  const shareRef = useFocusTrap(open)

  if (!open) return null

  const top3 = (leagueRows || []).slice(0, 3)

  const handleExport = async () => {
    if (!cardRef.current) return
    setExporting(true)
    setToast(null)
    hapticTap('medium')
    try {
      const { toPng } = await import('html-to-image')
      const dataUrl = await toPng(cardRef.current, {
        pixelRatio: 3,
        cacheBust: true,
        backgroundColor: '#22002E',
      })
      const method = await shareGeneratedImage(
        dataUrl,
        `AcesFL — ${entry?.name || 'Matchday Card'}`,
        `Check out my GW${gw} AcesFL stats! #AcesFL #FPL`
      )
      hapticSuccess()
      setToast(
        method === 'download'
          ? 'High-res PNG saved to device!'
          : 'Shared cleanly via native sheet!'
      )
    } catch (err: any) {
      setToast(`Export error: ${err?.message || 'Try again'}`)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Share AcesFL Card"
    >
      <div
        ref={shareRef}
        className="w-full max-w-md glass-sheet rounded-3xl border border-white/15 p-4 text-white max-h-[calc(100dvh-1.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-y-auto flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between">
          <div>
            <h2 className="text-[16px] font-extrabold">One-Tap Story Card</h2>
            <p className="text-[11px] text-[#00FF87] font-semibold">Ad-free PNG export for WhatsApp &amp; IG</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Share Card"
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center cursor-pointer"
          >
            <X size={16} />
          </button>
        </header>

        {/* Variant Switcher */}
        <div role="group" aria-label="Share card format" className="grid grid-cols-4 gap-1 p-1 rounded-full bg-white/10">
          {[
            { id: 'brag', label: 'GW Brag' },
            { id: 'hindsight', label: 'Hindsight' },
            { id: 'career', label: 'Career' },
            { id: 'podium', label: 'Podium' },
          ].map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={variant === v.id}
              onClick={() => {
                hapticTap()
                setVariant(v.id as ShareCardVariant)
              }}
              className={`py-1.5 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                variant === v.id ? 'bg-[#00FF87] text-[#22002E]' : 'text-white/80'
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>

        {/* Exportable Card Canvas */}
        <div
          ref={cardRef}
          className="rounded-2xl bg-gradient-to-b from-[#320042] via-[#22002E] to-[#14001A] p-4 border-2 border-[#00FF87] shadow-2xl flex flex-col gap-3 text-white"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AcesLogo size={32} />
              <div>
                <div className="text-[14px] font-extrabold leading-tight">{entry?.name || 'AcesFL Manager'}</div>
                <div className="text-[10.5px] font-bold text-[#00FF87]">
                  GW{gw} • OR {formatRank(entry?.summary_overall_rank)}
                </div>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-white/10 border border-white/20 font-mono text-[10px] font-bold">
              AcesFL
            </span>
          </div>

          {variant === 'brag' && (
            <>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-white/10 border border-white/15 p-2.5 text-center">
                  <div className="text-[10px] uppercase text-white/70 font-bold">Live GW{gw}</div>
                  <div className="font-mono text-[24px] font-extrabold text-[#00FF87] tabular-nums">
                    {mySquad?.netPoints ?? 0}
                  </div>
                </div>
                <div className="rounded-xl bg-white/10 border border-white/15 p-2.5 text-center">
                  <div className="text-[10px] uppercase text-white/70 font-bold">Safety Delta</div>
                  <div className="font-mono text-[22px] font-extrabold text-white tabular-nums">
                    {safetyDelta >= 0 ? `+${safetyDelta.toFixed(1)}` : safetyDelta.toFixed(1)}
                  </div>
                </div>
                <div className="rounded-xl bg-white/10 border border-white/15 p-2.5 text-center">
                  <div className="text-[10px] uppercase text-white/70 font-bold">Still To Play</div>
                  <div className="font-mono text-[24px] font-extrabold text-white tabular-nums">
                    {mySquad?.toPlayCount ?? 0}
                  </div>
                </div>
              </div>
              <div className="rounded-xl bg-white/10 border border-white/10 p-3 flex items-center justify-between">
                <div>
                  <div className="text-[10px] font-bold text-white/70 uppercase">Top Scorer</div>
                  <div className="text-[14px] font-extrabold">
                    {(() => {
                      const top = [...(mySquad?.picks || [])].sort(
                        (a, b) => b.effectivePoints * b.effectiveMultiplier - a.effectivePoints * a.effectiveMultiplier
                      )[0]
                      return top
                        ? `${top.player.web_name} (${top.effectivePoints * Math.max(1, top.effectiveMultiplier)} pts)`
                        : '—'
                    })()}
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-[#00FF87] text-[#22002E] font-mono text-[11px] font-extrabold">
                  GREEN ARROW
                </span>
              </div>
            </>
          )}

          {variant === 'hindsight' && (
            <>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-white/10 p-2.5 text-center">
                  <div className="text-[10px] text-white/70 font-bold">Your XI</div>
                  <div className="font-mono text-[22px] font-extrabold tabular-nums">
                    {hindsight?.actualNet ?? mySquad?.netPoints ?? 0}
                  </div>
                </div>
                <div className="rounded-xl bg-white/10 p-2.5 text-center border border-[#04F5FF]/40">
                  <div className="text-[10px] text-white/70 font-bold">Optimal XI</div>
                  <div className="font-mono text-[22px] font-extrabold text-[#04F5FF] tabular-nums">
                    {hindsight?.optimalNet ?? 0}
                  </div>
                </div>
                <div className="rounded-xl bg-white/10 p-2.5 text-center border border-[#F59E0B]/50">
                  <div className="text-[10px] text-white/70 font-bold">Bench Regret</div>
                  <div className="font-mono text-[22px] font-extrabold text-[#F59E0B] tabular-nums">
                    -{hindsight?.regretPts ?? 0}
                  </div>
                </div>
              </div>
              <div className="rounded-xl bg-white/10 p-3 text-[12px]">
                Season Total Bench Points Left Behind:{' '}
                <strong className="font-mono text-[#00FF87]">{seasonHindsight?.totalBenchWasted ?? 0} pts</strong> across{' '}
                {seasonHindsight?.gwsPlayed ?? 0} GWs.
              </div>
            </>
          )}

          {variant === 'career' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-white/10 p-2.5">
                  <div className="text-[10px] text-white/70 font-bold uppercase">All-Time Best Rank</div>
                  <div className="font-mono text-[22px] font-extrabold text-[#00FF87] tabular-nums">
                    {careerStats.bestRank ? formatRank(careerStats.bestRank) : '—'}
                  </div>
                </div>
                <div className="rounded-xl bg-white/10 p-2.5">
                  <div className="text-[10px] text-white/70 font-bold uppercase">Peak Season Points</div>
                  <div className="font-mono text-[22px] font-extrabold text-white tabular-nums">
                    {careerStats.peakPoints ? formatRank(careerStats.peakPoints) : '—'}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {careerStats.badges.map((b) => (
                  <span
                    key={b}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FEF3C7] text-[#22002E] text-[10.5px] font-extrabold"
                  >
                    <Award size={11} /> {b}
                  </span>
                ))}
              </div>
            </>
          )}

          {variant === 'podium' && (
            <>
              <div className="text-[11px] font-bold text-[#04F5FF] uppercase tracking-wide text-center">
                {leagueName || 'Mini-League'} • Final Podium
              </div>
              <div className="grid grid-cols-3 gap-2 items-end text-center pt-1">
                {/* 2nd Place */}
                <div className="rounded-t-xl bg-white/15 border border-white/25 p-2 flex flex-col items-center gap-0.5">
                  <Trophy size={15} className="text-white/85" />
                  <div className="text-[11px] font-bold truncate w-full">#2 {top3[1]?.entry_name || '—'}</div>
                  <div className="font-mono text-[11px] text-white/80 tabular-nums">
                    {top3[1]?.liveTotal ?? 0} pts
                  </div>
                </div>
                {/* 1st Place */}
                <div className="rounded-t-xl bg-[#F59E0B] text-[#22002E] p-2.5 flex flex-col items-center gap-0.5 border border-white shadow-lg">
                  <Trophy size={18} />
                  <div className="text-[11.5px] font-extrabold truncate w-full">#1 {top3[0]?.entry_name || '—'}</div>
                  <div className="font-mono text-[11.5px] font-extrabold tabular-nums">
                    {top3[0]?.liveTotal ?? 0} pts
                  </div>
                  <span className="px-1.5 py-0.5 rounded-full bg-[var(--aces-header-start)] text-[#00FF87] text-[9.5px] font-extrabold">
                    CHAMPION
                  </span>
                </div>
                {/* 3rd Place */}
                <div className="rounded-t-xl bg-white/10 border border-[#F59E0B]/50 p-2 flex flex-col items-center gap-0.5">
                  <Trophy size={15} className="text-[#F59E0B]" />
                  <div className="text-[11px] font-bold truncate w-full">#3 {top3[2]?.entry_name || '—'}</div>
                  <div className="font-mono text-[11px] text-white/80 tabular-nums">
                    {top3[2]?.liveTotal ?? 0} pts
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Watermark Footer */}
          <div className="rounded-xl bg-[#00FF87] text-[#22002E] px-3 py-1.5 flex items-center justify-between text-[11px] font-extrabold">
            <span>Generated via AcesFL</span>
            <span>com.acesfl.app</span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleExport}
          disabled={exporting}
          className="w-full py-3 rounded-full bg-[#00FF87] text-[#22002E] font-extrabold text-[13.5px] flex items-center justify-center gap-2 cursor-pointer shadow-lg"
        >
          {exporting ? <Download size={16} className="animate-bounce" /> : <Share2 size={16} />}
          {exporting ? 'Rendering 3x PNG…' : 'Export & Share Card'}
        </button>

        <button
          type="button"
          onClick={async () => {
            hapticTap()
            const topScorer = [...(mySquad?.picks || [])].sort(
              (a: any, b: any) =>
                b.effectivePoints * Math.max(1, b.effectiveMultiplier) -
                a.effectivePoints * Math.max(1, a.effectiveMultiplier)
            )[0]
            const caption = `GW${gw} on AcesFL: ${mySquad?.netPoints ?? 0} pts (${safetyDelta >= 0 ? '+' : ''}${safetyDelta.toFixed(1)} vs league avg)${
              topScorer
                ? ` — ${topScorer.player.web_name} (${topScorer.effectivePoints * Math.max(1, topScorer.effectiveMultiplier)} pts)`
                : ''
            }${mySquad?.toPlayCount ? `, ${mySquad.toPlayCount} still to play` : ''} in ${leagueName || 'my mini-league'}. #AcesFL #FPL`
            try {
              if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(caption)
              } else {
                const ta = document.createElement('textarea')
                ta.value = caption
                document.body.appendChild(ta)
                ta.select()
                document.execCommand('copy')
                ta.remove()
              }
              setToast('Brag caption copied — paste it in the group chat!')
            } catch {
              setToast('Could not copy — long-press to copy manually.')
            }
          }}
          className="w-full py-2.5 rounded-full bg-white/10 border border-white/25 text-white font-extrabold text-[12.5px] flex items-center justify-center gap-2 cursor-pointer"
        >
          <Copy size={14} /> Copy Brag Caption
        </button>

        {toast && <div className="text-center text-[12px] font-bold text-[#00FF87]">{toast}</div>}
      </div>
    </div>
  )
}
