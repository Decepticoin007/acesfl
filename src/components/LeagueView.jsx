import { useState } from 'react'
import { ArrowDown, ArrowUp, Minus, Search, X } from 'lucide-react'
import { formatChip, formatRank } from '../utils/clubColors'

export function LeagueView({
  leagueRows,
  leagueName,
  leagueIdInput,
  setLeagueIdInput,
  onLoadCustomLeague,
  loadingLeague,
  myTeamId,
  classicLeagues,
  activeLeagueId,
  onSelectLeague,
  onJumpToTeam,
}) {
  const [selectedRival, setSelectedRival] = useState(null)

  const handleSubmit = (e) => {
    e.preventDefault()
    if (/^\d+$/.test(leagueIdInput.trim())) {
      onLoadCustomLeague(leagueIdInput.trim())
    }
  }

  return (
    <div>
      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-header">
          <div>
            <h2 className="panel-title">{leagueName || 'Live Mini-League'}</h2>
            <div className="panel-subtitle">
              Real-time standings with provisional bonus, auto-subs &amp; hit deductions
              {leagueRows.length > 0 ? ` · ${leagueRows.length} managers tracked` : ''}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {classicLeagues.length > 0 && (
              <select
                className="select-control"
                value={activeLeagueId}
                onChange={(e) => onSelectLeague(e.target.value)}
                aria-label="Choose mini-league"
              >
                {classicLeagues.map((lg) => (
                  <option key={lg.id} value={String(lg.id)}>
                    {lg.name}
                  </option>
                ))}
              </select>
            )}

            <form className="id-form" onSubmit={handleSubmit}>
              <span className="id-label">League ID</span>
              <input
                className="id-input"
                type="text"
                inputMode="numeric"
                placeholder="e.g. 314"
                value={leagueIdInput}
                onChange={(e) => setLeagueIdInput(e.target.value)}
                aria-label="Custom league ID"
              />
              <button className="btn btn-sm" type="submit" disabled={loadingLeague}>
                <Search size={13} />
              </button>
            </form>
          </div>
        </div>

        {loadingLeague ? (
          <div className="loading-box" style={{ padding: 36 }}>
            <div className="panel-subtitle">Fetching live picks for mini-league managers…</div>
          </div>
        ) : leagueRows.length === 0 ? (
          <div className="loading-box" style={{ padding: 36 }}>
            <div className="panel-subtitle">
              Select a classic league above or enter any League ID (e.g. 314 for Overall Top 50).
            </div>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Live</th>
                  <th>Move</th>
                  <th>Manager</th>
                  <th>Captain</th>
                  <th>Chip</th>
                  <th className="num">Left</th>
                  <th className="num">GW Live</th>
                  <th className="num">Total</th>
                  <th className="num">Gap</th>
                </tr>
              </thead>
              <tbody>
                {leagueRows.map((row) => {
                  const isMe = String(row.entry) === String(myTeamId)
                  const move = row.lastRank > 0 ? row.lastRank - row.liveRank : 0
                  const leaderTotal = leagueRows[0]?.liveTotal ?? row.liveTotal
                  const gap = row.liveTotal - leaderTotal
                  const cap = row.squad?.vicePromoted ? row.squad?.vice : row.squad?.captain

                  return (
                    <tr
                      key={row.entry}
                      className={`clickable ${isMe ? 'is-me' : ''}`}
                      onClick={() => setSelectedRival(row)}
                    >
                      <td className="mono" style={{ fontWeight: 700 }}>{row.liveRank}</td>
                      <td>
                        {move > 0 ? (
                          <span className="rank-delta up"><ArrowUp size={12} />{move}</span>
                        ) : move < 0 ? (
                          <span className="rank-delta down"><ArrowDown size={12} />{Math.abs(move)}</span>
                        ) : (
                          <span className="rank-delta same"><Minus size={12} /></span>
                        )}
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>
                          {row.entry_name}
                          {isMe && <span className="pill pill-emerald" style={{ marginLeft: 6 }}>You</span>}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>{row.player_name}</div>
                      </td>
                      <td style={{ fontSize: 12.5 }}>
                        {cap ? cap.player.web_name : '—'}
                        {row.squad?.vicePromoted && (
                          <span className="pill pill-gold" style={{ marginLeft: 5 }}>VC</span>
                        )}
                      </td>
                      <td>
                        {row.squad?.activeChip ? (
                          <span className="pill pill-gold">{formatChip(row.squad.activeChip)}</span>
                        ) : (
                          <span style={{ color: 'var(--text-dim)' }}>—</span>
                        )}
                      </td>
                      <td className="num" style={{ color: 'var(--text-muted)' }}>
                        {row.squad ? row.squad.toPlayCount + row.squad.liveCount : '—'}
                      </td>
                      <td className="num">
                        <strong>{row.squad ? row.squad.netPoints : row.event_total}</strong>
                        {row.squad?.transferCost > 0 && (
                          <span style={{ color: 'var(--coral)', fontSize: 10.5, marginLeft: 4 }}>
                            (-{row.squad.transferCost})
                          </span>
                        )}
                      </td>
                      <td className="num"><strong>{formatRank(row.liveTotal)}</strong></td>
                      <td className={`num ${gap === 0 ? 'val-pos' : ''}`} style={{ color: gap === 0 ? undefined : 'var(--text-muted)' }}>
                        {gap === 0 ? 'LDR' : gap}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Rival Squad Inspection Modal */}
      {selectedRival && (
        <div className="modal-backdrop" onClick={() => setSelectedRival(null)} role="dialog" aria-modal="true">
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <h3 style={{ margin: 0, fontSize: 16 }}>{selectedRival.entry_name}</h3>
                <div className="panel-subtitle">
                  {selectedRival.player_name} · Live #{selectedRival.liveRank} · {formatRank(selectedRival.liveTotal)} total
                </div>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => setSelectedRival(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              {selectedRival.squad ? (
                <>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Player</th>
                        <th>Role</th>
                        <th className="num">Live</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedRival.squad.picks.map((p) => (
                        <tr key={p.element} style={p.effectiveMultiplier === 0 ? { opacity: 0.55 } : undefined}>
                          <td>
                            <strong>{p.player.web_name}</strong>{' '}
                            <span style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>{p.player.posLabel}</span>
                          </td>
                          <td>
                            {p.is_captain && !p.vicePromoted && <span className="pill pill-gold">C ×{p.effectiveMultiplier}</span>}
                            {p.vicePromoted && <span className="pill pill-gold">VC→C ×{p.effectiveMultiplier}</span>}
                            {p.autoSubIn && <span className="pill pill-emerald">SUB IN</span>}
                            {p.autoSubOut && <span className="pill pill-coral">SUB OUT</span>}
                            {p.effectiveMultiplier === 0 && !p.autoSubOut && <span className="pill pill-muted">Bench</span>}
                          </td>
                          <td className="num">
                            {p.effectiveMultiplier > 0 ? p.effectivePoints * p.effectiveMultiplier : p.effectivePoints}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        onJumpToTeam(String(selectedRival.entry))
                        setSelectedRival(null)
                      }}
                    >
                      Track This Team ID
                    </button>
                  </div>
                </>
              ) : (
                <div className="panel-subtitle">Picks not available for this manager.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
