import { useState } from 'react'
import { ArrowLeftRight, LayoutGrid, List } from 'lucide-react'
import { JerseyIcon } from './JerseyIcon'

function formatOpponentLabel(stat, player, index) {
  if (!stat || stat.isBlank) return 'BLANK'
  return stat.teamFixtures
    .map((fx) => {
      const isHome = fx.team_h === player.team
      const oppId = isHome ? fx.team_a : fx.team_h
      const opp = index.teams.get(oppId)?.short_name || '?'
      if (fx.started && !fx.finished && !fx.finished_provisional) {
        return `${opp} ${fx.minutes}'`
      }
      if (fx.finished || fx.finished_provisional) {
        return `${opp} (${fx.team_h_score ?? 0}-${fx.team_a_score ?? 0})`
      }
      return `${opp} (${isHome ? 'H' : 'A'})`
    })
    .join(' · ')
}

function PlayerCard({ pick, index, onSelect }) {
  const { player, stat, effectivePoints, effectiveMultiplier, autoSubIn, autoSubOut, vicePromoted, simDelta, status } = pick
  const teamShort = player.teamObj?.short_name || '—'
  const showPts = effectiveMultiplier > 0 ? effectivePoints * effectiveMultiplier : effectivePoints
  const oppLabel = formatOpponentLabel(stat, player, index)

  const classes = ['player-node']
  if (autoSubOut) classes.push('subbed-out')
  if (autoSubIn) classes.push('subbed-in')
  if (simDelta !== 0) classes.push('is-simmed')

  return (
    <button
      type="button"
      className={classes.join(' ')}
      onClick={() => onSelect(pick)}
      aria-label={`${player.web_name} ${showPts} points`}
    >
      <div className="node-badges">
        <div>
          {(pick.is_captain && !vicePromoted) && (
            <span className={`armband ${effectiveMultiplier === 3 ? 'tc' : ''}`}>C</span>
          )}
          {vicePromoted && (
            <span className={`armband ${effectiveMultiplier === 3 ? 'tc' : ''}`}>VC</span>
          )}
          {pick.is_vice_captain && !vicePromoted && (
            <span className="armband vice">V</span>
          )}
        </div>
        <span className={`status-pip ${status}`} title={status} />
      </div>

      <JerseyIcon shortName={teamShort} isGk={player.element_type === 1} />
      <div className="node-name">{player.web_name}</div>
      <div className="node-pts-row">
        <span className="node-pts">
          {status === 'upcoming' && stat.minutes === 0 && simDelta === 0 ? '—' : showPts}
        </span>
        {stat.provBonus > 0 && (
          <span className="node-prov" title="Provisional bonus included">
            +{stat.provBonus * (effectiveMultiplier || 1)}b
          </span>
        )}
        {simDelta !== 0 && (
          <span className="node-prov" style={{ color: 'var(--sky)' }}>sim</span>
        )}
      </div>
      <div className="node-opp">{oppLabel}</div>
      {stat.defconThreshold && stat.defcon > 0 && (
        <div className="node-defcon">
          DC {stat.defcon}/{stat.defconThreshold}
        </div>
      )}
    </button>
  )
}

export function PitchView({ squad, index, insights, sampleLabel, onSelectPlayer }) {
  const [viewMode, setViewMode] = useState('pitch')
  if (!squad) return null

  const gks = squad.starters.filter((p) => p.player.element_type === 1)
  const defs = squad.starters.filter((p) => p.player.element_type === 2)
  const mids = squad.starters.filter((p) => p.player.element_type === 3)
  const fwds = squad.starters.filter((p) => p.player.element_type === 4)

  return (
    <div className="pitch-layout">
      <div>
        <div className="pitch-toolbar">
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
            Formation <strong className="mono" style={{ color: 'var(--text)' }}>
              {defs.length}-{mids.length}-{fwds.length}
            </strong>
            <span style={{ marginLeft: 10 }}>
              Tap any player for BPS, DEFCON &amp; event breakdown
            </span>
          </div>
          <div className="segmented" role="tablist" aria-label="Squad view mode">
            <button
              className={`seg-btn ${viewMode === 'pitch' ? 'active' : ''}`}
              onClick={() => setViewMode('pitch')}
            >
              <LayoutGrid size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
              Pitch
            </button>
            <button
              className={`seg-btn ${viewMode === 'list' ? 'active' : ''}`}
              onClick={() => setViewMode('list')}
            >
              <List size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />
              List
            </button>
          </div>
        </div>

        {viewMode === 'pitch' ? (
          <>
            <div className="pitch-board">
              <div className="pitch-lines" aria-hidden="true">
                <div className="pitch-box-top" />
                <div className="pitch-halfway" />
                <div className="pitch-circle" />
                <div className="pitch-box-bot" />
              </div>

              <div className="pitch-row">
                {gks.map((p) => (
                  <PlayerCard key={p.element} pick={p} index={index} onSelect={onSelectPlayer} />
                ))}
              </div>
              <div className="pitch-row">
                {defs.map((p) => (
                  <PlayerCard key={p.element} pick={p} index={index} onSelect={onSelectPlayer} />
                ))}
              </div>
              <div className="pitch-row">
                {mids.map((p) => (
                  <PlayerCard key={p.element} pick={p} index={index} onSelect={onSelectPlayer} />
                ))}
              </div>
              <div className="pitch-row">
                {fwds.map((p) => (
                  <PlayerCard key={p.element} pick={p} index={index} onSelect={onSelectPlayer} />
                ))}
              </div>
            </div>

            <div className="bench-strip">
              <div className="bench-header">
                <span>Bench {squad.activeChip === 'bboost' ? '(Bench Boost Active — All Scoring)' : ''}</span>
                <span className="mono">{squad.benchPoints} pts</span>
              </div>
              <div className="bench-row">
                {squad.bench.map((p, i) => (
                  <div key={p.element} className="bench-slot">
                    <div className="bench-slot-label">
                      {i === 0 ? 'GKP' : `SUB ${i}`}
                      {p.autoSubIn && <span style={{ color: 'var(--gold)', marginLeft: 4 }}>IN</span>}
                    </div>
                    <PlayerCard pick={p} index={index} onSelect={onSelectPlayer} />
                  </div>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="panel">
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>Pos</th>
                    <th>Fixture</th>
                    <th className="num">Min</th>
                    <th className="num">BPS</th>
                    <th className="num">Bonus</th>
                    <th className="num">DEFCON</th>
                    <th className="num">Pts</th>
                  </tr>
                </thead>
                <tbody>
                  {[...squad.starters, ...squad.bench].map((p) => {
                    const isBench = p.position > 11
                    const mult = p.effectiveMultiplier
                    return (
                      <tr
                        key={p.element}
                        className="clickable"
                        onClick={() => onSelectPlayer(p)}
                        style={isBench && !p.autoSubIn ? { opacity: 0.68 } : undefined}
                      >
                        <td>
                          <strong>{p.player.web_name}</strong>{' '}
                          <span style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>
                            {p.player.teamObj?.short_name}
                          </span>
                          {p.is_captain && !p.vicePromoted && (
                            <span className="pill pill-gold" style={{ marginLeft: 6 }}>C</span>
                          )}
                          {p.vicePromoted && (
                            <span className="pill pill-gold" style={{ marginLeft: 6 }}>VC→C</span>
                          )}
                          {p.autoSubIn && (
                            <span className="pill pill-gold" style={{ marginLeft: 6 }}>SUB IN</span>
                          )}
                          {p.autoSubOut && (
                            <span className="pill pill-coral" style={{ marginLeft: 6 }}>SUB OUT</span>
                          )}
                        </td>
                        <td>{p.player.posLabel}</td>
                        <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          {formatOpponentLabel(p.stat, p.player, index)}
                        </td>
                        <td className="num">{p.effectiveMinutes}</td>
                        <td className="num">{p.stat.bps}</td>
                        <td className="num val-gold">
                          {p.stat.totalBonus > 0 ? `+${p.stat.totalBonus}${p.stat.provBonus > 0 ? 'p' : ''}` : '—'}
                        </td>
                        <td className="num val-sky">
                          {p.stat.defconThreshold ? `${p.stat.defcon}/${p.stat.defconThreshold}` : '—'}
                        </td>
                        <td className="num">
                          <strong>{mult > 0 ? p.effectivePoints * mult : p.effectivePoints}</strong>
                          {mult > 1 && <span style={{ color: 'var(--gold)', fontSize: 10.5 }}> (×{mult})</span>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Sidebar: Zero-cost Algorithmic Live Insights */}
      <aside className="panel">
        <div className="panel-header" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
          <div style={{ minWidth: 0 }}>
            <h2 className="panel-title">Live Insights</h2>
            <div
              className="panel-subtitle"
              style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              title={`Rule-based vs ${sampleLabel}`}
            >
              Rule-based vs {sampleLabel}
            </div>
          </div>
          <span className="pill pill-emerald" style={{ flexShrink: 0 }}>$0 Engine</span>
        </div>
        <div className="panel-body">
          <div className="insights-list">
            {insights.length === 0 ? (
              <div className="panel-subtitle">Insights appear as fixtures kick off or a mini-league loads.</div>
            ) : (
              insights.map((ins, i) => (
                <div key={i} className={`insight-item ${ins.tone}`}>
                  <div className="insight-label">{ins.label}</div>
                  <div className="insight-text">{ins.text}</div>
                </div>
              ))
            )}
          </div>

          {squad.subLog.length > 0 && (
            <div className="sub-log">
              <div className="kpi-label" style={{ marginBottom: 6 }}>
                <ArrowLeftRight size={12} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                Provisional Auto-Subs
              </div>
              {squad.subLog.map((s, idx) => (
                <div key={idx} className="sub-log-item">
                  <span>
                    <strong className="val-pos">{s.in.player.web_name}</strong>
                    <span style={{ color: 'var(--text-dim)', margin: '0 5px' }}>for</span>
                    <span>{s.out.player.web_name}</span>
                  </span>
                  <span className="mono val-gold">+{s.in.effectivePoints}</span>
                </div>
              ))}
            </div>
          )}

          <div className="sub-log">
            <div className="kpi-label" style={{ marginBottom: 6 }}>Legend</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontSize: 11.5, color: 'var(--text-muted)' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="status-pip live" style={{ marginTop: 0 }} /> Playing Live
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="status-pip done" style={{ marginTop: 0 }} /> Finished
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="status-pip upcoming" style={{ marginTop: 0 }} /> Yet to Play
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="node-prov">+3b</span> Prov. Bonus
              </span>
            </div>
          </div>
        </div>
      </aside>
    </div>
  )
}
