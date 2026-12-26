import { useMemo, useState } from 'react'
import { ArrowRight, Calendar, Sparkles, Target, Zap } from 'lucide-react'
import { formatPrice } from '../utils/clubColors'

function fdrColorClass(fdr) {
  if (fdr <= 2) return 'fdr-easy'
  if (fdr === 3) return 'fdr-mid'
  if (fdr === 4) return 'fdr-hard'
  return 'fdr-very-hard'
}

export function PlannerView({
  projections,
  optResult,
  teamRating,
  chipRecs,
  chipStatus,
  freeTransfers,
  onChangeFreeTransfers,
  bankTenths,
  teams,
  mySquadIds,
}) {
  const [subTab, setSubTab] = useState('optimizer')
  const [posFilter, setPosFilter] = useState('ALL')
  const [search, setSearch] = useState('')
  const [sortKey, setSortKey] = useState('totalXp')

  const ownedSet = useMemo(() => new Set(mySquadIds || []), [mySquadIds])
  const gws = projections?.gws || []

  const filteredXp = useMemo(() => {
    let rows = projections?.list || []
    if (posFilter !== 'ALL') {
      rows = rows.filter((r) => r.player.posLabel === posFilter)
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      rows = rows.filter(
        (r) =>
          r.player.web_name.toLowerCase().includes(q) ||
          (r.player.teamObj?.short_name || '').toLowerCase().includes(q)
      )
    }
    const sorted = [...rows].sort((a, b) => {
      if (sortKey === 'nextXp') return b.nextXp - a.nextXp
      if (sortKey === 'value') return b.valuePerMillion - a.valuePerMillion
      return b.totalXp - a.totalXp
    })
    return sorted.slice(0, 60)
  }, [projections, posFilter, search, sortKey])

  const tickerRows = useMemo(() => {
    if (!teams?.length || !projections?.teamFixturesByGw) return []
    return teams
      .map((team) => {
        const tMap = projections.teamFixturesByGw.get(team.id)
        const cells = gws.map((gw) => tMap?.get(gw) || [])
        const totalDiff = cells.reduce(
          (sum, fxs) => sum + (fxs.length === 0 ? 5.5 : fxs.reduce((s, f) => s + f.difficulty, 0) / fxs.length),
          0
        )
        const dgwCount = cells.filter((c) => c.length > 1).length
        return { team, cells, totalDiff, dgwCount }
      })
      .sort((a, b) => a.totalDiff - b.totalDiff)
  }, [teams, projections, gws])

  if (!projections || gws.length === 0) {
    return (
      <div className="panel">
        <div className="loading-box" style={{ padding: 36 }}>
          <div className="panel-subtitle">Building multi-gameweek xP projections &amp; optimizer…</div>
        </div>
      </div>
    )
  }

  return (
    <div>
      {/* Team Rater Strip */}
      {teamRating && (
        <div className="kpi-grid" style={{ marginBottom: 16 }}>
          <div className="kpi-card">
            <div className="kpi-label">Team Rating</div>
            <div className={`kpi-value ${teamRating.score >= 80 ? 'val-pos' : teamRating.score >= 65 ? 'val-gold' : 'val-neg'}`}>
              {teamRating.score}<span style={{ fontSize: 13, color: 'var(--text-dim)' }}>/100</span>
            </div>
            <div className="kpi-sub">GW{gws[0]} projection score</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">GW{gws[0]} xP</div>
            <div className="kpi-value val-pos">{teamRating.nextGwXp.toFixed(1)}</div>
            <div className="kpi-sub">Optimal XI + Captain</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Best Captain</div>
            <div className="kpi-value" style={{ fontSize: 17, lineHeight: 1.4 }}>
              {teamRating.captain?.player?.web_name || '—'}
            </div>
            <div className="kpi-sub">
              {teamRating.captain ? `${(teamRating.captain.gwScores[gws[0]] || 0).toFixed(1)} xP · VC ${teamRating.vice?.player?.web_name || '—'}` : '—'}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Avg FDR (3 GW)</div>
            <div className="kpi-value">{teamRating.avgFdr.toFixed(2)}</div>
            <div className="kpi-sub">Lower = easier run</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Minutes Safety</div>
            <div className="kpi-value">{teamRating.minutesSafety}%</div>
            <div className="kpi-sub">
              {teamRating.flagged.length > 0 ? `${teamRating.flagged.length} flagged player(s)` : 'All starters fit'}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Free Transfers</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
              <select
                className="select-control"
                style={{ padding: '4px 8px', fontFamily: 'var(--font-mono)', fontWeight: 700 }}
                value={freeTransfers}
                onChange={(e) => onChangeFreeTransfers(Number(e.target.value))}
                aria-label="Free transfers available"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>{n} FT</option>
                ))}
              </select>
            </div>
            <div className="kpi-sub">Bank {formatPrice(bankTenths)}</div>
          </div>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="pitch-toolbar" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
        <div className="segmented" role="tablist" aria-label="Planner views">
          <button className={`seg-btn ${subTab === 'optimizer' ? 'active' : ''}`} onClick={() => setSubTab('optimizer')}>
            <Zap size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
            Transfers
          </button>
          <button className={`seg-btn ${subTab === 'xp' ? 'active' : ''}`} onClick={() => setSubTab('xp')}>
            <Target size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
            xP Board
          </button>
          <button className={`seg-btn ${subTab === 'ticker' ? 'active' : ''}`} onClick={() => setSubTab('ticker')}>
            <Calendar size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
            Fixture Ticker
          </button>
          <button className={`seg-btn ${subTab === 'chips' ? 'active' : ''}`} onClick={() => setSubTab('chips')}>
            <Sparkles size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
            Chip Plan
          </button>
        </div>
        <div className="panel-subtitle">
          Horizon: <strong className="mono">GW{gws[0]}–GW{gws[gws.length - 1]}</strong> · In-browser $0 solver
        </div>
      </div>

      {/* 1. Transfer Optimizer */}
      {subTab === 'optimizer' && optResult && (
        <div className="two-col">
          <div>
            <div className="panel" style={{ marginBottom: 16 }}>
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Best 1-Transfer Moves (5-GW Horizon)</h2>
                  <div className="panel-subtitle">
                    Baseline squad xP: <strong className="mono">{optResult.baseXp.toFixed(1)}</strong> · Respects budget &amp; max 3 per club
                  </div>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Move</th>
                      <th className="num">Hit</th>
                      <th className="num">Bank Left</th>
                      <th className="num">GW{gws[0]}</th>
                      <th className="num">5GW Net</th>
                    </tr>
                  </thead>
                  <tbody>
                    {optResult.singleMoves.length === 0 ? (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>
                          No clear upgrade found — rolling your transfer is optimal!
                        </td>
                      </tr>
                    ) : (
                      optResult.singleMoves.map((m, i) => (
                        <tr key={i}>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span className="val-neg" style={{ fontWeight: 600 }}>
                                {m.outs[0].player.web_name}
                              </span>
                              <ArrowRight size={13} style={{ color: 'var(--text-dim)' }} />
                              <span className="val-pos" style={{ fontWeight: 700 }}>
                                {m.ins[0].player.web_name}
                              </span>
                              <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                                ({m.ins[0].player.teamObj?.short_name}, {formatPrice(m.ins[0].player.now_cost)})
                              </span>
                            </div>
                          </td>
                          <td className="num" style={{ color: m.hit > 0 ? 'var(--coral)' : 'var(--text-dim)' }}>
                            {m.hit > 0 ? `-${m.hit}` : 'Free'}
                          </td>
                          <td className="num">{formatPrice(m.remainingBank)}</td>
                          <td className={`num ${m.nextGwGain >= 0 ? 'val-pos' : 'val-neg'}`}>
                            {m.nextGwGain >= 0 ? `+${m.nextGwGain.toFixed(1)}` : m.nextGwGain.toFixed(1)}
                          </td>
                          <td className={`num ${m.netGain >= 0 ? 'val-pos' : 'val-neg'}`}>
                            <strong>{m.netGain >= 0 ? `+${m.netGain.toFixed(1)}` : m.netGain.toFixed(1)}</strong>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2 className="panel-title">Best 2-Transfer Combos (Including Hit Math)</h2>
                  <div className="panel-subtitle">
                    Shows when a double move or -4 hit pays back over the next 5 Gameweeks
                  </div>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Double Move</th>
                      <th className="num">Hit</th>
                      <th className="num">GW{gws[0]}</th>
                      <th className="num">5GW Net</th>
                    </tr>
                  </thead>
                  <tbody>
                    {optResult.doubleMoves.length === 0 ? (
                      <tr>
                        <td colSpan={4} style={{ textAlign: 'center', padding: 20, color: 'var(--text-muted)' }}>
                          No double-transfer combination beats the hit threshold right now.
                        </td>
                      </tr>
                    ) : (
                      optResult.doubleMoves.map((m, i) => (
                        <tr key={i}>
                          <td>
                            <div style={{ fontSize: 12.5 }}>
                              <span className="val-neg">{m.outs.map((o) => o.player.web_name).join(' + ')}</span>
                              <ArrowRight size={12} style={{ margin: '0 6px', verticalAlign: '-1px', color: 'var(--text-dim)' }} />
                              <strong className="val-pos">{m.ins.map((x) => x.player.web_name).join(' + ')}</strong>
                            </div>
                          </td>
                          <td className="num" style={{ color: m.hit > 0 ? 'var(--coral)' : 'var(--text-dim)' }}>
                            {m.hit > 0 ? `-${m.hit}` : 'Free'}
                          </td>
                          <td className={`num ${m.nextGwGain >= 0 ? 'val-pos' : 'val-neg'}`}>
                            {m.nextGwGain >= 0 ? `+${m.nextGwGain.toFixed(1)}` : m.nextGwGain.toFixed(1)}
                          </td>
                          <td className="num val-pos">
                            <strong>+{m.netGain.toFixed(1)}</strong>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <aside className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Squad Weak Links</h2>
                <div className="panel-subtitle">Lowest 5-GW projected xP</div>
              </div>
            </div>
            <div className="panel-body">
              {optResult.weakLinks.map((w) => (
                <div key={w.row.id} className="cap-row">
                  <div>
                    <strong>{w.row.player.web_name}</strong>
                    <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                      {w.row.player.teamObj?.short_name} · {w.row.player.posLabel} · {formatPrice(w.row.player.now_cost)}
                    </div>
                  </div>
                  <span className="mono val-neg" style={{ fontWeight: 700 }}>
                    {w.horizonXp.toFixed(1)} xP
                  </span>
                </div>
              ))}
              {teamRating?.flagged?.length > 0 && (
                <div className="insight-item gold" style={{ marginTop: 14 }}>
                  <div className="insight-label">Injury / Rotation Watch</div>
                  <div className="insight-text">
                    {teamRating.flagged.map((f) => `${f.player.web_name} (${f.player.chance_of_playing_next_round}%)`).join(', ')}
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* 2. Expected Points Board */}
      {subTab === 'xp' && (
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Expected Points (xP) Board</h2>
              <div className="panel-subtitle">Built from per-90 xG, xA, Poisson CS, DEFCON/90, minutes &amp; FDR</div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                className="select-control"
                style={{ maxWidth: 160 }}
                type="text"
                placeholder="Search player…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search player projections"
              />
              <select className="select-control" value={posFilter} onChange={(e) => setPosFilter(e.target.value)}>
                <option value="ALL">All Pos</option>
                <option value="GKP">GKP</option>
                <option value="DEF">DEF</option>
                <option value="MID">MID</option>
                <option value="FWD">FWD</option>
              </select>
              <select className="select-control" value={sortKey} onChange={(e) => setSortKey(e.target.value)}>
                <option value="totalXp">Sort: {gws.length}-GW xP</option>
                <option value="nextXp">Sort: GW{gws[0]} xP</option>
                <option value="value">Sort: Value (xP/£m)</option>
              </select>
            </div>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Player</th>
                  <th className="num">Price</th>
                  {gws.slice(0, 5).map((gw) => (
                    <th key={gw} className="num">GW{gw}</th>
                  ))}
                  <th className="num">Total</th>
                  <th className="num">xP/£m</th>
                  <th className="num">xG/xA</th>
                </tr>
              </thead>
              <tbody>
                {filteredXp.map((r) => (
                  <tr key={r.id} className={ownedSet.has(r.id) ? 'is-me' : undefined}>
                    <td>
                      <strong>{r.player.web_name}</strong>{' '}
                      <span style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>
                        {r.player.teamObj?.short_name} · {r.player.posLabel}
                      </span>
                      {ownedSet.has(r.id) && <span className="pill pill-emerald" style={{ marginLeft: 6 }}>Own</span>}
                    </td>
                    <td className="num">{formatPrice(r.player.now_cost)}</td>
                    {gws.slice(0, 5).map((gw) => (
                      <td key={gw} className="num" style={{ color: 'var(--text-muted)' }}>
                        {(r.gwScores[gw] || 0).toFixed(1)}
                      </td>
                    ))}
                    <td className="num val-pos"><strong>{r.totalXp.toFixed(1)}</strong></td>
                    <td className="num">{r.valuePerMillion.toFixed(2)}</td>
                    <td className="num" style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>
                      {r.xg90.toFixed(2)}/{r.xa90.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Fixture Ticker */}
      {subTab === 'ticker' && (
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">6-Gameweek Fixture Difficulty Ticker</h2>
              <div className="panel-subtitle">Sorted from easiest upcoming run to toughest · Caps = Home, lowercase = Away</div>
            </div>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Club</th>
                  {gws.map((gw) => (
                    <th key={gw} style={{ textAlign: 'center' }}>GW{gw}</th>
                  ))}
                  <th className="num">Diff</th>
                </tr>
              </thead>
              <tbody>
                {tickerRows.map(({ team, cells, totalDiff }) => (
                  <tr key={team.id}>
                    <td><strong>{team.name}</strong></td>
                    {cells.map((fxs, i) => (
                      <td key={i} style={{ padding: '6px 5px', textAlign: 'center' }}>
                        {fxs.length === 0 ? (
                          <span className="fdr-cell fdr-blank">BGW</span>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                            {fxs.map((fx) => (
                              <span key={fx.id} className={`fdr-cell ${fdrColorClass(fx.difficulty)}`}>
                                {fx.isHome ? fx.oppShort.toUpperCase() : fx.oppShort.toLowerCase()}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                    ))}
                    <td className="num" style={{ color: 'var(--text-muted)' }}>{totalDiff.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. Chip Plan */}
      {subTab === 'chips' && (
        <div>
          <div className="panel" style={{ marginBottom: 16 }}>
            <div className="panel-header">
              <div>
                <h2 className="panel-title">2026/27 Chip Strategy Advisor</h2>
                <div className="panel-subtitle">
                  Active set: <strong>Set {chipStatus?.activeSet || 1}</strong> ({chipStatus?.activeSet === 2 ? 'GW20–GW38' : 'GW1–GW19'}) ·
                  {chipStatus?.activeSet === 1 ? ' Set 2 unlocks automatically at GW20' : ' Final chip set for the season'}
                </div>
              </div>
            </div>
          </div>

          <div className="sim-grid">
            {(chipRecs || []).map((rec) => (
              <div key={rec.chip} className="sim-card" style={{ borderColor: rec.available ? 'rgba(16,185,129,0.35)' : undefined }}>
                <div className="sim-card-head">
                  <strong style={{ fontSize: 15 }}>{rec.name}</strong>
                  <span className={`pill ${rec.available ? 'pill-emerald' : 'pill-muted'}`}>
                    {rec.status}
                  </span>
                </div>
                <div style={{ fontSize: 13, marginBottom: 8 }}>
                  Target Window: <strong className="mono val-gold">GW{rec.bestGw}</strong>
                  {rec.expectedGain > 0 && (
                    <span style={{ color: 'var(--text-muted)', marginLeft: 8 }}>
                      (~+{rec.expectedGain.toFixed(1)} xP)
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{rec.reason}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
