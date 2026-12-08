import { useEffect, useRef, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { Icon } from './icons'
import { Board } from './Board'
import { useMoveSound } from './hooks'
import { buildSquareStyles, dedupeArrows, type Arrow, type Color, type PromotionPiece } from './helpers'

type Puzzle = { id: string; fen: string; moves: string; rating: number; themes: string }

type Saved = { rating: number; done: string[]; solved: number; streak: number }

const START_RATING = 800

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem('puzzleState') ?? '')
    if (typeof s.rating === 'number' && Array.isArray(s.done)) return { solved: 0, streak: 0, ...s }
  } catch {
    // no saved state yet
  }
  return { rating: START_RATING, done: [], solved: 0, streak: 0 }
}

/** "hangingPiece" -> "Hanging piece" */
function themeName(t: string): string {
  const s = t.replace(/([A-Z])/g, ' $1').toLowerCase()
  return s[0].toUpperCase() + s.slice(1)
}

// Themes that only describe the phase or size of the puzzle; they say nothing about the idea.
const BORING = new Set(['short', 'long', 'veryLong', 'oneMove', 'opening', 'middlegame', 'endgame', 'crushing', 'advantage'])

let puzzlesPromise: Promise<Puzzle[]> | null = null
function loadPuzzles(): Promise<Puzzle[]> {
  puzzlesPromise ??= import('./puzzles.json').then((m) => m.default as unknown as Puzzle[])
  return puzzlesPromise
}

export default function Puzzles({ active }: { active: boolean }) {
  const gameRef = useRef(new Chess())
  const [fen, setFen] = useState(gameRef.current.fen())
  const [all, setAll] = useState<Puzzle[] | null>(null)
  const [saved, setSaved] = useState<Saved>(load)
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null)
  const [k, setK] = useState(0) // index of the next move of the solution
  const [failed, setFailed] = useState(false) // a mistake, hint or skip already counted against the rating
  const [hint, setHint] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [gain, setGain] = useState<number | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [pendingPromo, setPendingPromo] = useState<{ from: string; to: string } | null>(null)
  const settled = useRef(false) // rating updated for this puzzle already

  const game = gameRef.current
  const moves = puzzle ? puzzle.moves.split(' ') : []
  const player: Color = puzzle ? (puzzle.fen.split(' ')[1] === 'w' ? 'b' : 'w') : 'w' // the first move is the opponent's
  const solved = puzzle !== null && k >= moves.length
  const myTurn = puzzle !== null && !solved && k % 2 === 1

  useMoveSound(game, fen, player)

  useEffect(() => {
    loadPuzzles().then(setAll)
  }, [])

  function persist(s: Saved) {
    localStorage.setItem('puzzleState', JSON.stringify(s))
    setSaved(s)
  }

  function next(from: Saved = saved) {
    if (!all) return
    let pool = all.filter((p) => !from.done.includes(p.id))
    let state = from
    if (pool.length === 0) {
      state = { ...from, done: [] } // seen everything: start over
      pool = all
    }
    // Prefer puzzles close to your rating; widen the window until something fits.
    let near: Puzzle[] = []
    for (let w = 100; near.length === 0; w += 100) near = pool.filter((p) => Math.abs(p.rating - state.rating) <= w)
    const p = near[Math.floor(Math.random() * near.length)]
    gameRef.current = new Chess(p.fen)
    settled.current = false
    setPuzzle(p)
    setK(0)
    setFailed(false)
    setHint(false)
    setMsg(null)
    setGain(null)
    setSelected(null)
    setPendingPromo(null)
    setFen(gameRef.current.fen())
    if (state !== from) persist(state)
  }

  useEffect(() => {
    if (all && !puzzle) next()
  }, [all])

  // The opponent's moves in the puzzle are played automatically.
  useEffect(() => {
    if (!puzzle || k >= moves.length || k % 2 === 1) return
    const timer = setTimeout(() => {
      const uci = moves[k]
      gameRef.current.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
      setFen(gameRef.current.fen())
      setK(k + 1)
    }, k === 0 ? 700 : 450)
    return () => clearTimeout(timer)
  }, [puzzle, k])

  // Updates the puzzle rating (Elo style) once per puzzle; `score` is 1 for a clean solve, 0 for a failure.
  function settle(score: 0 | 1): Saved {
    if (!puzzle || settled.current) return saved
    settled.current = true
    const expected = 1 / (1 + 10 ** ((puzzle.rating - saved.rating) / 400))
    const delta = Math.round(32 * (score - expected))
    const done = saved.done.includes(puzzle.id) ? saved.done : [...saved.done, puzzle.id]
    const state = {
      rating: Math.max(400, saved.rating + delta),
      done,
      solved: saved.solved + score,
      streak: score ? saved.streak + 1 : 0,
    }
    persist(state)
    setGain(delta)
    return state
  }

  function fail(message: string) {
    setFailed(true)
    settle(0)
    setMsg(message)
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
    let uci: string
    try {
      const m = game.move({ from, to, promotion })
      uci = m.from + m.to + (m.promotion ?? '')
    } catch {
      return false
    }
    setSelected(null)
    setPendingPromo(null)
    // Any checkmate also counts: some puzzles have more than one way to mate.
    if (uci !== moves[k] && !game.isCheckmate()) {
      game.undo()
      fail('Not that one. Try again.')
      return false
    }
    setMsg(null)
    setHint(false)
    setFen(game.fen())
    setK(k + 1)
    if (k + 1 >= moves.length) settle(failed ? 0 : 1)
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

  const history = game.history({ verbose: true })
  const arrows: Arrow[] = []
  if (hint && myTurn) {
    arrows.push({
      startSquare: moves[k].slice(0, 2),
      endSquare: moves[k].slice(2, 4),
      color: 'rgba(59, 130, 246, 0.85)',
    })
  }
  const squareStyles = buildSquareStyles({
    game,
    selected,
    last: history.at(-1),
    tintFor: null,
    hintThreats: [],
  })

  const themes = puzzle ? puzzle.themes.split(' ').filter((t) => !BORING.has(t)) : []
  const status = !puzzle
    ? 'Loading puzzles...'
    : solved
      ? failed
        ? 'Done, but not clean.'
        : 'Solved!'
      : myTurn
        ? `Find the best move for ${player === 'w' ? 'White' : 'Black'}.`
        : 'Watch the opponent...'

  return (
    <div className="boardrow">
      <Board
        id="puzzle-board"
        animate={active}
        position={fen}
        flipped={player === 'b'}
        player={player}
        mine={[]}
        theirs={[]}
        lead={0}
        current={undefined}
        hideEval
        badge={null}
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
              <p className="status">{status}</p>
              <div className="controls iconbar">
                <button
                  onClick={() => {
                    if (!hint) fail('Hint used: this one will not count as clean.')
                    setHint(!hint)
                  }}
                  disabled={!myTurn}
                  title="Hint: show the move (counts against your rating)"
                  aria-label="Hint"
                  aria-pressed={hint && myTurn}
                >
                  <Icon name="hint" />
                </button>
                <button
                  className={solved ? 'primary' : undefined}
                  onClick={() => {
                    next(puzzle && !solved ? settle(0) : saved)
                  }}
                  disabled={!puzzle}
                >
                  {solved ? 'Next puzzle' : 'Skip'}
                </button>
              </div>
            </div>
            <div className="editor">
              <p>
                Your puzzle rating: <b className="stat">{saved.rating}</b>
                {gain !== null && ` (${gain >= 0 ? '+' : ''}${gain})`}
              </p>
              <p>
                Solved clean: {saved.solved} · streak: {saved.streak}
              </p>
              {puzzle && solved && (
                <p>
                  Puzzle rating {puzzle.rating}
                  {themes.length > 0 && ` · ${themes.map(themeName).join(', ')}`}
                </p>
              )}
              {msg && <p className="notice">{msg}</p>}
            </div>
          </div>
        </div>
      </aside>
    </div>
  )
}
