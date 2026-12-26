import { RotateCcw } from 'lucide-react'
import { GOAL_POINTS, CS_POINTS, getSimDeltaForPlayer } from '../lib/liveEngine'

export function WhatIfView({
  mySquad,
  baseSquad,
  eoData,
  simOverrides,
  onUpdateSim,
  onResetSim,
}) {
  if (!mySquad || !baseSquad) return null

  const activeCount = Object.keys(simOverrides).length
  const netDelta = mySquad.netPoints - baseSquad.netPoints

  // Include squad + top 6 unowned high-EO threats so you can simulate rival hauls too
  const ownedIds = new Set(mySquad.picks.map((p) => p.element))
  const topThreats = (eoData?.rows || [])
    .filter((r) => !ownedIds.has(r.id) && r.eo >= 15)
    .sort((a, b) => b.eo - a.eo)
    .slice(0, 6)

  const toggleField = (playerId, field) => {
    const cur = simOverrides[playerId] || {}
    onUpdateSim(playerId, { ...cur, [field]: cur[field] ? 0 : 1 })
  }

  const bumpField = (playerId, field, max = 4) => {
    const cur = simOverrides[playerId] || {}
    const next = ((cur[field] || 0) + 1) % (max + 1)
    onUpdateSim(playerId, { ...cur, [field]: next })
  }

  const cycleBonus = (playerId) => {
    const cur = simOverrides[playerId] || {}
    const next = ((cur.bonus || 0) + 1) % 4
    onUpdateSim(playerId, { ...cur, bonus: next })
  }

  const renderCard = (player, basePts, simPts, badgeText, mult = 0) => {
    const ov = simOverrides[player.id] || {}
    const hasMod = Object.values(ov).some((v) => v > 0)
    const goalVal = GOAL_POINTS[player.element_type] || 4
    const csVal = CS_POINTS[player.element_type] || 0

    return (
      <div key={player.id} className={`sim-card ${hasMod ? 'modified' : ''}`}>
        <div className="sim-card-head">
          <div>
            <strong>{player.web_name}</strong>{' '}
            <span style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>
              {player.teamObj?.short_name} · {player.posLabel}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {badgeText && <span className={`pill ${mult > 0 ? 'pill-emerald' : 'pill-coral'}`}>{badgeText}</span>}
            <span className="mono" style={{ fontSize: 12.5, fontWeight: 700, color: hasMod ? 'var(--sky)' : undefined }}>
              {hasMod ? `${basePts}→${simPts}p` : `${basePts}p`}
            </span>
          </div>
        </div>

        <div className="sim-actions">
          <button
            className={`sim-chip ${ov.goals ? 'active' : ''}`}
            onClick={() => bumpField(player.id, 'goals', 3)}
          >
            Goal{ov.goals ? ` ×${ov.goals}` : ''} (+{goalVal})
          </button>
          <button
            className={`sim-chip ${ov.assists ? 'active' : ''}`}
            onClick={() => bumpField(player.id, 'assists', 3)}
          >
            Ast{ov.assists ? ` ×${ov.assists}` : ''} (+3)
          </button>
          {csVal > 0 && (
            <button
              className={`sim-chip ${ov.cleanSheet ? 'active' : ''}`}
              onClick={() => toggleField(player.id, 'cleanSheet')}
            >
              CS (+{csVal})
            </button>
          )}
          <button
            className={`sim-chip ${ov.bonus ? 'active' : ''}`}
            onClick={() => cycleBonus(player.id)}
          >
            Bonus{ov.bonus ? ` +${ov.bonus}` : ''}
          </button>
          {player.element_type !== 1 && (
            <button
              className={`sim-chip ${ov.defcon ? 'active' : ''}`}
              onClick={() => toggleField(player.id, 'defcon')}
            >
              DEFCON (+2)
            </button>
          )}
          <button
            className={`sim-chip ${ov.played ? 'active' : ''}`}
            onClick={() => toggleField(player.id, 'played')}
          >
            90' (+2)
          </button>
          <button
            className={`sim-chip neg ${ov.yellow ? 'active' : ''}`}
            onClick={() => toggleField(player.id, 'yellow')}
          >
            YC (-1)
          </button>
          <button
            className={`sim-chip neg ${ov.red ? 'active' : ''}`}
            onClick={() => toggleField(player.id, 'red')}
          >
            RC (-3)
          </button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">What-If Matchday Simulator</h2>
            <div className="panel-subtitle">
              Test hypothetical goals, assists, clean sheets, bonus, DEFCON &amp; cards. Updates Pitch, Mini-League &amp; EO instantly.
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className={`pill ${netDelta > 0 ? 'pill-emerald' : netDelta < 0 ? 'pill-coral' : 'pill-muted'}`}>
              Live {baseSquad.netPoints} → Sim {mySquad.netPoints} ({netDelta >= 0 ? `+${netDelta}` : netDelta})
            </span>
            <button className="btn btn-ghost btn-sm" onClick={onResetSim} disabled={activeCount === 0}>
              <RotateCcw size={13} /> Reset
            </button>
          </div>
        </div>
      </div>

      <h3 className="kpi-label" style={{ margin: '0 0 10px 2px' }}>Your Squad</h3>
      <div className="sim-grid" style={{ marginBottom: 22 }}>
        {baseSquad.picks.map((p) => {
          const badge = p.is_captain && !p.vicePromoted
            ? `C ×${p.effectiveMultiplier}`
            : p.vicePromoted
            ? `VC ×${p.effectiveMultiplier}`
            : p.effectiveMultiplier === 0
            ? 'Bench'
            : ''
          const simPts = p.stat.livePoints + getSimDeltaForPlayer(p.player, simOverrides[p.player.id])
          return renderCard(p.player, p.stat.livePoints, simPts, badge, p.effectiveMultiplier)
        })}
      </div>

      {topThreats.length > 0 && (
        <>
          <h3 className="kpi-label" style={{ margin: '0 0 10px 2px' }}>High-EO Unowned Threats</h3>
          <div className="sim-grid">
            {topThreats.map((t) => {
              const basePts = t.stat?.livePoints ?? 0
              const simPts = basePts + getSimDeltaForPlayer(t.player, simOverrides[t.player.id])
              return renderCard(t.player, basePts, simPts, `${t.eo.toFixed(0)}% EO`, 0)
            })}
          </div>
        </>
      )}
    </div>
  )
}
