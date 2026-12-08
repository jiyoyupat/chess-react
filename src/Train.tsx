import { useEffect, useRef, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { Engine } from './engine'
import { RATINGS, uciToSan, type Rating } from './analysis'
import { Icon } from './icons'
import { Rich } from './Rich'
import { Board } from './Board'
import { bookPositions, makeRater } from './rating'
import { buildPgn, chainNodes } from './pgn'
import { useMoveSound, useOpenings, type EvalStore } from './hooks'
import { SYSTEMS, completedAt, itemDone, itemMove } from './systems'
import {
  ENGINE_URL,
  approxElo,
  averageAccuracy,
  botDelay,
  buildSquareStyles,
  capturedPieces,
  dedupeArrows,
  type Arrow,
  type Color,
  type PromotionPiece,
} from './helpers'

export default function Train({
  store,
  active,
  onReview,
}: {
  store: EvalStore
  active: boolean
  onReview: (pgn: string, player: Color) => void
}) {
  const { evals, analyze } = store
  const gameRef = useRef(new Chess())
  const [fen, setFen] = useState(gameRef.current.fen())
  const [systemId, setSystemId] = useState(() => {
    const saved = localStorage.getItem('trainSystem')
    return SYSTEMS.some((s) => s.id === saved) ? saved! : SYSTEMS[0].id
  })
  const [skill, setSkill] = useState(() => {
    const saved = Number(localStorage.getItem('trainSkill'))
    return localStorage.getItem('trainSkill') !== null && saved >= 0 && saved <= 20 ? Math.round(saved) : 0
  })
  const [engine, setEngine] = useState<Engine | null>(null) // the opponent
  const [selected, setSelected] = useState<string | null>(null)
  const [pendingPromo, setPendingPromo] = useState<{ from: string; to: string } | null>(null)
  const [hintFen, setHintFen] = useState<string | null>(null)
  const sideRef = useRef<HTMLDivElement>(null)
  const book = useOpenings()

  const game = gameRef.current
  const system = SYSTEMS.find((s) => s.id === systemId) ?? SYSTEMS[0]
  const player = system.color
  const isOver = game.isGameOver()
  const engineTurn = !isOver && game.turn() !== player
  const myTurn = !isOver && game.turn() === player

  useEffect(() => {
    const e = new Engine(ENGINE_URL)
    setEngine(e)
    return () => e.terminate()
  }, [])

  useEffect(() => {
    engine?.setSkill(skill)
  }, [engine, skill])

  // The opponent answers (a weak Stockfish, so it varies and makes mistakes like a real opponent).
  useEffect(() => {
    if (!engineTurn || !engine) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const started = Date.now()
    const wait = botDelay()
    engine.bestMove(fen).then((uci) => {
      if (cancelled) return
      timer = setTimeout(() => {
        gameRef.current.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
        setFen(gameRef.current.fen())
      }, Math.max(0, wait - (Date.now() - started)))
    })
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [engine, engineTurn, fen])

  useEffect(() => {
    const g = game.history({ verbose: true })
    analyze([g[0]?.before ?? game.fen(), ...g.map((m) => m.after)])
  }, [analyze, fen, game])

  useMoveSound(game, fen, player)

  useEffect(() => {
    const el = sideRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [fen])

  function newGame(id: string) {
    localStorage.setItem('trainSystem', id)
    gameRef.current = new Chess()
    setSystemId(id)
    setSelected(null)
    setPendingPromo(null)
    setHintFen(null)
    setFen(gameRef.current.fen())
  }

  function tryMove(from: string, to: string, promotion?: PromotionPiece): boolean {
    if (!myTurn) return false
    if (
      !promotion &&
      game.moves({ square: from as Square, verbose: true }).some((m) => m.to === to && m.promotion)
    ) {
      setPendingPromo({ from, to })
      setSelected(null)
      return false
    }
    try {
      game.move({ from, to, promotion })
    } catch {
      return false
    }
    setSelected(null)
    setPendingPromo(null)
    setHintFen(null)
    setFen(game.fen())
    return true
  }

  function onSquareClick({ square }: { square: string }) {
    setPendingPromo(null)
    if (!myTurn) return
    if (selected && tryMove(selected, square)) return
    setSelected(game.get(square as Square)?.color === player ? square : null)
  }

  function onPieceDrag({ square }: { square: string | null }) {
    if (!square || !myTurn) return
    setSelected(game.get(square as Square)?.color === player ? square : null)
  }

  function undo() {
    if (game.turn() === player) game.undo() // the opponent's reply
    game.undo()
    setSelected(null)
    setHintFen(null)
    setFen(game.fen())
  }

  const history = game.history({ verbose: true })
  const items = system.items
  const done = items.map((it) => itemDone(game, player, it))
  const when = completedAt(history, items, player)
  const doneCount = done.filter(Boolean).length

  const rate = makeRater(evals, bookPositions(book, chainNodes(history)))
  const reviews = history.map((_, i) => rate(history[i], history[i - 1]))

  // Hint: the next setup step that can be played right now, and what Stockfish prefers.
  const showHint = hintFen === fen && myTurn
  const nextIdx = items.findIndex((it, i) => !done[i] && itemMove(game, player, it))
  const setupMove = showHint && nextIdx >= 0 ? itemMove(game, player, items[nextIdx]) : undefined
  const engineBest = showHint ? (evals[fen]?.best ?? null) : null
  const arrows: Arrow[] = []
  if (engineBest) {
    arrows.push({ startSquare: engineBest.slice(0, 2), endSquare: engineBest.slice(2, 4), color: 'rgba(34, 197, 94, 0.85)' })
  }
  if (setupMove) {
    arrows.push({ startSquare: setupMove.from, endSquare: setupMove.to, color: 'rgba(59, 130, 246, 0.85)' })
  }

  const squareStyles = buildSquareStyles({
    game,
    selected,
    last: history.findLast((m) => m.color !== player),
    tintFor: myTurn ? player : null,
    hintThreats: [],
  })

  const { mine, theirs, lead } = capturedPieces(history, player)
  const current = evals[fen]

  // Feedback for your last move, and a heads-up when the opponent just slipped.
  let feedback: string | null = null
  let badge: { square: string; rating: Rating | 'pending' } | null = null
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].color !== player) continue
    const r = reviews[i]
    if (!r) {
      badge = { square: history[i].to, rating: 'pending' }
      break
    }
    const { label, symbol } = RATINGS[r.rating]
    feedback = `${history[i].san} ${symbol} ${label}`
    badge = { square: history[i].to, rating: r.rating }
    if (r.best) {
      const played = history[i].from + history[i].to + (history[i].promotion ?? '')
      const san = played === r.best ? null : uciToSan(history[i].before, r.best)
      if (san) feedback += ` (best: ${san})`
    }
    break
  }
  let slip: string | null = null
  const last = history.at(-1)
  if (last && last.color !== player) {
    const r = rate(last, history.at(-2))
    if (r && (r.rating === 'mistake' || r.rating === 'blunder')) {
      slip = `Opponent's ${last.san} was a ${RATINGS[r.rating].label.toLowerCase()}. Look for free material or a tactic before you continue your setup.`
    }
  }

  const mine2 = history.map((m, i) => ({ m, r: reviews[i] })).filter((x) => x.m.color === player)
  const count = (rs: Rating[]) => mine2.filter((x) => x.r && rs.includes(x.r.rating)).length

  function exportPgn(): string {
    return buildPgn(history, player === 'w' ? 'You' : 'Stockfish', player === 'b' ? 'You' : 'Stockfish', '*')
  }

  const status = isOver
    ? game.isCheckmate()
      ? game.turn() === player
        ? 'Checkmate. You lost.'
        : 'Checkmate. You won!'
      : 'Draw.'
    : engineTurn
      ? 'Opponent is thinking...'
      : game.inCheck()
        ? 'Your turn (check!).'
        : doneCount === items.length
          ? 'Setup complete. Play on.'
          : 'Your turn.'

  function cell(i: number) {
    const m = history[i]
    if (!m) return <td />
    const r = reviews[i]
    return (
      <td className={r ? `mv ${r.rating}` : 'mv'}>
        {m.san}
        {r && <sup title={RATINGS[r.rating].label}> {RATINGS[r.rating].symbol}</sup>}
      </td>
    )
  }
  const rows: number[] = []
  for (let i = 0; i < history.length; i += 2) rows.push(i)

  return (
    <div className="boardrow">
      <Board
        id="train-board"
        animate={active}
        position={fen}
        flipped={player === 'b'}
        player={player}
        mine={mine}
        theirs={theirs}
        lead={lead}
        current={current}
        badge={badge}
        promo={pendingPromo && { ...pendingPromo, color: player }}
        onPromote={(from, to, piece) => tryMove(from, to, piece)}
        onCancelPromo={() => setPendingPromo(null)}
        squareStyles={squareStyles}
        arrows={dedupeArrows(arrows)}
        allowDragging={myTurn && !pendingPromo}
        onPieceDrop={({ sourceSquare, targetSquare }) => (targetSquare ? tryMove(sourceSquare, targetSquare) : false)}
        onPieceDrag={onPieceDrag}
        onSquareClick={onSquareClick}
      />
      <aside className="side">
        <div className="sidebox">
          <div className="info">
            <div className="pinned">
              <p className="status">{engine ? status : 'Loading engine...'}</p>
              <div className="controls iconbar">
                <button onClick={() => newGame(systemId)} title="New game" aria-label="New game">
                  <Icon name={player === 'w' ? 'white' : 'black'} />
                </button>
                <button
                  onClick={undo}
                  disabled={history.length < (game.turn() === player ? 2 : 1)}
                  title="Take back your last move"
                  aria-label="Undo"
                >
                  <Icon name="undo" />
                </button>
                <button
                  onClick={() => setHintFen(showHint ? null : fen)}
                  disabled={!myTurn}
                  title="Hint: next setup move (blue) and Stockfish's choice (green)"
                  aria-label="Hint"
                  aria-pressed={showHint}
                >
                  <Icon name="hint" />
                </button>
                <label title="Opponent strength: 0 plays like a beginner who hangs pieces">
                  Opponent: {skill} (~{approxElo(skill)} Elo)
                  <input
                    type="range"
                    min={0}
                    max={20}
                    value={skill}
                    onChange={(e) => {
                      const v = Number(e.target.value)
                      localStorage.setItem('trainSkill', String(v))
                      setSkill(v)
                    }}
                  />
                </label>
              </div>
            </div>
            <div className="editor">
              <div className="controls">
                {SYSTEMS.map((s) => (
                  <button key={s.id} onClick={() => newGame(s.id)} aria-pressed={s.id === systemId}>
                    {s.name}
                  </button>
                ))}
              </div>
              <p>{system.tip}</p>
              <ul className="checklist">
                {items.map((it, i) => (
                  <li key={it.label} className={done[i] ? 'done' : undefined}>
                    <span>{done[i] ? '✓' : '○'}</span> {it.label}
                    {done[i] && when[i] >= 0 && <small> move {Math.floor(when[i] / 2) + 1}</small>}
                  </li>
                ))}
              </ul>
              <p>
                Setup {doneCount}/{items.length}
                {mine2.length > 0 && (
                  <>
                    {' · '}accuracy {averageAccuracy(reviews, history, player)}
                    {' · '}blunders {count(['blunder'])} · mistakes {count(['mistake'])} · misses {count(['miss'])}
                  </>
                )}
              </p>
            </div>
            {showHint && (
              <p className="feedback">
                {setupMove ? `Setup: ${setupMove.san}. ` : 'Setup: nothing to play right now. '}
                {engineBest && `Stockfish: ${uciToSan(fen, engineBest)}.`}
              </p>
            )}
            {slip && <p className="notice">{slip}</p>}
            {feedback && (
              <p className="feedback">
                <Rich text={feedback} />
              </p>
            )}
          </div>
          <div className="movesbox" ref={sideRef}>
            <table className="moves">
              <tbody>
                {rows.map((i) => (
                  <tr key={i}>
                    <th>{i / 2 + 1}.</th>
                    {cell(i)}
                    {cell(i + 1)}
                  </tr>
                ))}
              </tbody>
            </table>
            {history.length > 0 && (
              <div className="pgn-actions">
                <button className={isOver ? 'primary' : undefined} onClick={() => onReview(exportPgn(), player)}>
                  Review game
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  )
}
