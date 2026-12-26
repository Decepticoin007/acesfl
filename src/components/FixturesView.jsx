import { useMemo } from 'react'

export function FixturesView({ fixtures, statsMap, provBonusByFixture, index }) {
  const enrichedFixtures = useMemo(() => {
    return (fixtures || []).map((fx) => {
      const home = index.teams.get(fx.team_h)
      const away = index.teams.get(fx.team_a)
      const bpsStat = (fx.stats || []).find((s) => s.identifier === 'bps')
      const provMap = provBonusByFixture.get(fx.id)

      const bpsRows = bpsStat
        ? [...(bpsStat.h || []), ...(bpsStat.a || [])]
            .map((entry) => {
              const p = index.players.get(entry.element)
              const st = statsMap.get(entry.element)
              const officialBonus = st?.bonus || 0
              const provBonus = provMap?.get(entry.element) || 0
              return {
                element: entry.element,
                player: p,
                bps: entry.value,
                bonus: officialBonus + provBonus,
                isProv: provBonus > 0 && officialBonus === 0,
                defcon: st?.defcon || 0,
                defconThreshold: st?.defconThreshold || null,
              }
            })
            .filter((r) => r.player)
            .sort((a, b) => b.bps - a.bps)
            .slice(0, 6)
        : []

      const status = fx.finished
        ? 'FT'
        : fx.finished_provisional
        ? 'FT (Prov)'
        : fx.started
        ? `${fx.minutes}'`
        : new Date(fx.kickoff_time).toLocaleString(undefined, {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })

      return { fx, home, away, bpsRows, status }
    })
  }, [fixtures, statsMap, provBonusByFixture, index])

  // DEFCON leaderboard across started fixtures
  const defconLeaders = useMemo(() => {
    const out = []
    for (const [id, st] of statsMap.entries()) {
      if (!st.defconThreshold || st.defcon <= 0) continue
      const p = index.players.get(id)
      if (!p) continue
      out.push({ id, player: p, defcon: st.defcon, threshold: st.defconThreshold, awarded: st.defconAwarded })
    }
    return out.sort((a, b) => b.defcon - a.defcon).slice(0, 12)
  }, [statsMap, index])

  return (
    <div>
      <div className="fixtures-grid" style={{ marginBottom: 18 }}>
        {enrichedFixtures.map(({ fx, home, away, bpsRows, status }) => {
          const isLive = fx.started && !fx.finished && !fx.finished_provisional
          return (
            <div key={fx.id} className="fixture-card">
              <div className="fixture-head">
                <div className="fx-team">{home?.name || fx.team_h}</div>
                <div className="fx-score-box">
                  <div className="fx-score">
                    {fx.started ? `${fx.team_h_score ?? 0} – ${fx.team_a_score ?? 0}` : 'v'}
                  </div>
                  <div className={`fx-status ${isLive ? 'live' : ''}`}>{status}</div>
                </div>
                <div className="fx-team away">{away?.name || fx.team_a}</div>
              </div>

              <div className="bps-list">
                {bpsRows.length === 0 ? (
                  <div className="panel-subtitle" style={{ textAlign: 'center', padding: '10px 0' }}>
                    Kickoff pending — live BPS &amp; bonus appear automatically
                  </div>
                ) : (
                  bpsRows.map((r) => (
                    <div key={r.element} className="bps-row">
                      <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        <strong>{r.player.web_name}</strong>{' '}
                        <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                          {r.player.teamObj?.short_name}
                        </span>
                      </div>
                      <div className="mono" style={{ textAlign: 'right', color: 'var(--text-muted)' }}>
                        {r.bps}
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        {r.bonus > 0 ? (
                          <span className="pill pill-gold">
                            +{r.bonus}{r.isProv ? 'p' : ''}
                          </span>
                        ) : (
                          <span className="mono" style={{ fontSize: 11, color: 'var(--text-dim)' }}>—</span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )
        })}
      </div>

      {defconLeaders.length > 0 && (
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Defensive Contributions (DEFCON) Leaders</h2>
              <div className="panel-subtitle">
                Threshold: <strong>10</strong> for Defenders · <strong>12</strong> for Midfielders &amp; Forwards (+2 pts)
              </div>
            </div>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Pos</th>
                  <th className="num">DEFCON</th>
                  <th>Progress</th>
                  <th className="num">Bonus Pts</th>
                </tr>
              </thead>
              <tbody>
                {defconLeaders.map((d) => {
                  const pct = Math.min(100, (d.defcon / d.threshold) * 100)
                  const hit = d.defcon >= d.threshold
                  return (
                    <tr key={d.id}>
                      <td>
                        <strong>{d.player.web_name}</strong>{' '}
                        <span style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>
                          {d.player.teamObj?.short_name}
                        </span>
                      </td>
                      <td>{d.player.posLabel}</td>
                      <td className="num">
                        <strong>{d.defcon}</strong> / {d.threshold}
                      </td>
                      <td style={{ width: 150 }}>
                        <div className="bar-track">
                          <div className={`bar-fill ${hit ? '' : 'sky'}`} style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                      <td className="num">
                        {hit || d.awarded ? (
                          <span className="pill pill-emerald">+2 pts</span>
                        ) : (
                          <span style={{ color: 'var(--text-dim)', fontSize: 12 }}>
                            {d.threshold - d.defcon} away
                          </span>
                        )}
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
  )
}
