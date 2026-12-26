import { X } from 'lucide-react'
import { JerseyIcon } from './JerseyIcon'
import { formatPrice } from '../utils/clubColors'

const STAT_LABELS = {
  minutes: 'Minutes Played',
  goals_scored: 'Goals Scored',
  assists: 'Assists',
  clean_sheets: 'Clean Sheet',
  goals_conceded: 'Goals Conceded',
  own_goals: 'Own Goal',
  penalties_saved: 'Penalty Saved',
  penalties_missed: 'Penalty Missed',
  yellow_cards: 'Yellow Card',
  red_cards: 'Red Card',
  saves: 'Saves',
  bonus: 'Official Bonus',
  defensive_contribution: 'Defensive Contrib. (DEFCON)',
}

export function PlayerModal({ pick, index, onClose, onOpenSim }) {
  if (!pick) return null
  const { player, stat, effectivePoints, effectiveMultiplier, simDelta } = pick
  const teamShort = player.teamObj?.short_name || '—'

  const getFixtureTitle = (fx) => {
    if (!fx) return 'Match'
    const home = index.teams.get(fx.team_h)?.short_name || fx.team_h
    const away = index.teams.get(fx.team_a)?.short_name || fx.team_a
    const score = fx.started ? ` ${fx.team_h_score ?? 0}-${fx.team_a_score ?? 0}` : ''
    return `${home} vs ${away}${score}`
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={player.web_name}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <JerseyIcon shortName={teamShort} isGk={player.element_type === 1} />
            <div>
              <h3 style={{ margin: 0, fontSize: 17 }}>{player.first_name} {player.second_name}</h3>
              <div className="panel-subtitle">
                {player.teamObj?.name || 'Club'} · {player.posLabel} · {formatPrice(player.now_cost)}
              </div>
            </div>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 16 }}>
            <div className="kpi-card" style={{ padding: '10px 11px' }}>
              <div className="kpi-label">Live Pts</div>
              <div className="kpi-value" style={{ fontSize: 18 }}>
                {effectivePoints}
                {effectiveMultiplier > 1 && (
                  <span style={{ fontSize: 12, color: 'var(--gold)', marginLeft: 4 }}>
                    ×{effectiveMultiplier}
                  </span>
                )}
              </div>
            </div>
            <div className="kpi-card" style={{ padding: '10px 11px' }}>
              <div className="kpi-label">BPS</div>
              <div className="kpi-value" style={{ fontSize: 18 }}>{stat.bps}</div>
            </div>
            <div className="kpi-card" style={{ padding: '10px 11px' }}>
              <div className="kpi-label">Bonus</div>
              <div className="kpi-value val-gold" style={{ fontSize: 18 }}>
                +{stat.totalBonus}
                {stat.provBonus > 0 && <span style={{ fontSize: 10, marginLeft: 2 }}>p</span>}
              </div>
            </div>
            <div className="kpi-card" style={{ padding: '10px 11px' }}>
              <div className="kpi-label">DEFCON</div>
              <div className="kpi-value val-sky" style={{ fontSize: 18 }}>
                {stat.defconThreshold ? `${stat.defcon}/${stat.defconThreshold}` : '—'}
              </div>
            </div>
          </div>

          {simDelta !== 0 && (
            <div className="insight-item neutral" style={{ marginBottom: 12 }}>
              <div className="insight-label">What-If Active</div>
              <div className="insight-text">
                Simulated adjustment: <strong className="mono">{simDelta > 0 ? `+${simDelta}` : simDelta} pts</strong>
              </div>
            </div>
          )}

          {stat.breakdown.length === 0 ? (
            <div className="panel-subtitle" style={{ padding: '12px 0' }}>
              {stat.isBlank
                ? 'Blank Gameweek — no fixture scheduled.'
                : 'No match events recorded yet for this fixture.'}
            </div>
          ) : (
            stat.breakdown.map((b) => (
              <div key={b.fixtureId} style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--text-muted)' }}>
                  {getFixtureTitle(b.fixture)}
                </div>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th className="num">Value</th>
                      <th className="num">Pts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {b.stats.map((s) => (
                      <tr key={s.identifier}>
                        <td>{STAT_LABELS[s.identifier] || s.identifier}</td>
                        <td className="num">{s.value}</td>
                        <td className={`num ${s.points > 0 ? 'val-pos' : s.points < 0 ? 'val-neg' : ''}`}>
                          {s.points > 0 ? `+${s.points}` : s.points}
                        </td>
                      </tr>
                    ))}
                    {b.provBonus > 0 && (
                      <tr>
                        <td>Provisional Bonus (from BPS)</td>
                        <td className="num">{stat.bps} BPS</td>
                        <td className="num val-gold">+{b.provBonus}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            ))
          )}

          {player.news && (
            <div className="insight-item gold" style={{ marginTop: 10 }}>
              <div className="insight-label">Team News</div>
              <div className="insight-text">{player.news}</div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 16 }}>
            <span className="panel-subtitle mono">
              xG {stat.raw?.expected_goals ?? '0.00'} · xA {stat.raw?.expected_assists ?? '0.00'} · Owned {player.selected_by_percent}%
            </span>
            {onOpenSim && (
              <button className="btn btn-primary btn-sm" onClick={() => { onClose(); onOpenSim() }}>
                Simulate in What-If
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
