import { useState } from 'react'
import { Bot, Send, Settings, Trash2 } from 'lucide-react'
import { formatPrice } from '../utils/clubColors'

const STORAGE_AI_KEY = 'fpl_command_ai_key'
const STORAGE_AI_PROVIDER = 'fpl_command_ai_provider'

const QUICK_PROMPTS = [
  'Best transfer this week?',
  'Who should I captain?',
  'Is a -4 hit worth it?',
  'Rate my team',
  'When should I play my chips?',
  'Biggest live threats?',
  'Any price changes tonight?',
]

function buildLocalAnswer(question, ctx) {
  const q = question.toLowerCase()
  const g0 = ctx.optResult?.gws?.[0]

  if (q.includes('transfer') || q.includes('buy') || q.includes('sell') || q.includes('move')) {
    const top = ctx.optResult?.singleMoves?.[0]
    if (!top) {
      return `Right now no single transfer beats a **0.3 xP** threshold over GW${g0}–GW${g0 + 4}. **Rolling your transfer** to bank an extra FT (${ctx.freeTransfers}/5) looks best.`
    }
    const moveText = `${top.outs[0].player.web_name} → ${top.ins[0].player.web_name} (${formatPrice(top.ins[0].player.now_cost)})`
    return `Top 1-transfer move: **${moveText}**. It projects **+${top.nextGwGain.toFixed(1)} xP** in GW${g0} and **+${top.netGain.toFixed(1)} net xP** over 5 GWs (${top.hit > 0 ? `-${top.hit} hit` : 'free'}, leaving ${formatPrice(top.remainingBank)} ITB).`
  }

  if (q.includes('captain') || q.includes('cap')) {
    const cap = ctx.teamRating?.captain
    const vc = ctx.teamRating?.vice
    if (!cap) return 'Load your team ID first so I can evaluate your squad captaincy options.'
    return `Optimal GW${g0} captain: **${cap.player.web_name}** (**${(cap.gwScores[g0] || 0).toFixed(1)} xP**). Vice-captain: **${vc?.player?.web_name || '—'}** (**${(vc?.gwScores?.[g0] || 0).toFixed(1)} xP**).`
  }

  if (q.includes('hit') || q.includes('-4')) {
    const best2 = ctx.optResult?.doubleMoves?.[0]
    if (!best2 || best2.hit === 0) {
      return `With **${ctx.freeTransfers} FT**, you don't need a hit for your strongest move right now. ${ctx.optResult?.singleMoves?.[0] ? `Single move **${ctx.optResult.singleMoves[0].outs[0].player.web_name} → ${ctx.optResult.singleMoves[0].ins[0].player.web_name}** adds +${ctx.optResult.singleMoves[0].netGain.toFixed(1)} net xP.` : ''}`
    }
    return best2.netGain >= 2
      ? `A **-${best2.hit} hit** looks justified on 5-GW math: **${best2.outs.map((o) => o.player.web_name).join(' + ')} → ${best2.ins.map((i) => i.player.web_name).join(' + ')}** projects **+${best2.netGain.toFixed(1)} net xP** after the hit.`
      : `A **-${best2.hit} hit** is marginal (+${best2.netGain.toFixed(1)} net xP over 5 GWs). I'd only take it if an injury or blank forces your hand.`
  }

  if (q.includes('rate') || q.includes('score') || q.includes('squad') || q.includes('weak')) {
    if (!ctx.teamRating) return 'Load a squad to generate a team rating.'
    const weak = (ctx.optResult?.weakLinks || []).slice(0, 2).map((w) => w.row.player.web_name).join(', ')
    return `Your squad rates **${ctx.teamRating.score}/100** (**${teamSummaryText(ctx.teamRating, g0)}**). Minutes safety: **${ctx.teamRating.minutesSafety}%**, avg 3-GW FDR: **${ctx.teamRating.avgFdr}**. Weakest projected links: **${weak || 'none'}**.`
  }

  if (q.includes('chip') || q.includes('wildcard') || q.includes('bench boost') || q.includes('free hit') || q.includes('triple')) {
    const lines = (ctx.chipRecs || []).map((c) => `• **${c.name}** (${c.status}): target **GW${c.bestGw}** — ${c.reason}`)
    return `Chip roadmap (Set ${ctx.chipStatus?.activeSet || 1}):\n${lines.join('\n')}`
  }

  if (q.includes('threat') || q.includes('eo') || q.includes('rank') || q.includes('live')) {
    const threats = (ctx.eoData?.rows || []).filter((r) => r.diffMult < -0.1).sort((a, b) => a.netSwing - b.netSwing || b.eo - a.eo).slice(0, 3)
    if (threats.length === 0) return 'Load a mini-league or Top 50 sample to see live EO threats.'
    return `Top live threats vs **${ctx.sampleLabel}**:\n${threats.map((t) => `• **${t.player.web_name}** (${t.eo.toFixed(0)}% EO): ${t.netSwing.toFixed(1)} swing so far`).join('\n')}`
  }

  if (q.includes('price') || q.includes('rise') || q.includes('fall')) {
    const risers = (ctx.priceData?.risers || []).slice(0, 3).map((r) => `${r.web_name} (+${r.rawProgress.toFixed(0)}%)`).join(', ')
    const fallers = (ctx.priceData?.fallers || []).slice(0, 3).map((r) => `${r.web_name} (${r.rawProgress.toFixed(0)}%)`).join(', ')
    return `Biggest price pressure right now:\n• **Risers:** ${risers || 'none'}\n• **Fallers:** ${fallers || 'none'}`
  }

  return `I'm running in **$0 Local Engine** mode with your live GW data loaded. Try asking about **best transfers**, **captaincy**, **-4 hits**, **team rating**, **chip timing**, **live threats**, or **price changes** — or add a free Gemini/Groq API key in Settings for open-ended chat.`
}

function teamSummaryText(rating, g0) {
  return `${rating.nextGwXp.toFixed(1)} xP in GW${g0}`
}

async function askExternalLlm(question, ctx, provider, apiKey) {
  const compactContext = {
    gw: ctx.optResult?.gws?.[0],
    freeTransfers: ctx.freeTransfers,
    bankMillions: ctx.bankTenths / 10,
    teamRating: ctx.teamRating
      ? {
          score: ctx.teamRating.score,
          nextGwXp: ctx.teamRating.nextGwXp,
          captain: ctx.teamRating.captain?.player?.web_name,
          vice: ctx.teamRating.vice?.player?.web_name,
          avgFdr: ctx.teamRating.avgFdr,
          flagged: ctx.teamRating.flagged.map((f) => f.player.web_name),
        }
      : null,
    topTransfers: (ctx.optResult?.singleMoves || []).slice(0, 3).map((m) => ({
      out: m.outs[0].player.web_name,
      in: m.ins[0].player.web_name,
      hit: m.hit,
      nextGwGain: m.nextGwGain,
      net5GwGain: m.netGain,
    })),
    chips: (ctx.chipRecs || []).map((c) => ({ name: c.name, status: c.status, bestGw: c.bestGw })),
    livePoints: ctx.mySquad?.netPoints,
    topThreats: (ctx.eoData?.rows || []).filter((r) => r.diffMult < -0.1).slice(0, 3).map((t) => ({
      name: t.player.web_name,
      eo: Math.round(t.eo),
      swing: Number(t.netSwing.toFixed(1)),
    })),
  }

  const systemPrompt = `You are FPL Command, a concise Fantasy Premier League assistant. Answer strictly from this live JSON data — do not invent stats:\n${JSON.stringify(compactContext)}`

  if (provider === 'gemini') {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\nUser: ${question}` }] }],
        }),
      }
    )
    if (!res.ok) throw new Error(`Gemini API HTTP ${res.status}`)
    const data = await res.json()
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || 'No response text returned.'
  }

  // Groq free tier (OpenAI-compatible)
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'llama-3.1-8b-instant',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: question },
      ],
      max_tokens: 350,
    }),
  })
  if (!res.ok) throw new Error(`Groq API HTTP ${res.status}`)
  const data = await res.json()
  return data?.choices?.[0]?.message?.content || 'No response text returned.'
}

function renderFormatted(text) {
  return text.split('\n').map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g)
    return (
      <div key={i} style={{ marginBottom: line ? 4 : 6 }}>
        {parts.map((part, j) =>
          part.startsWith('**') && part.endsWith('**') ? (
            <strong key={j}>{part.slice(2, -2)}</strong>
          ) : (
            <span key={j}>{part}</span>
          )
        )}
      </div>
    )
  })
}

export function CopilotView({ ctx }) {
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: `Ready with your live squad, xP projections, transfer optimizer, and EO data. Running in **$0 Local Rule Engine** mode (no API key needed). Tap any prompt below or ask a question.`,
    },
  ])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [provider, setProvider] = useState(() => localStorage.getItem(STORAGE_AI_PROVIDER) || 'local')
  const [apiKey, setApiKey] = useState(() => localStorage.getItem(STORAGE_AI_KEY) || '')

  const handleSaveSettings = () => {
    localStorage.setItem(STORAGE_AI_PROVIDER, provider)
    localStorage.setItem(STORAGE_AI_KEY, apiKey.trim())
    setShowSettings(false)
  }

  const sendQuestion = async (text) => {
    const q = text.trim()
    if (!q || sending) return
    setMessages((prev) => [...prev, { role: 'user', text: q }])
    setInput('')

    if (provider !== 'local' && apiKey.trim()) {
      setSending(true)
      try {
        const reply = await askExternalLlm(q, ctx, provider, apiKey.trim())
        setMessages((prev) => [...prev, { role: 'assistant', text: reply, mode: provider.toUpperCase() }])
      } catch (err) {
        const fallback = buildLocalAnswer(q, ctx)
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', text: `External API failed (${err.message}). Falling back to local engine:\n\n${fallback}`, mode: 'LOCAL' },
        ])
      } finally {
        setSending(false)
      }
      return
    }

    const answer = buildLocalAnswer(q, ctx)
    setMessages((prev) => [...prev, { role: 'assistant', text: answer, mode: '$0 LOCAL' }])
  }

  return (
    <div className="panel">
      <div className="panel-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Bot size={18} style={{ color: 'var(--emerald-bright)' }} />
          <div>
            <h2 className="panel-title">FPL Copilot Assistant</h2>
            <div className="panel-subtitle">
              Grounded in your live squad, xP model, optimizer &amp; EO · Mode:{' '}
              <strong>{provider === 'local' || !apiKey ? '$0 Local Engine' : `${provider.toUpperCase()} Free Tier`}</strong>
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => setShowSettings((v) => !v)}>
            <Settings size={13} /> Free API
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => setMessages(messages.slice(0, 1))}
            title="Clear chat"
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {showSettings && (
        <div style={{ padding: '14px 18px', background: 'var(--bg-elev-2)', borderBottom: '1px solid var(--border)' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 10 }}>
            Optional: plug in your own free-tier API key (stored only in this browser’s <code>localStorage</code>). Leave on <strong>Local Engine</strong> for zero-key, zero-cost answers.
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select className="select-control" value={provider} onChange={(e) => setProvider(e.target.value)}>
              <option value="local">$0 Local Rule Engine (Default)</option>
              <option value="gemini">Google Gemini Free Tier</option>
              <option value="groq">Groq Free Tier (Llama 3.1)</option>
            </select>
            {provider !== 'local' && (
              <input
                className="setup-input"
                style={{ padding: '6px 10px', fontSize: 12.5, maxWidth: 320 }}
                type="password"
                placeholder={`Paste ${provider} free API key…`}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            )}
            <button className="btn btn-primary btn-sm" onClick={handleSaveSettings}>Save</button>
          </div>
        </div>
      )}

      <div className="panel-body">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => sendQuestion(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>

        <div className="chat-log">
          {messages.map((m, i) => (
            <div key={i} className={`chat-bubble ${m.role}`}>
              {m.mode && <div className="chat-mode">{m.mode}</div>}
              {renderFormatted(m.text)}
            </div>
          ))}
          {sending && <div className="chat-bubble assistant">Thinking…</div>}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            sendQuestion(input)
          }}
          style={{ display: 'flex', gap: 8, marginTop: 12 }}
        >
          <input
            className="setup-input"
            style={{ padding: '9px 12px', fontSize: 13.5, fontFamily: 'var(--font-sans)' }}
            type="text"
            placeholder="Ask about transfers, captaincy, hits, chips, or live threats…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button className="btn btn-primary" type="submit" disabled={sending || !input.trim()}>
            <Send size={14} /> Ask
          </button>
        </form>
      </div>
    </div>
  )
}
