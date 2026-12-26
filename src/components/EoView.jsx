import { useState } from 'react'

export function EoView({ eoData, sampleLabel }) {
  const [filter, setFilter] = useState('all')

  if (!eoData || eoData.sampleSize === 0) {
    return (
      <div className="panel">
        <div className="loading-box" style={{ padding: 40 }}>
          <div className="panel-subtitle">
            Load a mini-league (or Top 50 Overall) to compute Effective Ownership, Threats &amp; Differentials.
          </div>
        </div>
      </div>
    )
  }

  const filtered = eoData.rows.filter((r) => {
    if (filter === 'threats') return r.diffMult < -0.05
    if (filter === 'diffs') return r.diffMult > 0.05
    return true
  })

  return (
    <div className="two-col">
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Effective Ownership &amp; Rank Swings</h2>
            <div className="panel-subtitle">
              Sample: <strong>{sampleLabel}</strong> ({eoData.sampleSize} managers) · Safety Avg{' '}
              <span className="mono">{eoData.safetyScore.toFixed(1)}</span> · Median{' '}
              <span className="mono">{eoData.medianScore.toFixed(1)}</span>
            </div>
          </div>

          <div className="segmented" role="tablist" aria-label="EO filter">
            <button className={`seg-btn ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
              All
            </button>
            <button className={`seg-btn ${filter === 'threats' ? 'active' : ''}`} onClick={() => setFilter('threats')}>
              Threats
            </button>
            <button className={`seg-btn ${filter === 'diffs' ? 'active' : ''}`} onClick={() => setFilter('diffs')}>
              Differentials
            </button>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Player</th>
                <th className="num">Own %</th>
                <th className="num">EO %</th>
                <th className="num">You</th>
                <th className="num">Pts</th>
                <th className="num">Swing</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, 60).map((r) => {
                const swingClass = r.netSwing > 0.05 ? 'val-pos' : r.netSwing < -0.05 ? 'val-neg' : ''
                return (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.player.web_name}</strong>{' '}
                      <span style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>
                        {r.player.teamObj?.short_name} · {r.player.posLabel}
                      </span>
                      {r.type === 'threat' && (
                        <span className="pill pill-coral" style={{ marginLeft: 6 }}>Threat</span>
                      )}
                      {r.type === 'differential' && (
                        <span className="pill pill-emerald" style={{ marginLeft: 6 }}>Diff</span>
                      )}
                    </td>
                    <td className="num" style={{ color: 'var(--text-muted)' }}>
                      {r.ownedPct.toFixed(0)}%
                    </td>
                    <td className="num">
                      <strong>{r.eo.toFixed(0)}%</strong>
                    </td>
                    <td className="num">{r.myMult > 0 ? `${r.myMult}×` : '—'}</td>
                    <td className="num">{r.pts}</td>
                    <td className={`num ${swingClass}`}>
                      <strong>{r.netSwing > 0 ? `+${r.netSwing.toFixed(1)}` : r.netSwing.toFixed(1)}</strong>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <aside className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Captaincy Share</h2>
            <div className="panel-subtitle">Across {sampleLabel}</div>
          </div>
        </div>
        <div className="panel-body">
          {eoData.captainShares.map((c) => (
            <div key={c.id} className="cap-row">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{c.player.web_name}</div>
                <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                  {c.count} manager{c.count === 1 ? '' : 's'}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div className="bar-track" style={{ width: 80 }}>
                  <div className="bar-fill gold" style={{ width: `${Math.min(100, c.pct)}%` }} />
                </div>
                <span className="mono" style={{ width: 42, textAlign: 'right', fontSize: 12, fontWeight: 600 }}>
                  {c.pct.toFixed(0)}%
                </span>
              </div>
            </div>
          ))}

          <div className="insight-item neutral" style={{ marginTop: 14 }}>
            <div className="insight-label">How Net Swing Works</div>
            <div className="insight-text">
              <span className="mono">(YourMult − EO) × Pts</span>. Positive means the player boosts you relative to the field; negative means they hurt your rank.
            </div>
          </div>
        </div>
      </aside>
    </div>
  )
}
