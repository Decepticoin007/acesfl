import { useEffect, useState } from 'react'
import { Bot, Scale, Send, Settings, Shield, Sparkles, Swords, X } from 'lucide-react'
import { computeCaptaincyLeverage, hitToleranceFor, type StrategyMode } from '../lib/transferEngine'
import { formatPrice } from '../utils/clubColors'
import { AcesLogo } from './AcesLogo'
import { hapticTap } from '../lib/capacitorBridge'
import { useEscapeKey } from '../lib/useEscapeKey'
import { useFocusTrap } from '../lib/useFocusTrap'

const STORAGE_AI_KEY = 'acesfl_ai_key'
const STORAGE_AI_PROVIDER = 'acesfl_ai_provider'

const QUICK_PROMPTS = [
  'Best transfer move?',
  'Who to captain?',
  'Should I take a -4 hit?',
  'Biggest live threats?',
  'When to play chips?',
]

function buildQuantAnswer(question: string, ctx: any, mode: StrategyMode): string {
  const q = question.toLowerCase()
  const g0 = ctx.optResult?.gws?.[0] || ctx.gw

  if (q.includes('captain') || q.includes('cap')) {
    const lev = computeCaptaincyLeverage(
      ctx.mySquadIds || [],
      ctx.projections,
      g0,
      ctx.eoData?.rows || [],
      mode
    )
    const top = lev[0]
    const alt = lev[1]
    if (!top) return 'Load your squad ID to compute Shield/Sword captaincy leverage.'
    return mode === 'sword'
      ? `Sword Mode (Chase #1): Captain ${top.row.player.web_name} (${top.xp.toFixed(1)} xP, ${top.eoPct}% League EO → Leverage ${top.leverageScore.toFixed(1)}, ceiling ${top.swordCeiling.toFixed(1)}). Runner-up: ${alt?.row.player.web_name || '—'}.`
      : mode === 'balanced'
      ? `Balanced Mode: Captain ${top.row.player.web_name} (${top.xp.toFixed(1)} xP, ${top.eoPct}% League EO → Leverage ${top.leverageScore.toFixed(1)}) — template safety with a chasing edge. Runner-up: ${alt?.row.player.web_name || '—'}.`
      : `Shield Mode (Defend Lead): Captain ${top.row.player.web_name} (${top.xp.toFixed(1)} xP, ${top.eoPct}% League EO) to protect your lead. Runner-up: ${alt?.row.player.web_name || '—'}.`
  }

  if (q.includes('transfer') || q.includes('move') || q.includes('buy') || q.includes('sell')) {
    const bp = ctx.optResult?.beamPaths?.[0]
    const top = ctx.optResult?.singleMoves?.[0]
    if (!top) {
      return `No 1-FT move beats +0.4 xP right now. Roll your FT (+2.0 xP flexibility) to reach ${Math.min(5, (ctx.freeTransfers || 1) + 1)} FTs.`
    }
    return `Top Move: ${top.outs[0].player.web_name} → ${top.ins[0].player.web_name} (${formatPrice(top.ins[0].player.now_cost)}) projects +${top.netGain4Gw.toFixed(1)} net 4-GW xP (${top.hit > 0 ? `-${top.hit} hit` : 'Free'}, ${formatPrice(top.remainingBank)} ITB). ${bp ? `Alt path: ${bp.label}.` : ''}`
  }

  if (q.includes('hit') || q.includes('-4')) {
    const dbl = ctx.optResult?.doubleMoves?.[0]
    if (!dbl || dbl.hit === 0) {
      return `You have ${ctx.freeTransfers} FT — no -4 hit needed for your best move.`
    }
    const tol = hitToleranceFor(mode)
    return dbl.netGain4Gw > tol
      ? `Hit Gate Cleared (+${dbl.netGain4Gw.toFixed(1)} > +${tol.toFixed(1)} xP ${mode} tolerance): ${dbl.outs.map((o: any) => o.player.web_name).join(' + ')} → ${dbl.ins.map((i: any) => i.player.web_name).join(' + ')}.`
      : `Hold off on a -${dbl.hit} hit: best 2-move only nets +${dbl.netGain4Gw.toFixed(1)} xP (below the +${tol.toFixed(1)} xP ${mode} hurdle).`
  }

  if (q.includes('threat') || q.includes('eo') || q.includes('win') || q.includes('live')) {
    const threats = (ctx.eoData?.rows || [])
      .filter((r: any) => r.diffMult < -0.1)
      .slice(0, 3)
      .map((t: any) => `${t.player.web_name} (${t.eo.toFixed(0)}% EO, ${t.netSwing.toFixed(1)} swing)`)
    return `Top mini-league threats: ${threats.join(' • ') || 'None detected yet'}.`
  }

  if (q.includes('chip') || q.includes('dgw') || q.includes('bgw')) {
    const lines = (ctx.chipRecs || []).map((c: any) => `${c.name}: GW${c.bestGw} (${c.status})`)
    return `Chip Roadmap: ${lines.join(' | ')}.`
  }

  return `AcesFL Quant Copilot (${mode.toUpperCase()} Mode) active for GW${g0}: ${ctx.mySquad?.netPoints ?? 0} live pts, ${ctx.freeTransfers} FT, ${formatPrice(ctx.bankTenths)} ITB. Ask about transfers, captaincy, -4 hits, live threats, or chips.`
}

async function askByoLlm(question: string, ctx: any, mode: StrategyMode, provider: string, apiKey: string) {
  const payload = {
    mode,
    gw: ctx.optResult?.gws?.[0] || ctx.gw,
    livePoints: ctx.mySquad?.netPoints,
    freeTransfers: ctx.freeTransfers,
    bankMillions: ctx.bankTenths / 10,
    topTransfer: ctx.optResult?.singleMoves?.[0]
      ? {
          out: ctx.optResult.singleMoves[0].outs[0].player.web_name,
          in: ctx.optResult.singleMoves[0].ins[0].player.web_name,
          net4GwXp: ctx.optResult.singleMoves[0].netGain4Gw,
        }
      : null,
  }
  const sys = `You are AcesFL Copilot (${mode.toUpperCase()} mode). Answer strictly using this live quantitative JSON:\n${JSON.stringify(payload)}`
  if (provider === 'gemini') {
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: `${sys}\n\nUser: ${question}` }] }] }),
      }
    )
    if (!res.ok) throw new Error(`Gemini ${res.status}`) // caller falls back to the local engine
    const j = await res.json()
    return j?.candidates?.[0]?.content?.parts?.[0]?.text || 'No response from Gemini.'
  }
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: question },
      ],
    }),
  })
  if (!res.ok) throw new Error(`Groq ${res.status}`)
  const j = await res.json()
  return j?.choices?.[0]?.message?.content || 'No response from Groq.'
}

export function CopilotDrawer({
  open,
  onClose,
  strategyMode,
  onChangeStrategyMode,
  buzzChips,
  showBuzz,
  ctx,
}: {
  open: boolean
  onClose: () => void
  strategyMode: StrategyMode
  onChangeStrategyMode: (m: StrategyMode) => void
  buzzChips: Array<{ id: string; label: string; detail: string; tone: string }>
  showBuzz: boolean
  ctx: {
    gw: number
    mySquad: any
    mySquadIds: number[]
    projections: any
    optResult: any
    chipRecs: any[]
    freeTransfers: number
    bankTenths: number
    eoData: any
  }
}) {
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'bot'; text: string }>>([
    {
      role: 'bot',
      text: buildQuantAnswer('captain', ctx, strategyMode),
    },
  ])
  const [showKeyBox, setShowKeyBox] = useState(false)
  const [provider, setProvider] = useState(() => localStorage.getItem(STORAGE_AI_PROVIDER) || 'local')
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    try {
      localStorage.removeItem(STORAGE_AI_KEY)
    } catch (error) {
      console.warn('Could not remove a previously saved AI key', error)
    }
  }, [])

  useEscapeKey(onClose, open)
  const copilotRef = useFocusTrap(open)
  if (!open) return null

  const sendQuestion = async (q: string) => {
    if (busy) return
    const clean = q.trim()
    if (!clean) return
    hapticTap()
    setMessages((prev) => [...prev, { role: 'user', text: clean }])
    setInput('')
    if (provider !== 'local' && apiKey.trim()) {
      setBusy(true)
      try {
        const reply = await askByoLlm(clean, ctx, strategyMode, provider, apiKey.trim())
        setMessages((prev) => [...prev, { role: 'bot', text: reply }])
      } catch {
        setMessages((prev) => [...prev, { role: 'bot', text: buildQuantAnswer(clean, ctx, strategyMode) }])
      } finally {
        setBusy(false)
      }
    } else {
      setMessages((prev) => [...prev, { role: 'bot', text: buildQuantAnswer(clean, ctx, strategyMode) }])
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end justify-center pb-16"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="AcesFL Copilot"
    >
      <div
        ref={copilotRef}
        className="w-full max-w-md glass-sheet-light rounded-t-3xl overflow-hidden max-h-[86dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Purple Header */}
        <header className="bg-gradient-to-b from-[#320042] to-[#22002E] text-white p-4 flex flex-col gap-3">
          <div className="flex justify-center">
            <div className="w-10 h-1 rounded-full bg-white/30" />
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <AcesLogo size={36} />
              <div>
                <h2 className="text-[15px] font-extrabold leading-tight">AcesFL Copilot</h2>
                <p className="text-[11px] font-bold text-[#00FF87]">
                  Quant Engine Active • {ctx.mySquad?.netPoints ?? 0} live pts • {ctx.freeTransfers} FT
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowKeyBox((v) => !v)}
                aria-label="AI Provider Settings"
                className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <Settings size={15} />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Copilot"
                className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Shield vs Sword Toggle */}
          <div className="grid grid-cols-3 p-1 rounded-full bg-[#1A0024] border border-white/15 gap-1">
            <button
              type="button"
              onClick={() => {
                hapticTap()
                onChangeStrategyMode('shield')
              }}
              className={`py-1.5 rounded-full text-[11.5px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                strategyMode === 'shield' ? 'bg-[#00FF87] text-[#22002E]' : 'text-white/80'
              }`}
            >
              <Shield size={12} /> Shield
            </button>
            <button
              type="button"
              onClick={() => {
                hapticTap()
                onChangeStrategyMode('balanced')
              }}
              className={`py-1.5 rounded-full text-[11.5px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                strategyMode === 'balanced' ? 'bg-[#F59E0B] text-[#22002E]' : 'text-white/80'
              }`}
            >
              <Scale size={12} /> Balanced
            </button>
            <button
              type="button"
              onClick={() => {
                hapticTap()
                onChangeStrategyMode('sword')
              }}
              className={`py-1.5 rounded-full text-[11.5px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                strategyMode === 'sword' ? 'bg-[#04F5FF] text-[#22002E]' : 'text-white/80'
              }`}
            >
              <Swords size={12} /> Sword
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="p-3.5 overflow-y-auto flex-1 flex flex-col gap-3">
          {showKeyBox && (
            <div className="rounded-2xl aces-surface-card p-3 flex flex-col gap-2 text-[12px]">
              <div className="font-extrabold">Copilot Engine Mode</div>
              <select
                value={provider}
                onChange={(e) => {
                  setProvider(e.target.value)
                  localStorage.setItem(STORAGE_AI_PROVIDER, e.target.value)
                }}
                className="rounded-lg border border-[var(--aces-card-border)] bg-transparent px-2.5 py-1.5 font-bold"
              >
                <option value="local">Local Quant Engine ($0, Instant)</option>
                <option value="gemini">Google Gemini Flash (BYO Key)</option>
                <option value="groq">Groq (BYO Key)</option>
              </select>
              {provider !== 'local' && (
                <input
                  type="password"
                  placeholder="Paste API key (kept for this session)"
                  value={apiKey}
                  onChange={(e) => {
                    setApiKey(e.target.value)
                  }}
                  className="rounded-lg border border-[var(--aces-card-border)] bg-transparent px-2.5 py-1.5 font-mono"
                />
              )}
            </div>
          )}

          {/* 3 Live Creator & Injury Buzz Chips */}
          {showBuzz && (
          <div className="flex flex-col gap-1">
            <div className="text-[10.5px] font-extrabold uppercase tracking-wider opacity-65">
              Creator &amp; Injury Buzz
            </div>
            <div className="flex flex-wrap gap-1.5">
              {buzzChips.slice(0, 3).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => sendQuestion(chip.detail || chip.label)}
                  className="px-2.5 py-1 rounded-full bg-[var(--aces-header-start)] text-[#00FF87] text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles size={10} /> {chip.label}
                </button>
              ))}
            </div>
          </div>
          )}

          {/* Quick Prompts */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp}
                type="button"
                onClick={() => sendQuestion(qp)}
                className="px-2.5 py-1 rounded-full aces-surface-card text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                {qp}
              </button>
            ))}
          </div>

          {/* Chat Feed */}
          <div className="flex flex-col gap-2">
            {messages.map((m, i) => (
              <div
                key={i}
                className={`rounded-2xl p-3 text-[12.5px] leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-[var(--aces-header-start)] text-white self-end max-w-[85%] font-semibold'
                    : 'aces-surface-card self-start max-w-[95%]'
                }`}
              >
                {m.role === 'bot' && (
                  <div className="flex items-center gap-1 text-[10.5px] font-extrabold text-[#320042] dark:text-[#00FF87] mb-1">
                    <Bot size={12} /> Quant Strategist
                  </div>
                )}
                {m.text}
              </div>
            ))}
            {busy && <div className="text-[11.5px] opacity-70">Thinking…</div>}
          </div>
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault()
            sendQuestion(input)
          }}
          className="p-3 border-t border-[var(--aces-card-border)] flex items-center gap-2"
        >
          <input
            type="text"
            placeholder="Ask AcesFL Copilot anything…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="flex-1 min-h-10 rounded-full bg-[var(--aces-pill-bg)] px-3.5 py-2 text-[12.5px] outline-none"
          />
          <button
            type="submit"
            aria-label="Send message"
            className="w-10 h-10 rounded-full bg-[var(--aces-header-start)] text-[#00FF87] flex items-center justify-center cursor-pointer shrink-0"
          >
            <Send size={15} />
          </button>
        </form>
      </div>
    </div>
  )
}
