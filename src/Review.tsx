import { Fragment, useEffect, useRef, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { RATINGS, explainMove, explainPlayed, findThreats, formatEval, uciToSan, type Rating } from './analysis'
import { Icon } from './icons'
import { Rich } from './Rich'
import { Board } from './Board'
import { GameFinder } from './GameFinder'
import { HintPanel, OpeningPanel, OptionsPanel, SummaryPanel } from './panels'
import { bookPositions, findOpening, makeRater } from './rating'
import {
  activeLine,
  buildTreePgn,
  mainLine,
  moveNo,
  parsePgn,
  pathTo,
  playInto,
  replayTo,
  withCursor,
  type Review as ReviewState,
} from './pgn'
import { useMoveOptions, useMoveSound, useOpenings, type EvalStore } from './hooks'
import { buildSummary, buildTips } from './summary'
import {
  averageAccuracy,
  buildSquareStyles,
  capturedPieces,
  dedupeArrows,
  estimateElo,
  RATING_COLOR,
  type Arrow,
  type Color,
  type PromotionPiece,
} from './helpers'

export type ReviewRequest = { pgn: string; player: Color; nonce: number }

const START_FEN = new Chess().fen()

export default function Review({
  store,
  active,
  incoming,
}: {
  store: EvalStore
  active: boolean
  incoming: ReviewRequest | null
}) {
  const { evals, evalsRef, analyze } = store
  const gameRef = useRef(new Chess())
  const [fen, setFen] = useState(gameRef.current.fen())
  const [review, setReview] = useState<ReviewState | null>(null)
  const [player, setPlayer] = useState<Color>('w')
  const [flip, setFlip] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [pendingPromo, setPendingPromo] = useState<{ from: string; to: string } | null>(null)
  const [reviewHint, setReviewHint] = useState(() => localStorage.getItem('reviewHint') === '1') // hint always on
  const [showSummary, setShowSummary] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [pgnText, setPgnText] = useState('')
  const [pgnError, setPgnError] = useState<string | null>(null)
  const [pgnCopied, setPgnCopied] = useState(false)
  const sideRef = useRef<HTMLDivElement>(null)
  const book = useOpenings()

  const game = gameRef.current
  const lineIds = review ? activeLine(review) : [] // node ids of the line being viewed
  const lineMoves = review ? lineIds.map((id) => review.nodes[id].move!) : []
  const mainIds = review ? mainLine(review.nodes) : []
  const isOver = game.isGameOver()
  const ply = game.history().length
  const opts = useMoveOptions(fen, game, evalsRef, review !== null && !isOver)

  function load(text: string, color: Color = 'w') {
    let r: ReviewState
    try {
      r = parsePgn(text)
    } catch (e) {
      setPgnError(e instanceof Error ? e.message : 'Could not read this PGN.')
      return
    }
    gameRef.current = new Chess(r.startFen)
    setReview(r)
    setPgnText('')
    setPgnError(null)
    setImportOpen(false)
    setSelected(null)
    setPendingPromo(null)
    opts.reset()
    setPlayer(color)
    setFlip(false)
    setFen(gameRef.current.fen())
  }

  // A game sent from the Play tab.
  const handled = useRef(0)
  useEffect(() => {
    if (!incoming || incoming.nonce === handled.current) return
    handled.current = incoming.nonce
    load(incoming.pgn, incoming.player)
  }, [incoming])

  useEffect(() => {
    if (!review) return
    analyze([review.startFen, ...review.nodes.slice(1).map((n) => n.move!.after)])
  }, [analyze, review])

  useMoveSound(game, fen, player)

  // Keep the current move in view.
  useEffect(() => {
    sideRef.current?.querySelector('.cur')?.scrollIntoView({ block: 'nearest' })
  }, [fen])

  function jumpTo(r: ReviewState, id: number) {
    const path = pathTo(r.nodes, id)
    gameRef.current = replayTo(path.map((i) => r.nodes[i].move!), path.length, r.startFen)
    setReview(withCursor(r, id))
    setSelected(null)
    setPendingPromo(null)
    setFen(gameRef.current.fen())
  }

  // Position `n` plies into the line being viewed.
  function goTo(n: number) {
    if (!review) return
    const target = Math.max(0, Math.min(lineIds.length, n))
    jumpTo(review, target === 0 ? 0 : lineIds[target - 1])
  }

  // Removes the current move (and everything after it) from the tree.
  function deleteMove() {
    if (!review || review.cur === 0) return
    const parent = review.nodes[review.cur].parent
    const nodes = review.nodes.slice()
    nodes[parent] = { ...nodes[parent], children: nodes[parent].children.filter((c) => c !== review.cur), pref: -1 }
    jumpTo({ ...review, nodes }, parent)
  }

  function closeGame() {
    gameRef.current = new Chess()
    setReview(null)
    setShowSummary(false)
    setSelected(null)
    setPendingPromo(null)
    opts.reset()
    setFen(gameRef.current.fen())
  }

  // Arrow keys step through the game while this tab is visible.
  useEffect(() => {
    if (!active || !review) return
    const onKey = (e: KeyboardEvent) => {
      const tag = e.target instanceof HTMLElement ? e.target.tagName : ''
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      const n = game.history().length
      if (e.key === 'ArrowLeft') goTo(n - 1)
      else if (e.key === 'ArrowRight') goTo(n + 1)
      else if (e.key === 'Home') goTo(0)
      else if (e.key === 'End') goTo(lineMoves.length)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, review, fen])

  const canMove = review !== null && !isOver

  function tryMove(from: string, to: string, promotion?: PromotionPiece): boolean {
    if (!review || !canMove) return false
    // A pawn reaching the last rank: ask which piece to promote to.
    if (
      !promotion &&
      game.moves({ square: from as Square, verbose: true }).some((m) => m.to === to && m.promotion)
    ) {
      setPendingPromo({ from, to })
      setSelected(null)
      return false
    }
    try {
      const m = game.move({ from, to, promotion })
      setReview(playInto(review, m))
    } catch {
      return false
    }
    setSelected(null)
    setPendingPromo(null)
    setFen(game.fen())
    return true
  }

  function onPieceDrop({ sourceSquare, targetSquare }: { sourceSquare: string; targetSquare: string | null }) {
    if (!targetSquare) return false
    return tryMove(sourceSquare, targetSquare)
  }

  function onPieceDrag({ square }: { square: string | null }) {
    if (!square || !canMove) return
    setSelected(game.get(square as Square)?.color === game.turn() ? square : null)
  }

  function onSquareClick({ square }: { square: string }) {
    setPendingPromo(null)
    if (!canMove) return
    if (selected && tryMove(selected, square)) return
    const piece = game.get(square as Square)
    setSelected(piece?.color === game.turn() ? square : null)
  }

  function setSide(color: Color) {
    setPlayer(color)
    setFlip(false)
    setSelected(null)
    setPendingPromo(null)
    opts.reset()
  }

  const history = game.history({ verbose: true })
  const custom = review !== null && review.startFen !== START_FEN
  const mover = game.turn()
  const showHint = reviewHint && canMove
  const foe = mover !== player // the hint is about the opponent's move
  const threats = showHint ? findThreats(game, mover) : []
  const hintBest = showHint ? (evals[fen]?.best ?? null) : null
  const hintSan = hintBest ? uciToSan(fen, hintBest) : null
  const hintWhy = hintBest ? explainMove(fen, hintBest, evals[fen], foe) : []

  const squareStyles = buildSquareStyles({
    game,
    selected,
    last: history.at(-1),
    tintFor: canMove ? player : null,
    hintThreats: threats,
  })
  const arrows: Arrow[] = [...opts.arrows]
  if (hintBest) {
    arrows.push({
      startSquare: hintBest.slice(0, 2),
      endSquare: hintBest.slice(2, 4),
      color: foe ? 'rgba(220, 38, 38, 0.85)' : 'rgba(59, 130, 246, 0.85)',
    })
  }

  const rate = makeRater(evals, review && !custom ? bookPositions(book, review.nodes) : new Set<string>())
  const reviews = history.map((_, i) => rate(history[i], history[i - 1]))
  const allReviews = lineMoves.map((_, i) => rate(lineMoves[i], lineMoves[i - 1]))
  const info = custom ? null : findOpening(book, history)
  const summary = showSummary && lineMoves.length > 0 ? buildSummary(lineMoves, allReviews, evals, player) : null
  const tips = summary ? buildTips(summary, player) : null

  const current = evals[fen]
  const flipped = (player === 'b') !== flip
  const { mine, theirs, lead } = capturedPieces(history, player)

  // Feedback for the last move played.
  let feedback: string | null = null
  let badge: { square: string; rating: Rating | 'pending' } | null = null
  let why: string[] = [] // why the last move got its rating
  let whyRating: Rating | null = null
  if (history.length > 0) {
    const i = history.length - 1
    const r = reviews[i]
    if (!r) {
      badge = { square: history[i].to, rating: 'pending' } // still analyzing
    } else {
      const { label, symbol } = RATINGS[r.rating]
      feedback = `${history[i].color === player ? 'You: ' : 'Opponent: '}${history[i].san} ${symbol} ${label}`
      badge = { square: history[i].to, rating: r.rating }
      const before = evals[history[i].before]
      const after = evals[history[i].after]
      if (before && after) {
        why = explainPlayed(history[i], before, after, r, history[i].color !== player)
        whyRating = r.rating
      }
      if (r.best) {
        const played = history[i].from + history[i].to + (history[i].promotion ?? '')
        const san = played === r.best ? null : uciToSan(history[i].before, r.best)
        if (san) feedback += ` (best: ${san})`
      }
    }
  }

  async function copyPgn() {
    if (!review) return
    try {
      await navigator.clipboard.writeText(buildTreePgn(review))
      setPgnCopied(true)
      setTimeout(() => setPgnCopied(false), 1500)
    } catch {
      setPgnError('Could not copy to the clipboard. Use Download PGN instead.')
    }
  }

  function downloadPgn() {
    if (!review) return
    const url = URL.createObjectURL(new Blob([buildTreePgn(review)], { type: 'application/x-chess-pgn' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'game.pgn'
    a.click()
    URL.revokeObjectURL(url)
  }

  // The table shows the main line; variations appear in rows beneath the move they replace.
  const tableMoves = mainIds.map((id) => review!.nodes[id].move!)
  // A game that starts with Black to move gets an empty White cell in the first row.
  const offset = tableMoves[0]?.color === 'b' ? 1 : 0
  const rows: number[] = []
  for (let i = -offset; i < tableMoves.length; i += 2) rows.push(i)

  function moveCell(id: number, className: string, prefix?: string) {
    const r = review!
    const m = r.nodes[id].move!
    const rt = rate(m, r.nodes[r.nodes[id].parent].move ?? undefined)
    return (
      <span
        key={id}
        className={`${rt ? `mv ${rt.rating}` : 'mv'} pick${id === r.cur ? ' cur' : ''}${className}`}
        onClick={() => jumpTo(r, id)}
      >
        {prefix}
        {m.san}
        {rt && <sup title={RATINGS[rt.rating].label}> {RATINGS[rt.rating].symbol}</sup>}
        <small> {formatEval(evals[m.after])}</small>
      </span>
    )
  }

  function cell(i: number) {
    const id = mainIds[i]
    if (!review || id === undefined) return <td />
    const m = review.nodes[id].move!
    const r = rate(m, review.nodes[review.nodes[id].parent].move ?? undefined)
    return (
      <td
        className={`${r ? `mv ${r.rating}` : 'mv'} pick${id === review.cur ? ' cur' : ''}`}
        onClick={() => jumpTo(review, id)}
      >
        {m.san}
        {r && <sup title={RATINGS[r.rating].label}> {RATINGS[r.rating].symbol}</sup>}
        <small> {formatEval(evals[m.after])}</small>
      </td>
    )
  }

  // Variations replacing the main-line moves of a row, as running text in parentheses.
  function variationRow(i: number) {
    if (!review) return null
    const alts = [i, i + 1].flatMap((k) => {
      const id = mainIds[k]
      return id === undefined ? [] : review.nodes[review.nodes[id].parent].children.slice(1)
    })
    if (alts.length === 0) return null
    const token = (id: number, force: boolean) => {
      const m = review.nodes[id].move!
      const num = m.color === 'w' ? `${moveNo(m)}. ` : force ? `${moveNo(m)}... ` : ''
      return <Fragment key={id}>{moveCell(id, '', num)} </Fragment>
    }
    const walk = (parent: number, force: boolean, out: React.ReactNode[]) => {
      const kids = review.nodes[parent].children
      if (kids.length === 0) return
      out.push(token(kids[0], force))
      for (const alt of kids.slice(1)) {
        out.push(<span key={`o${alt}`}>( </span>)
        out.push(token(alt, true))
        walk(alt, false, out)
        out.push(<span key={`c${alt}`}>) </span>)
      }
      walk(kids[0], kids.length > 1, out)
    }
    return alts.map((alt) => {
      const out: React.ReactNode[] = [token(alt, true)]
      walk(alt, false, out)
      return (
        <tr key={`v${alt}`} className="varrow">
          <td colSpan={3}>{out}</td>
        </tr>
      )
    })
  }

  const backToMain = () => {
    if (!review) return
    let n = review.cur
    while (n > 0 && !mainIds.includes(n)) n = review.nodes[n].parent
    // Forget the custom branches so › follows the PGN again.
    jumpTo({ ...review, nodes: review.nodes.map((x) => ({ ...x, pref: -1 })) }, n)
  }

  const showImport = importOpen || review === null

  return (
    <>
      <div className="boardrow">
        <Board
          id="review-board"
          animate={active}
          fog={review !== null && review.cur !== 0 && !mainIds.includes(review.cur)}
          position={fen}
          flipped={flipped}
          player={player}
          mine={mine}
          theirs={theirs}
          lead={lead}
          current={current}
          badge={badge}
          promo={pendingPromo && { ...pendingPromo, color: mover }}
          onPromote={(from, to, piece) => tryMove(from, to, piece)}
          onCancelPromo={() => setPendingPromo(null)}
          squareStyles={squareStyles}
          arrows={dedupeArrows(arrows)}
          allowDragging={canMove && !pendingPromo}
          onPieceDrop={onPieceDrop}
          onPieceDrag={onPieceDrag}
          onSquareClick={onSquareClick}
        />
        <aside className="side">
          <div className="sidebox">
            <div className={`info${review ? '' : ' full'}`}>
              <div className="pinned">
                <p className="status">
                  {review ? `Reviewing: move ${ply} of ${lineMoves.length}` : 'Import a game to review it.'}
                </p>
                <div className="controls iconbar">
                  <button
                    onClick={() => setImportOpen(!importOpen)}
                    disabled={review === null}
                    title="Import PGN: replay a game from Chess.com or Lichess"
                    aria-label="Import PGN"
                    aria-pressed={showImport}
                  >
                    <Icon name="file" />
                  </button>
                  <button onClick={() => setFlip(!flip)} title="Flip board" aria-label="Flip board" aria-pressed={flip}>
                    <Icon name="flip" />
                  </button>
                  <button
                    onClick={() => {
                      localStorage.setItem('reviewHint', reviewHint ? '0' : '1')
                      setReviewHint(!reviewHint)
                    }}
                    title="Always show the hint"
                    aria-label="Always show hint"
                    aria-pressed={reviewHint}
                  >
                    <Icon name="hint" />
                  </button>
                  <button
                    onClick={opts.toggleOnce}
                    disabled={!canMove || opts.always}
                    title="Move options: sample moves from best to blunder"
                    aria-label="Move options"
                    aria-pressed={opts.show}
                  >
                    <Icon name="options" />
                  </button>
                  <button
                    onClick={opts.toggleAlways}
                    title="All moves: always show every legal move with its rating and evaluation, with arrows"
                    aria-label="All moves"
                    aria-pressed={opts.always}
                  >
                    <Icon name="allMoves" />
                  </button>
                </div>
              </div>
              {showImport && (
                <div className="editor">
                  <strong>Import PGN</strong>
                  <p>Paste a game from Chess.com or Lichess to replay it with move ratings.</p>
                  <textarea
                    className="pgn"
                    rows={6}
                    value={pgnText}
                    placeholder="1. e4 e5 2. Nf3 Nc6 ..."
                    onChange={(e) => {
                      setPgnText(e.target.value)
                      setPgnError(null)
                    }}
                  />
                  <div className="controls">
                    <button className="primary" onClick={() => load(pgnText)} disabled={!pgnText.trim()}>
                      Load game
                    </button>
                    {review && <button onClick={() => setImportOpen(false)}>Cancel</button>}
                  </div>
                  {pgnError && <p className="notice">{pgnError}</p>}
                  <GameFinder onPick={(pgn, color) => load(pgn, color)} />
                </div>
              )}
              {review && (
                <div className="editor">
                  <strong>Game review</strong>
                  <p>
                    {review.white}
                    {player === 'w' ? ' (you)' : ''} vs {review.black}
                    {player === 'b' ? ' (you)' : ''} · {review.result}
                  </p>
                  <div className="controls">
                    <span>I play:</span>
                    <button onClick={() => setSide('w')} aria-pressed={player === 'w'} title="You are White; the opponent is Black">
                      White
                    </button>
                    <button onClick={() => setSide('b')} aria-pressed={player === 'b'} title="You are Black; the opponent is White">
                      Black
                    </button>
                  </div>
                  <div className="controls">
                    <button onClick={() => goTo(0)} disabled={ply === 0} title="First position" aria-label="First position">
                      «
                    </button>
                    <button onClick={() => goTo(ply - 1)} disabled={ply === 0} title="Previous move" aria-label="Previous move">
                      ‹
                    </button>
                    <button
                      onClick={backToMain}
                      disabled={lineIds.length === mainIds.length && lineIds.every((id, i) => id === mainIds[i])}
                      title="Back to the PGN: leave the custom branch, then › follows the PGN moves"
                      aria-label="Back to the PGN line"
                    >
                      <Icon name="mainLine" />
                    </button>
                    <button
                      onClick={() => goTo(ply + 1)}
                      disabled={ply === lineMoves.length}
                      title="Next move"
                      aria-label="Next move"
                    >
                      ›
                    </button>
                    <button
                      onClick={() => goTo(lineMoves.length)}
                      disabled={ply === lineMoves.length}
                      title="Last position"
                      aria-label="Last position"
                    >
                      »
                    </button>
                    <button onClick={deleteMove} disabled={review.cur === 0} title="Delete this move and everything after it">
                      Delete move
                    </button>
                    <button onClick={closeGame}>Close game</button>
                  </div>
                </div>
              )}
              {feedback && (
                <p className="feedback">
                  <Rich text={feedback} />
                </p>
              )}
              {whyRating && why.length > 0 && (
                <div className="hint why" style={{ borderLeftColor: RATING_COLOR[whyRating] }}>
                  <strong>{['brilliant', 'great', 'excellent', 'good'].includes(whyRating) ? 'Why it works' : 'What went wrong'}</strong>
                  <ul>
                    {why.map((t) => (
                      <li key={t}>
                        <Rich text={t} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {opts.show && <OptionsPanel opts={opts} />}
              {info && <OpeningPanel info={info} />}
            </div>
            <div className="movesbox" ref={sideRef}>
              {review && (
                <>
                  <div className="accuracy">
                    <div className="statrow">
                      <span className="statlabel">Accuracy</span>
                      <span>
                        White{player === 'w' ? ' (you)' : ''}{' '}
                        <b className="stat">{averageAccuracy(allReviews, lineMoves, 'w')}</b>
                      </span>
                      <span>
                        Black{player === 'b' ? ' (you)' : ''}{' '}
                        <b className="stat">{averageAccuracy(allReviews, lineMoves, 'b')}</b>
                      </span>
                    </div>
                    <div className="statrow">
                      <span className="statlabel">Est. Elo</span>
                      <span>
                        White <b className="stat">{estimateElo(evals, lineMoves, 'w')}</b>
                      </span>
                      <span>
                        Black <b className="stat">{estimateElo(evals, lineMoves, 'b')}</b>
                      </span>
                    </div>
                  </div>
                  <table className="moves">
                    <tbody>
                      {rows.map((i) => (
                        <Fragment key={i}>
                          <tr>
                            <th>{moveNo(tableMoves[Math.max(i, 0)])}.</th>
                            {cell(i)}
                            {cell(i + 1)}
                          </tr>
                          {variationRow(i)}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                  <div className="pgn-actions">
                    <button onClick={copyPgn}>{pgnCopied ? 'Copied!' : 'Copy PGN'}</button>
                    <button onClick={downloadPgn}>Download PGN</button>
                    <button onClick={() => setShowSummary(!showSummary)} aria-pressed={showSummary}>
                      Summary
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </aside>
      </div>
      {showHint && (
        <HintPanel foe={foe} book={false} san={hintSan} best={hintBest} why={hintWhy} threats={threats} />
      )}
      {summary && tips && (
        <SummaryPanel
          summary={summary}
          tips={tips}
          player={player}
          evals={evals}
          history={lineMoves}
          info={info}
          onClose={() => setShowSummary(false)}
        />
      )}
    </>
  )
}
