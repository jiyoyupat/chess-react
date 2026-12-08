import { RATINGS, formatEval, type Analysis, type Threat } from './analysis'
import { RATING_COLOR, RATING_COUNT_ORDER, estimateElo, type Color } from './helpers'
import type { MoveOptions } from './hooks'
import { explain } from './openings'
import type { OpeningInfo } from './rating'
import { PHASES, PHASE_LABEL, type Summary } from './summary'
import { Rich } from './Rich'
import type { Move } from 'chess.js'

export function HintPanel(p: {
  foe: boolean
  book: boolean
  san: string | null
  best: string | null
  why: string[]
  threats: Threat[]
}) {
  const { foe } = p
  return (
    <div className={`hint hintwide${foe ? ' foe' : ''}`}>
      <section>
        <strong>{p.book ? 'Book move' : foe ? 'Their best move' : 'Best move'}</strong>
        <p className="hintmove">{p.san ? <Rich text={p.san} /> : p.best ? p.best : 'calculating...'}</p>
      </section>
      <section>
        <strong>{foe ? 'Why they would play it' : 'Why'}</strong>
        {p.why.length > 0 ? (
          <ul>
            {p.why.map((r) => (
              <li key={r}>
                <Rich text={r} />
              </li>
            ))}
          </ul>
        ) : (
          <p>-</p>
        )}
      </section>
      <section>
        <strong>{foe ? 'Their threatened pieces' : 'Threatened pieces'}</strong>
        {p.threats.length === 0 ? (
          <p>{foe ? 'None of their pieces are under threat.' : 'No pieces of yours are under threat.'}</p>
        ) : (
          <ul>
            {p.threats.map((t) => (
              <li key={t.square}>
                <Rich text={t.text} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

export function OptionsPanel({ opts }: { opts: MoveOptions }) {
  return (
    <div className="hint options">
      <strong>{opts.always ? 'All legal moves' : 'Move options'}</strong>
      {!opts.items ? (
        <p>Analyzing every legal move...</p>
      ) : (
        <ul>
          {opts.items.map((o) => (
            <li key={o.uci}>
              <button
                className={opts.pick?.uci === o.uci ? 'picked' : ''}
                style={{ borderLeftColor: RATING_COLOR[o.review.rating] }}
                onClick={() => opts.togglePick(o.uci)}
                title="Show this move on the board"
              >
                <b>{o.san}</b> {RATINGS[o.review.rating].symbol} {RATINGS[o.review.rating].label}
                <small> {formatEval(o.eval)}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function OpeningPanel({ info }: { info: OpeningInfo }) {
  const { opening, outOfBook, ply } = info
  return (
    <div className="opening">
      <strong>
        {opening.name} <small>({opening.eco})</small>
      </strong>
      {outOfBook && <small> (out of book after move {ply + 1})</small>}
      {explain(opening.name) && (
        <p>
          <Rich text={explain(opening.name)!} />
        </p>
      )}
    </div>
  )
}

export function SummaryPanel(p: {
  summary: Summary
  tips: { good: string[]; improve: string[] }
  player: Color
  evals: Record<string, Analysis>
  history: Move[]
  info: OpeningInfo | null
  onClose: () => void
}) {
  const { summary, tips, player } = p
  const other: Color = player === 'w' ? 'b' : 'w'
  const pct = (v: number | null) => (v === null ? '-' : `${Math.round(v)}%`)
  const cp = (v: number | null) => (v === null ? '-' : Math.round(v))
  const me = summary.sides[player]
  const op = summary.sides[other]
  return (
    <div className="summary">
      <div className="summary-head">
        <strong>Game summary</strong>
        {summary.analysed < summary.total && (
          <small>
            Analysing... {summary.analysed}/{summary.total} moves (numbers may still change)
          </small>
        )}
        {p.info && (
          <small>
            {p.info.opening.name} ({p.info.opening.eco})
            {p.info.outOfBook ? `, out of book after move ${p.info.ply + 1}` : ''}
          </small>
        )}
        <button onClick={p.onClose} aria-label="Close summary">
          ×
        </button>
      </div>
      <div className="summary-grid">
        <section>
          <table className="summary-table">
            <thead>
              <tr>
                <th />
                <th>You ({player === 'w' ? 'White' : 'Black'})</th>
                <th>Opponent</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Accuracy</td>
                <td><b>{pct(me.accuracy)}</b></td>
                <td><b>{pct(op.accuracy)}</b></td>
              </tr>
              <tr>
                <td>Est. Elo</td>
                <td><b>{estimateElo(p.evals, p.history, player)}</b></td>
                <td><b>{estimateElo(p.evals, p.history, other)}</b></td>
              </tr>
              <tr>
                <td>Avg. loss (cp)</td>
                <td>{cp(me.acpl)}</td>
                <td>{cp(op.acpl)}</td>
              </tr>
              {RATING_COUNT_ORDER.filter((r) => (me.counts[r] ?? 0) + (op.counts[r] ?? 0) > 0).map((r) => (
                <tr key={r}>
                  <td style={{ color: RATING_COLOR[r] }}>
                    {RATINGS[r].symbol} {RATINGS[r].label}
                  </td>
                  <td>{me.counts[r] ?? 0}</td>
                  <td>{op.counts[r] ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section>
          <strong>Accuracy by phase</strong>
          <table className="summary-table">
            <tbody>
              {PHASES.map((ph) => {
                const a = me.phases[ph]
                const b = op.phases[ph]
                if (a.moves + b.moves === 0) return null
                return (
                  <tr key={ph}>
                    <td>{PHASE_LABEL[ph]}</td>
                    <td>
                      <b>{pct(a.accuracy)}</b>
                      <div className="bar"><span style={{ width: `${a.accuracy ?? 0}%` }} /></div>
                    </td>
                    <td>
                      {pct(b.accuracy)}
                      <div className="bar foe"><span style={{ width: `${b.accuracy ?? 0}%` }} /></div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <strong>Your biggest mistakes</strong>
          {summary.mistakes.length === 0 ? (
            <p>None. Nice!</p>
          ) : (
            <ul>
              {summary.mistakes.map((m) => (
                <li key={m.label}>
                  <b style={{ color: RATING_COLOR[m.rating] }}>{m.label}</b> {RATINGS[m.rating].symbol}{' '}
                  {RATINGS[m.rating].label} (-{Math.round(m.loss)}% win chance)
                  {m.best && (
                    <>
                      {' '}
                      Better: <b>{m.best}</b>
                      {m.why.length > 0 && <> – <Rich text={m.why.join(' ')} /></>}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <strong>What to improve</strong>
          <ul>
            {tips.improve.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          {tips.good.length > 0 && (
            <>
              <strong>What went well</strong>
              <ul>
                {tips.good.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
