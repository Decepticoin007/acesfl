import { useState } from 'react'
import { TrendingDown, TrendingUp } from 'lucide-react'
import { formatPrice } from '../utils/clubColors'

function fmtNum(n) {
  const abs = Math.abs(n)
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
  if (abs >= 1_000) return `${(n / 1_000).toFixed(1)}k`
  return String(n)
}

export function PricesView({ priceData, mySquadIds }) {
  const [subTab, setSubTab] = useState('risers')
  const [onlyMine, setOnlyMine] = useState(false)

  if (!priceData) {
    return (
      <div className="panel">
        <div className="loading-box" style={{ padding: 36 }}>
          <div className="panel-subtitle">Loading price change pressure from FPL API…</div>
        </div>
      </div>
    )
  }

  const ownedSet = new Set(mySquadIds || [])
  const rawList =
    subTab === 'risers'
      ? priceData.risers
      : subTab === 'fallers'
      ? priceData.fallers
      : priceData.changed

  const list = onlyMine ? priceData.all.filter((r) => ownedSet.has(r.id)).sort((a, b) => Math.abs(b.rawProgress) - Math.abs(a.rawProgress)) : rawList

  const statusBadge = (r) => {
    if (r.lockedFlag) return <span className="pill pill-sky">Flagged</span>
    if (r.status === 'rise-likely') return <span className="pill pill-emerald">Rise Likely</span>
    if (r.status === 'rise-watch') return <span className="pill pill-gold">Rise Watch</span>
    if (r.status === 'fall-likely') return <span className="pill pill-coral">Fall Likely</span>
    if (r.status === 'fall-watch') return <span className="pill pill-gold">Fall Watch</span>
    return <span className="pill pill-muted">Stable</span>
  }

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">Price Change Predictor</h2>
          <div className="panel-subtitle">
            Estimated daily rise/fall pressure from GW transfer deltas vs ownership thresholds (midnight UK time)
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="segmented" role="tablist" aria-label="Price change filter">
            <button className={`seg-btn ${subTab === 'risers' ? 'active' : ''}`} onClick={() => { setOnlyMine(false); setSubTab('risers') }}>
              <TrendingUp size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
              Risers
            </button>
            <button className={`seg-btn ${subTab === 'fallers' ? 'active' : ''}`} onClick={() => { setOnlyMine(false); setSubTab('fallers') }}>
              <TrendingDown size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
              Fallers
            </button>
            <button className={`seg-btn ${subTab === 'changed' ? 'active' : ''}`} onClick={() => { setOnlyMine(false); setSubTab('changed') }}>
              Actual ({priceData.changed.length})
            </button>
          </div>
          {ownedSet.size > 0 && (
            <button
              className={`btn btn-ghost btn-sm ${onlyMine ? 'active' : ''}`}
              onClick={() => setOnlyMine((v) => !v)}
            >
              My Squad Only
            </button>
          )}
        </div>
      </div>

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th>Player</th>
              <th className="num">Price</th>
              <th className="num">Own %</th>
              <th className="num">Net GW</th>
              <th>Progress</th>
              <th className="num">Est %</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>
                  No players match this filter right now.
                </td>
              </tr>
            ) : (
              list.map((r) => {
                const barPct = Math.min(100, Math.abs(r.progress))
                const isRise = r.rawProgress >= 0
                return (
                  <tr key={r.id} className={ownedSet.has(r.id) ? 'is-me' : undefined}>
                    <td>
                      <strong>{r.web_name}</strong>{' '}
                      <span style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>
                        {r.teamShort} · {r.posLabel}
                      </span>
                      {ownedSet.has(r.id) && (
                        <span className="pill pill-emerald" style={{ marginLeft: 6 }}>Owned</span>
                      )}
                      {r.cost_change_event !== 0 && (
                        <span
                          className={`pill ${r.cost_change_event > 0 ? 'pill-emerald' : 'pill-coral'}`}
                          style={{ marginLeft: 6 }}
                        >
                          {r.cost_change_event > 0 ? `+£${(r.cost_change_event / 10).toFixed(1)}m` : `-£${(Math.abs(r.cost_change_event) / 10).toFixed(1)}m`}
                        </span>
                      )}
                    </td>
                    <td className="num">{formatPrice(r.now_cost)}</td>
                    <td className="num" style={{ color: 'var(--text-muted)' }}>{r.selected_by_percent.toFixed(1)}%</td>
                    <td className={`num ${r.netTransfers > 0 ? 'val-pos' : r.netTransfers < 0 ? 'val-neg' : ''}`}>
                      {r.netTransfers > 0 ? `+${fmtNum(r.netTransfers)}` : fmtNum(r.netTransfers)}
                    </td>
                    <td style={{ width: 130 }}>
                      <div className="bar-track">
                        <div className={`bar-fill ${isRise ? '' : 'coral'}`} style={{ width: `${barPct}%` }} />
                      </div>
                    </td>
                    <td className={`num ${isRise ? 'val-pos' : 'val-neg'}`}>
                      <strong>{r.rawProgress > 0 ? `+${r.rawProgress.toFixed(0)}%` : `${r.rawProgress.toFixed(0)}%`}</strong>
                    </td>
                    <td>{statusBadge(r)}</td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
