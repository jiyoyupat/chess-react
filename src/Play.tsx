import { useEffect, useRef, useState } from 'react'
import { Chess, type Move, type Square } from 'chess.js'
import { Engine } from './engine'
import { RATINGS, explainMove, findThreats, formatEval, uciToSan, type Rating } from './analysis'
import { LINES, plain } from './trainer'
import { Icon } from './icons'
import { Rich } from './Rich'
import { Board } from './Board'
import { HintPanel, OpeningPanel, OptionsPanel } from './panels'
import { bookPositions, findOpening, makeRater } from './rating'
import { buildPgn, chainNodes } from './pgn'
import { useMoveOptions, useMoveSound, useOpenings, type EvalStore } from './hooks'
import {
  ENGINE_URL,
  GLYPH,
  approxElo,
  averageAccuracy,
  botDelay,
  buildSquareStyles,
  capturedPieces,
  dedupeArrows,
  estimateElo,
  type Arrow,
  type Color,
  type PromotionPiece,
} from './helpers'

function getStatus(game: Chess, player: Color, thinking: boolean, override: boolean): string {
  if (game.isCheckmate()) {
    return game.turn() === player ? 'Checkmate. You lost.' : 'Checkmate. You won!'
  }
  if (game.isStalemate()) return 'Draw (stalemate).'
  if (game.isInsufficientMaterial()) return 'Draw (insufficient material).'
  if (game.isThreefoldRepetition()) return 'Draw (threefold repetition).'
  if (game.isDraw()) return 'Draw.'
  if (thinking) return 'Stockfish is thinking...'
  if (override && game.turn() !== player) {
    return `Bot override: move for ${game.turn() === 'w' ? 'White' : 'Black'}${game.inCheck() ? ' (check!)' : ''}.`
  }
  return game.inCheck() ? 'Your turn (check!).' : 'Your turn.'
}

type Editor = {
  pieces: Record<string, string> // square -> 'wK', 'bP', ...
  turn: Color
  tool: string | null // piece code to place, 'erase', or null
  error: string | null
}

const PALETTE_TYPES = ['K', 'Q', 'R', 'B', 'N', 'P']

// Builds a FEN from the editor's pieces. Castling rights are kept only where king and rook are home.
function editorFen(e: Editor): string {
  const rows: string[] = []
  for (let rank = 8; rank >= 1; rank--) {
    let row = ''
    let empty = 0
    for (const file of 'abcdefgh') {
      const p = e.pieces[file + rank]
      if (!p) {
        empty++
        continue
      }
      if (empty) row += empty
      empty = 0
      row += p[0] === 'w' ? p[1] : p[1].toLowerCase()
    }
    rows.push(row + (empty || ''))
  }
  const at = (sq: string, p: string) => e.pieces[sq] === p
  let castling = ''
  if (at('e1', 'wK') && at('h1', 'wR')) castling += 'K'
  if (at('e1', 'wK') && at('a1', 'wR')) castling += 'Q'
  if (at('e8', 'bK') && at('h8', 'bR')) castling += 'k'
  if (at('e8', 'bK') && at('a8', 'bR')) castling += 'q'
  return `${rows.join('/')} ${e.turn} ${castling || '-'} - 0 1`
}

export default function Play({
  store,
  active,
  onReview,
}: {
  store: EvalStore
  active: boolean
  onReview: (pgn: string, player: Color) => void
}) {
  const { evals, evalsRef, analyze } = store
  const gameRef = useRef(new Chess())
  const [fen, setFen] = useState(gameRef.current.fen())
  const [player, setPlayer] = useState<Color>('w')
  const [skill, setSkill] = useState(() => {
    const saved = Number(localStorage.getItem('skill'))
    return localStorage.getItem('skill') !== null && saved >= 0 && saved <= 20 ? Math.round(saved) : 10
  })
  const [engine, setEngine] = useState<Engine | null>(null) // opponent
  const [selected, setSelected] = useState<string | null>(null) // square selected for click-to-move
  const [hintFen, setHintFen] = useState<string | null>(null) // position the hint was requested for
  const sideRef = useRef<HTMLDivElement>(null)
  const [flip, setFlip] = useState(false)
  const [training, setTraining] = useState<{ line: number; mistakes: number } | null>(null)
  const [pick, setPick] = useState(0) // opening selected in the trainer dropdown
  const [notice, setNotice] = useState<string | null>(null) // trainer feedback
  const [pendingPromo, setPendingPromo] = useState<{ from: string; to: string } | null>(null)
  const [practice, setPractice] = useState(() => localStorage.getItem('practice') === '1')
  const book = useOpenings()
  const [override, setOverride] = useState(false) // you play the bot's moves yourself
  const [redoStack, setRedoStack] = useState<{ from: string; to: string; promotion?: string }[]>([]) // last item = next move to redo
  const [editor, setEditor] = useState<Editor | null>(null) // board setup mode
  const [custom, setCustom] = useState(false) // game started from a custom position
  const [pgnCopied, setPgnCopied] = useState(false)

  const game = gameRef.current
  const isOver = game.isGameOver()
  const hideAnalysis = practice && !isOver // practice mode: analysis is revealed when the game ends
  const mover = override ? game.turn() : player // whose pieces you can move right now
  const engineTurn = !isOver && !override && !editor && game.turn() !== player
  const ply = game.history().length
  const line = training ? LINES[training.line] : null
  const inLine = line !== null && ply < line.moves.length // still following the book line
  const opts = useMoveOptions(fen, game, evalsRef, !isOver && !editor && game.turn() === mover)

  useEffect(() => {
    const a = new Engine(ENGINE_URL)
    setEngine(a)
    return () => a.terminate()
  }, [])

  useEffect(() => {
    engine?.setSkill(skill)
  }, [engine, skill])

  // Computer's turn: play the book move while training, otherwise ask Stockfish.
  // The result is ignored if the state has changed in the meantime.
  useEffect(() => {
    if (!engineTurn) return
    if (inLine && line) {
      const timer = setTimeout(() => {
        gameRef.current.move(line.moves[gameRef.current.history().length])
        setRedoStack([])
        setFen(gameRef.current.fen())
      }, botDelay())
      return () => clearTimeout(timer)
    }
    if (!engine) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const started = Date.now()
    const wait = botDelay()
    engine.bestMove(fen).then((uci) => {
      if (cancelled) return
      // The engine answers in ~0.5s; hold the move back so the bot doesn't reply instantly.
      timer = setTimeout(() => {
        gameRef.current.move({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci[4],
        })
        setRedoStack([])
        setFen(gameRef.current.fen())
      }, Math.max(0, wait - (Date.now() - started)))
    })
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [engine, engineTurn, fen, inLine, line])

  useEffect(() => {
    const g = game.history({ verbose: true })
    analyze([g[0]?.before ?? game.fen(), ...g.map((m) => m.after)])
  }, [analyze, fen, game])

  useMoveSound(game, fen, player)

  // Auto-scroll the move list to the bottom on every new move.
  useEffect(() => {
    const el = sideRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [fen])

  function tryMove(from: string, to: string, promotion?: PromotionPiece): boolean {
    if (game.turn() !== mover || isOver) return false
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
      if (m.color === player && inLine && line && plain(m.san) !== plain(line.moves[ply])) {
        game.undo()
        setTraining((t) => t && { ...t, mistakes: t.mistakes + 1 })
        setNotice(`${m.san} is not the book move. Try again (Hint shows the book move).`)
        setSelected(null)
        setPendingPromo(null)
        return false
      }
    } catch {
      return false
    }
    setNotice(null)
    setSelected(null)
    setPendingPromo(null)
    setRedoStack([])
    setFen(game.fen())
    return true
  }

  function onPieceDrop({ sourceSquare, targetSquare }: { sourceSquare: string; targetSquare: string | null }) {
    if (!targetSquare) return false
    return tryMove(sourceSquare, targetSquare)
  }

  // Show move options when a piece starts being dragged, too.
  function onPieceDrag({ square }: { square: string | null }) {
    if (!square || game.turn() !== mover || isOver) return
    setSelected(game.get(square as Square)?.color === mover ? square : null)
  }

  // Click-to-move: click your own piece, then click the target square.
  function onSquareClick({ square }: { square: string }) {
    setPendingPromo(null) // clicking elsewhere cancels the promotion picker
    if (game.turn() !== mover || isOver) return
    if (selected && tryMove(selected, square)) return
    const piece = game.get(square as Square)
    if (piece?.color === mover) setSelected(square)
    else setSelected(null)
  }

  function newGame(color: Color) {
    gameRef.current = new Chess()
    setCustom(false)
    setEditor(null)
    setRedoStack([])
    setSelected(null)
    setPendingPromo(null)
    setTraining(null)
    setNotice(null)
    setPlayer(color)
    setFlip(false)
    setFen(gameRef.current.fen())
  }

  function switchSide() {
    setPlayer(player === 'w' ? 'b' : 'w')
    setFlip(false)
    setSelected(null)
    setPendingPromo(null)
    setHintFen(null)
    opts.reset()
    setRedoStack([])
  }

  function startTraining(lineIndex: number, color: Color) {
    gameRef.current = new Chess()
    setCustom(false)
    setEditor(null)
    setRedoStack([])
    setSelected(null)
    setPendingPromo(null)
    setHintFen(null)
    setNotice(null)
    setTraining({ line: lineIndex, mistakes: 0 })
    setPlayer(color)
    setFlip(false)
    setFen(gameRef.current.fen())
  }

  function stopTraining() {
    setTraining(null)
    setNotice(null)
  }

  function startEditor() {
    const pieces: Record<string, string> = {}
    for (const row of game.board()) {
      for (const sq of row) if (sq) pieces[sq.square] = sq.color + sq.type.toUpperCase()
    }
    setSelected(null)
    setPendingPromo(null)
    setHintFen(null)
    setEditor({ pieces, turn: game.turn(), tool: null, error: null })
  }

  function patchEditor(p: Partial<Editor>) {
    setEditor((e) => e && { ...e, error: null, ...p })
  }

  function editClick({ square }: { square: string }) {
    setEditor((e) => {
      if (!e || !e.tool) return e
      const pieces = { ...e.pieces }
      if (e.tool === 'erase') delete pieces[square]
      else pieces[square] = e.tool
      return { ...e, pieces, error: null }
    })
  }

  // Drag a piece to move it; dropping it off the board removes it.
  function editDrop({ sourceSquare, targetSquare }: { sourceSquare: string; targetSquare: string | null }) {
    setEditor((e) => {
      if (!e) return e
      const pieces = { ...e.pieces }
      const piece = pieces[sourceSquare]
      delete pieces[sourceSquare]
      if (targetSquare && piece) pieces[targetSquare] = piece
      return { ...e, pieces, error: null }
    })
    return true
  }

  function applyEditor() {
    if (!editor) return
    const fenStr = editorFen(editor)
    let g: Chess
    try {
      g = new Chess(fenStr)
    } catch {
      patchEditor({ error: 'Invalid position: each side needs exactly one king.' })
      return
    }
    if (Object.entries(editor.pieces).some(([sq, p]) => p[1] === 'P' && (sq[1] === '1' || sq[1] === '8'))) {
      patchEditor({ error: 'Pawns cannot stand on the first or last rank.' })
      return
    }
    // Stockfish crashes with more than 16 pieces (or 8 pawns) per side.
    for (const c of ['w', 'b']) {
      const own = Object.values(editor.pieces).filter((p) => p[0] === c)
      if (own.length > 16 || own.filter((p) => p[1] === 'P').length > 8) {
        patchEditor({
          error: `${c === 'w' ? 'White' : 'Black'} has too many pieces (max 16 per side, 8 pawns).`,
        })
        return
      }
    }
    const parts = fenStr.split(' ')
    parts[1] = editor.turn === 'w' ? 'b' : 'w'
    try {
      if (new Chess(parts.join(' ')).inCheck()) {
        patchEditor({ error: 'The side that is not to move cannot be in check.' })
        return
      }
    } catch {
      // ignore: validated above
    }
    gameRef.current = g
    setCustom(true)
    setEditor(null)
    setSelected(null)
    setPendingPromo(null)
    setHintFen(null)
    setNotice(null)
    setTraining(null)
    setRedoStack([])
    setFen(g.fen())
  }

  function undo() {
    // Take back the computer's move + the player's move (one move only in override mode).
    const undone: (Move | null)[] = []
    if (!override && game.turn() === player) undone.push(game.undo())
    undone.push(game.undo())
    setRedoStack((r) => [
      ...r,
      ...undone.flatMap((m) => (m ? [{ from: m.from, to: m.to, promotion: m.promotion }] : [])),
    ])
    setSelected(null)
    setFen(game.fen())
  }

  function redo() {
    // Replay the undone move(s); with the bot active, also its reply.
    const stack = [...redoStack]
    const replay = () => {
      const mv = stack.pop()
      if (mv) game.move(mv)
    }
    replay()
    if (!override && game.turn() !== player && stack.length) replay()
    setRedoStack(stack)
    setSelected(null)
    setFen(game.fen())
  }

  const history = game.history({ verbose: true })
  const showHint = hintFen === fen && !isOver && game.turn() === mover
  const threats = showHint ? findThreats(game, mover) : []
  const hintBook = showHint && inLine && line ? line.moves[ply] : null
  let hintBest: string | null = null
  if (hintBook) {
    try {
      const m = new Chess(fen).move(hintBook)
      hintBest = m.from + m.to + (m.promotion ?? '')
    } catch {
      hintBest = null
    }
  } else if (showHint) {
    hintBest = evals[fen]?.best ?? null
  }
  const hintSan = hintBook ?? (hintBest ? uciToSan(fen, hintBest) : null)
  const hintWhy = hintBest ? explainMove(fen, hintBest, hintBook ? undefined : evals[fen]) : []

  const squareStyles = buildSquareStyles({
    game,
    selected,
    last: history.findLast((m) => m.color !== player), // the opponent's last move
    tintFor: !hideAnalysis && !isOver && !editor ? mover : null, // your hanging pieces
    hintThreats: threats,
  })
  const arrows: Arrow[] = [...opts.arrows]
  if (hintBest) {
    arrows.push({ startSquare: hintBest.slice(0, 2), endSquare: hintBest.slice(2, 4), color: 'rgba(59, 130, 246, 0.85)' })
  }

  const rate = makeRater(evals, bookPositions(custom ? null : book, chainNodes(history)))
  const reviews = history.map((_, i) => rate(history[i], history[i - 1]))
  const info = custom ? null : findOpening(book, history)

  const current = evals[fen]
  const flipped = (player === 'b') !== flip
  const { mine, theirs, lead } = capturedPieces(history, player)

  // Feedback for the player's last move.
  let feedback: string | null = null
  let badge: { square: string; rating: Rating | 'pending' } | null = null
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].color !== player) continue
    const r = reviews[i]
    if (!r) {
      badge = { square: history[i].to, rating: 'pending' } // still analyzing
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

  function exportPgn(): string {
    return buildPgn(history, player === 'w' ? 'You' : 'Stockfish', player === 'b' ? 'You' : 'Stockfish', '*')
  }

  async function copyPgn() {
    try {
      await navigator.clipboard.writeText(exportPgn())
      setPgnCopied(true)
      setTimeout(() => setPgnCopied(false), 1500)
    } catch {
      setNotice('Could not copy to the clipboard. Use Download PGN instead.')
    }
  }

  function downloadPgn() {
    const url = URL.createObjectURL(new Blob([exportPgn()], { type: 'application/x-chess-pgn' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'game.pgn'
    a.click()
    URL.revokeObjectURL(url)
  }

  // A game that starts with Black to move gets an empty White cell in the first row.
  const offset = history[0]?.color === 'b' ? 1 : 0
  const rows: number[] = []
  for (let i = -offset; i < history.length; i += 2) rows.push(i)
  function cell(i: number) {
    const m = history[i]
    if (!m) return <td />
    const r = hideAnalysis ? null : reviews[i]
    return (
      <td className={r ? `mv ${r.rating}` : 'mv'}>
        {m.san}
        {r && <sup title={RATINGS[r.rating].label}> {RATINGS[r.rating].symbol}</sup>}
        {!hideAnalysis && <small> {formatEval(evals[m.after])}</small>}
      </td>
    )
  }

  return (
    <>
    <div className="boardrow">
      <Board
        id="play-board"
        animate={active}
        position={
          editor
            ? Object.fromEntries(Object.entries(editor.pieces).map(([sq, p]) => [sq, { pieceType: p }]))
            : fen
        }
        flipped={flipped}
        player={player}
        mine={mine}
        theirs={theirs}
        lead={lead}
        current={current}
        hideEval={hideAnalysis}
        badge={hideAnalysis || editor ? null : badge}
        promo={pendingPromo && { ...pendingPromo, color: mover }}
        onPromote={(from, to, piece) => tryMove(from, to, piece)}
        onCancelPromo={() => setPendingPromo(null)}
        squareStyles={editor ? {} : squareStyles}
        arrows={editor ? [] : dedupeArrows(arrows)}
        allowDragging={editor ? true : !isOver && game.turn() === mover && !pendingPromo}
        onPieceDrop={editor ? editDrop : onPieceDrop}
        onPieceDrag={editor ? undefined : onPieceDrag}
        onSquareClick={editor ? editClick : onSquareClick}
      />
      <aside className="side">
        <div className="sidebox">
          <div className="info">
            <div className="pinned">
              <p className="status">
                {engine ? <Rich text={getStatus(game, player, engineTurn, override)} /> : 'Loading engine...'}
              </p>
              <div className="controls iconbar">
                <button onClick={() => newGame('w')} title="New game as White" aria-label="Play as White">
                  <Icon name="white" />
                </button>
                <button onClick={() => newGame('b')} title="New game as Black" aria-label="Play as Black">
                  <Icon name="black" />
                </button>
                <button
                  onClick={undo}
                  disabled={history.length < (override ? 1 : 2)}
                  title="Undo"
                  aria-label="Undo"
                >
                  <Icon name="undo" />
                </button>
                <button onClick={redo} disabled={redoStack.length === 0} title="Redo" aria-label="Redo">
                  <Icon name="redo" />
                </button>
                <button
                  onClick={() => (editor ? setEditor(null) : startEditor())}
                  title="Edit board: move, remove or add pieces, then play from the new position"
                  aria-label="Edit board"
                  aria-pressed={editor !== null}
                >
                  <Icon name="edit" />
                </button>
                <button onClick={() => setFlip(!flip)} title="Flip board" aria-label="Flip board" aria-pressed={flip}>
                  <Icon name="flip" />
                </button>
                <button
                  onClick={switchSide}
                  disabled={training !== null || editor !== null}
                  title="Switch sides: keep the current position and play the other color"
                  aria-label="Switch sides"
                >
                  <Icon name="swap" />
                </button>
                <button
                  onClick={() => {
                    setOverride(!override)
                    setSelected(null)
                    setPendingPromo(null)
                  }}
                  title="Bot override: pause the bot and move its pieces yourself"
                  aria-label="Bot override"
                  aria-pressed={override}
                >
                  <Icon name="bot" />
                </button>
                <button
                  onClick={() => setHintFen(showHint ? null : fen)}
                  disabled={isOver || game.turn() !== mover}
                  title={showHint ? 'Hide hint' : 'Hint'}
                  aria-label="Hint"
                  aria-pressed={showHint}
                >
                  <Icon name="hint" />
                </button>
                <button
                  onClick={opts.toggleOnce}
                  disabled={isOver || game.turn() !== mover || editor !== null || opts.always}
                  title="Move options: sample moves from best to blunder"
                  aria-label="Move options"
                  aria-pressed={opts.show}
                >
                  <Icon name="options" />
                </button>
                <button
                  onClick={opts.toggleAlways}
                  disabled={editor !== null}
                  title="All moves: always show every legal move with its rating and evaluation, with arrows"
                  aria-label="All moves"
                  aria-pressed={opts.always}
                >
                  <Icon name="allMoves" />
                </button>
                <button
                  onClick={() => {
                    localStorage.setItem('practice', practice ? '0' : '1')
                    setPractice(!practice)
                  }}
                  title="Practice mode: hides the evaluation bar, move ratings, and accuracy until the game ends"
                  aria-label="Practice"
                  aria-pressed={practice}
                >
                  <Icon name={practice ? 'eyeOff' : 'eye'} />
                </button>
                <label title="Approximate strength; actual play depends on your device and the engine's thinking time">
                  Level: {skill} (~{approxElo(skill)} Elo)
                  <input
                    type="range"
                    min={0}
                    max={20}
                    value={skill}
                    onChange={(e) => {
                      const v = Number(e.target.value)
                      localStorage.setItem('skill', String(v))
                      setSkill(v)
                    }}
                  />
                </label>
              </div>
            </div>
            {editor && (
              <div className="editor">
                <strong>Edit board</strong>
                <p>
                  Pick a piece, then click squares to place it. Drag pieces to move them; drag one off the board
                  to remove it.
                </p>
                <div className="palette">
                  {(['w', 'b'] as Color[]).map((c) => (
                    <div key={c} className="palette-row">
                      {PALETTE_TYPES.map((t) => {
                        const code = c + t
                        return (
                          <button
                            key={code}
                            onClick={() => patchEditor({ tool: editor.tool === code ? null : code })}
                            aria-pressed={editor.tool === code}
                            title={`${c === 'w' ? 'White' : 'Black'} ${t}`}
                          >
                            {GLYPH[c][t.toLowerCase()]}
                          </button>
                        )
                      })}
                    </div>
                  ))}
                  <div className="palette-row">
                    <button
                      className="wide"
                      onClick={() => patchEditor({ tool: editor.tool === 'erase' ? null : 'erase' })}
                      aria-pressed={editor.tool === 'erase'}
                    >
                      Eraser
                    </button>
                  </div>
                </div>
                <div className="controls">
                  <button onClick={() => patchEditor({ turn: 'w' })} aria-pressed={editor.turn === 'w'}>
                    White to move
                  </button>
                  <button onClick={() => patchEditor({ turn: 'b' })} aria-pressed={editor.turn === 'b'}>
                    Black to move
                  </button>
                </div>
                <div className="controls">
                  <button onClick={startEditor}>Reset</button>
                  <button
                    onClick={() => {
                      const std = new Chess()
                      const pieces: Record<string, string> = {}
                      for (const row of std.board()) {
                        for (const sq of row) if (sq) pieces[sq.square] = sq.color + sq.type.toUpperCase()
                      }
                      patchEditor({ pieces, turn: 'w' })
                    }}
                  >
                    Start position
                  </button>
                  <button onClick={() => patchEditor({ pieces: {} })}>Clear</button>
                  <button onClick={applyEditor}>Play from here</button>
                  <button onClick={() => setEditor(null)}>Cancel</button>
                </div>
                {editor.error && <p className="notice">{editor.error}</p>}
              </div>
            )}
            <div className="trainer">
              <strong>Opening trainer</strong>
              {training && line ? (
                <>
                  <p>
                    {line.name}:{' '}
                    {inLine
                      ? `move ${Math.floor(ply / 2) + 1} of ${Math.ceil(line.moves.length / 2)}`
                      : 'line complete! Keep playing or pick another opening.'}{' '}
                    · mistakes: {training.mistakes}
                  </p>
                  {notice && (
                    <p className="notice">
                      <Rich text={notice} />
                    </p>
                  )}
                  <button onClick={stopTraining}>{inLine ? 'Stop training' : 'Finish'}</button>
                </>
              ) : (
                <div className="controls">
                  <select value={pick} onChange={(e) => setPick(Number(e.target.value))}>
                    {LINES.map((l, i) => (
                      <option key={l.name} value={i}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                  <button onClick={() => startTraining(pick, 'w')}>Train as White</button>
                  <button onClick={() => startTraining(pick, 'b')}>Train as Black</button>
                </div>
              )}
            </div>
            {feedback && !hideAnalysis && (
              <p className="feedback">
                <Rich text={feedback} />
              </p>
            )}
            {opts.show && <OptionsPanel opts={opts} />}
            {info && <OpeningPanel info={info} />}
          </div>
          <div className="movesbox" ref={sideRef}>
            <div className="accuracy">
              {hideAnalysis ? (
                'Analysis hidden (practice mode). It is revealed when the game ends.'
              ) : (
                <>
                  <div className="statrow">
                    <span className="statlabel">Accuracy</span>
                    <span>
                      White <b className="stat">{averageAccuracy(reviews, history, 'w')}</b>
                    </span>
                    <span>
                      Black <b className="stat">{averageAccuracy(reviews, history, 'b')}</b>
                    </span>
                  </div>
                  <div className="statrow">
                    <span className="statlabel">Est. Elo</span>
                    <span>
                      White <b className="stat">{estimateElo(evals, history, 'w')}</b>
                    </span>
                    <span>
                      Black <b className="stat">{estimateElo(evals, history, 'b')}</b>
                    </span>
                  </div>
                </>
              )}
            </div>
            <table className="moves">
              <tbody>
                {rows.map((i) => (
                  <tr key={i}>
                    <th>{(i + offset) / 2 + 1}.</th>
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
                <button onClick={copyPgn}>{pgnCopied ? 'Copied!' : 'Copy PGN'}</button>
                <button onClick={downloadPgn}>Download PGN</button>
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
    {showHint && (
      <HintPanel foe={false} book={hintBook !== null} san={hintSan} best={hintBest} why={hintWhy} threats={threats} />
    )}
    </>
  )
}
