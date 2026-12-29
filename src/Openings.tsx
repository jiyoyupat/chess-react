import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { Board } from './Board'
import { useMoveSound, type EvalStore } from './hooks'
import { REPERTOIRES, noteFor, type Tone } from './repertoire'
import { buildSquareStyles, capturedPieces, dedupeArrows, keepInView, type Arrow, type Color } from './helpers'
import { LinePicker } from './LinePicker'
import { Icon } from './icons'
import { NoteText } from './NoteText'

type Mode = 'study' | 'practice'

/** Colours of the arrows and square highlights a note can draw. */
const ARROW_COLOR: Record<Tone, string> = {
  green: 'rgba(129, 182, 76, 0.9)',
  red: 'rgba(235, 97, 80, 0.9)',
  blue: 'rgba(59, 130, 246, 0.85)',
  yellow: 'rgba(255, 200, 0, 0.9)',
}
const SQUARE_TINT: Record<Tone, string> = {
  green: 'rgba(129, 182, 76, 0.45)',
  red: 'rgba(235, 97, 80, 0.45)',
  blue: 'rgba(59, 130, 246, 0.4)',
  yellow: 'rgba(255, 200, 0, 0.4)',
}

/** "6.Nf3 Nc6 7.d4": `count` plies of `moves` starting at ply index `from`. */
function format(moves: string[], from: number, count: number): string {
  return moves
    .slice(from, from + count)
    .map((san, k) => {
      const i = from + k
      if (i % 2 === 0) return `${i / 2 + 1}.${san}`
      return k === 0 ? `${(i + 1) / 2}...${san}` : san
    })
    .join(' ')
}

export default function Openings({
  store,
  active,
  onPlay,
}: {
  store: EvalStore
  active: boolean
  onPlay: (moves: string[], player: Color) => void
}) {
  const { evals, analyze } = store
  const [id, setId] = useState(() => {
    const saved = localStorage.getItem('openingId')
    return REPERTOIRES.some((r) => r.id === saved) ? saved! : REPERTOIRES[0].id
  })
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem('openingMode') === 'practice' ? 'practice' : 'study'))
  // Study: Next / Previous variation start at the move where the line leaves its neighbour instead of at move 1.
  const [skipShared, setSkipShared] = useState(() => localStorage.getItem('openingSkipShared') === '1')
  // Study: the line being browsed and how many of its moves are shown.
  const [lineIdx, setLineIdx] = useState(0)
  const [ply, setPly] = useState(0)
  // Practice: the moves played so far, and the one line to drill (null: any line, chosen by the opponent).
  const [path, setPath] = useState<string[]>([])
  const [target, setTarget] = useState<number | null>(null)
  const [hint, setHint] = useState(false)
  // Mark on the square of the last move tried: a green check when it is in the repertoire, a red cross when it is
  // not (that move then stays on the board until "Try again").
  const [mark, setMark] = useState<{ square: string; san: string; ok: boolean } | null>(null)
  // Study: the opponent's reply to a move played on the board is on its way.
  const [reply, setReply] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  // Square named in the note under the mouse, for the position it was hovered in.
  const [hover, setHover] = useState<{ square: string; key: string } | null>(null)
  // Bumped on every jump (new line, restart, ...) so the board is rebuilt instead of animating a big change.
  const [boardKey, setBoardKey] = useState(0)
  const boxRef = useRef<HTMLDivElement>(null)

  const rep = REPERTOIRES.find((r) => r.id === id) ?? REPERTOIRES[0]
  const line = rep.lines[lineIdx]
  const player = rep.color
  const practice = mode === 'practice'
  const sameSide = REPERTOIRES.filter((r) => r.color === player)

  // Where each line leaves the previous one: the variation list only shows the moves from there.
  const divergence = useMemo(
    () =>
      rep.lines.map((l, i) => {
        if (i === 0) return 0
        const prev = rep.lines[i - 1]
        let d = 0
        while (d < l.length && d < prev.length && l[d] === prev[d]) d++
        return d
      }),
    [rep],
  )

  const bad = mark && !mark.ok ? mark.san : null
  const moves = [...(practice ? path : line.slice(0, ply)), ...(bad ? [bad] : [])]
  const movesKey = moves.join(' ')
  const { game, history } = useMemo(() => {
    const g = new Chess()
    for (const san of movesKey.split(' ').filter(Boolean)) g.move(san)
    return { game: g, history: g.history({ verbose: true }) }
  }, [movesKey])
  const fen = game.fen()

  // Practice: the lines still consistent with what has been played.
  const candidates = useMemo(
    () =>
      practice
        ? rep.lines.filter(
            (l, i) => (target === null || i === target) && l.length > path.length && path.every((s, k) => l[k] === s),
          )
        : [],
    [practice, rep, target, path],
  )
  const done = practice && path.length > 0 && candidates.length === 0
  const myTurn = practice && !done && !bad && game.turn() === player
  const botTurn = practice && !done && !bad && game.turn() !== player

  useMoveSound(game, fen, player)

  useEffect(() => {
    if (active) analyze([fen])
  }, [active, analyze, fen])

  // The opponent plays one of the remaining lines.
  useEffect(() => {
    if (!botTurn) return
    const timer = setTimeout(
      () => {
        const l = candidates[Math.floor(Math.random() * candidates.length)]
        setMark(null)
        setPath([...path, l[path.length]])
      },
      path.length === 0 ? 400 : 700,
    )
    return () => clearTimeout(timer)
  }, [botTurn, candidates, path])

  // Study: after a correct move on the board the opponent answers with the next move of the line, without any mark.
  useEffect(() => {
    if (!reply) return
    const timer = setTimeout(() => {
      setReply(false)
      setMark(null)
      setPly(ply + 1)
    }, 600)
    return () => clearTimeout(timer)
  }, [reply, ply])

  const jump = () => {
    setBoardKey((k) => k + 1)
    setSelected(null)
    setMark(null)
    setReply(false)
  }

  function goTo(n: number) {
    const next = Math.max(0, Math.min(line.length, n))
    if (Math.abs(next - ply) !== 1) jump()
    else {
      setSelected(null)
      setMark(null)
      setReply(false)
    }
    setPly(next)
  }

  function startPractice(t: number | null) {
    setTarget(t)
    setPath([])
    setHint(false)
    setMark(null)
    setSelected(null)
    jump()
  }

  function pickLine(i: number) {
    setLineIdx(i)
    setPly(0)
    jump()
  }

  // Next / previous variation: start the neighbouring line from the first move, or (with the checkbox) from where it
  // leaves the line next to it, so the new moves are one step away.
  function stepLine(delta: 1 | -1) {
    const i = lineIdx + delta
    if (i < 0 || i >= rep.lines.length) return
    if (!skipShared) return pickLine(i)
    setLineIdx(i)
    setPly(delta === 1 ? divergence[i] : divergence[lineIdx])
    jump()
  }

  function pickOpening(next: string) {
    localStorage.setItem('openingId', next)
    setId(next)
    setLineIdx(0)
    setPly(0)
    startPractice(null)
  }

  function pickSide(color: 'w' | 'b') {
    const next = REPERTOIRES.find((r) => r.color === color)
    if (next) pickOpening(next.id)
  }

  function switchMode(next: Mode) {
    localStorage.setItem('openingMode', next)
    setMode(next)
    if (next === 'practice') startPractice(null)
    else jump()
  }

  // Arrow keys step through the line while studying.
  useEffect(() => {
    if (!active || practice) return
    const onKey = (e: KeyboardEvent) => {
      const tag = e.target instanceof HTMLElement ? e.target.tagName : ''
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.key === 'ArrowLeft') goTo(ply - 1)
      else if (e.key === 'ArrowRight') goTo(ply + 1)
      else if (e.key === 'Home') goTo(0)
      else if (e.key === 'End') goTo(line.length)
      else if (e.key === 'ArrowDown') stepLine(1)
      else if (e.key === 'ArrowUp') stepLine(-1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Keep the current move visible in the scrolling list.
  useEffect(() => {
    keepInView(boxRef.current?.querySelector('.cur'))
  }, [ply, lineIdx])

  function tryMove(from: string, to: string): boolean {
    if (!practice) return tryStudyMove(from, to)
    if (!myTurn) return false
    let san: string
    try {
      san = new Chess(fen).move({ from, to }).san
    } catch {
      return false
    }
    setSelected(null)
    if (!candidates.some((l) => l[path.length] === san)) {
      setMark({ square: to, san, ok: false })
      return true
    }
    setMark({ square: to, san, ok: true })
    setHint(false)
    setPath([...path, san])
    return true
  }

  // Study: play a move on the board. A move of the line (or of another line sharing these moves) is followed.
  function tryStudyMove(from: string, to: string): boolean {
    let san: string
    try {
      san = new Chess(fen).move({ from, to }).san
    } catch {
      return false
    }
    setSelected(null)
    const played = line.slice(0, ply)
    const fits = (l: string[]) => l.length > ply && l[ply] === san && played.every((s, k) => l[k] === s)
    const i = fits(line) ? lineIdx : rep.lines.findIndex(fits)
    if (i < 0) {
      setMark({ square: to, san, ok: false })
      return true
    }
    setMark({ square: to, san, ok: true })
    if (i !== lineIdx) setLineIdx(i)
    setPly(ply + 1)
    setReply(rep.lines[i].length > ply + 1)
    return true
  }

  const canMove = (practice ? myTurn : game.turn() === player) && !bad
  const movingColor = player

  function tryAgain() {
    setMark(null)
    setSelected(null)
  }

  function onSquareClick({ square }: { square: string }) {
    if (!canMove) return
    setMark(null)
    if (selected && tryMove(selected, square)) return
    setSelected(game.get(square as Square)?.color === movingColor ? square : null)
  }

  function onPieceDrag({ square }: { square: string | null }) {
    if (!square || !canMove) return
    setMark(null)
    setSelected(game.get(square as Square)?.color === movingColor ? square : null)
  }

  const arrows: Arrow[] = []
  if (hint && myTurn) {
    for (const san of new Set(candidates.map((l) => l[path.length]))) {
      try {
        const m = new Chess(fen).move(san)
        arrows.push({ startSquare: m.from, endSquare: m.to, color: 'rgba(59, 130, 246, 0.85)' })
      } catch {
        // not playable: no arrow
      }
    }
  }

  const note = moves.length > 0 && !bad ? noteFor(rep, moves, moves.length) : undefined
  for (const a of note?.arrows ?? []) arrows.push({ startSquare: a.from, endSquare: a.to, color: ARROW_COLOR[a.tone] })
  const { mine, theirs, lead } = capturedPieces(history, player)
  const squareStyles = buildSquareStyles({
    game,
    selected,
    last: history.at(-1),
    tintFor: null,
    hintThreats: [],
  })
  for (const s of note?.squares ?? []) {
    squareStyles[s.square] = {
      ...squareStyles[s.square],
      backgroundColor: SQUARE_TINT[s.tone],
      boxShadow: `inset 0 0 0 3px ${ARROW_COLOR[s.tone]}`,
    }
  }
  if (hover && hover.key === movesKey) {
    squareStyles[hover.square] = {
      ...squareStyles[hover.square],
      backgroundColor: 'rgba(59, 130, 246, 0.45)',
    }
  }

  const tableMoves = practice ? path : line
  const cell = (i: number) =>
    i < tableMoves.length ? (
      <td>
        <span
          className={`mv${practice ? '' : ' pick'}${!practice && i === ply - 1 ? ' cur' : ''}${noteFor(rep, tableMoves, i + 1) ? ' noted' : ''}`}
          onClick={practice ? undefined : () => goTo(i + 1)}
        >
          {tableMoves[i]}
        </span>
      </td>
    ) : (
      <td />
    )
  const rows = Array.from({ length: Math.ceil(tableMoves.length / 2) }, (_, r) => r * 2)

  const side = player === 'w' ? 'White' : 'Black'
  const picker = (
    <LinePicker
      items={rep.lines.map((l, i) => ({
        title: `${format(l, divergence[i], 6)}${l.length > divergence[i] + 6 ? ' …' : ''}`,
        pgn: format(l, 0, l.length),
      }))}
      current={practice ? target : lineIdx}
      anyLabel={practice ? 'Any variation' : undefined}
      onPick={(i) => (practice ? startPractice(i) : i !== null && pickLine(i))}
    />
  )
  const status = !practice
    ? `${rep.name} (${side}) · move ${ply} of ${line.length}`
    : done
      ? 'Line complete!'
      : myTurn
        ? `Your move (${side}).`
        : 'Opponent is moving...'

  return (
    <div className="boardrow">
      <Board
        key={boardKey}
        id="openings-board"
        animate={active}
        position={fen}
        flipped={player === 'b'}
        player={player}
        mine={mine}
        theirs={theirs}
        lead={lead}
        current={evals[fen]}
        hideEval={myTurn} // while you are choosing a move the evaluation would give the answer away
        badge={mark ? { square: mark.square, rating: mark.ok ? 'right' : 'wrong' } : null}
        onBadgeClick={tryAgain}
        promo={null}
        onPromote={() => {}}
        onCancelPromo={() => {}}
        squareStyles={squareStyles}
        arrows={dedupeArrows(arrows)}
        allowDragging={canMove}
        onPieceDrop={({ sourceSquare, targetSquare }) => (targetSquare ? tryMove(sourceSquare, targetSquare) : false)}
        onPieceDrag={onPieceDrag}
        onSquareClick={onSquareClick}
      />
      <aside className="side">
        <div className="sidebox">
          <div className="info">
            <div className="pinned">
              <p className="status">{status}</p>
              <div className="controls">
                <button onClick={() => switchMode('study')} aria-pressed={!practice}>
                  Study
                </button>
                <button onClick={() => switchMode('practice')} aria-pressed={practice}>
                  Practice
                </button>
                {(['w', 'b'] as const).map((c) => (
                  <button
                    key={c}
                    onClick={() => pickSide(c)}
                    aria-pressed={player === c}
                    disabled={player === c || !REPERTOIRES.some((r) => r.color === c)}
                    title={`Play ${c === 'w' ? 'White' : 'Black'}`}
                    aria-label={c === 'w' ? 'White' : 'Black'}
                    className="sidebtn"
                  >
                    <Icon name={c === 'w' ? 'white' : 'black'} />
                  </button>
                ))}
                {sameSide.length > 1 && (
                  <select value={rep.id} onChange={(e) => pickOpening(e.target.value)} aria-label="Opening">
                    {sameSide.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                )}
                {picker}
              </div>
              <div className="controls" style={{ marginTop: 6 }}>
                {bad && (
                  <button className="primary" onClick={tryAgain}>
                    Try again
                  </button>
                )}
                {practice ? (
                  <>
                    <button onClick={() => setHint(!hint)} disabled={!myTurn} aria-pressed={hint && myTurn}>
                      Hint
                    </button>
                    <button className={done ? 'primary' : undefined} onClick={() => startPractice(target)}>
                      {done ? 'Next' : 'Restart'}
                    </button>
                  </>
                ) : (
                  <>
                    <button onClick={() => goTo(0)} disabled={ply === 0} title="Start (Home)" aria-label="Start" className="stepbtn">
                      «
                    </button>
                    <button onClick={() => goTo(ply - 1)} disabled={ply === 0} title="Back (left arrow)" aria-label="Back" className="stepbtn">
                      ‹
                    </button>
                    <button
                      className="primary stepbtn"
                      onClick={() => goTo(ply + 1)}
                      disabled={ply === line.length}
                      title="Next move (right arrow)"
                      aria-label="Next move"
                    >
                      ›
                    </button>
                    <button
                      onClick={() => goTo(line.length)}
                      disabled={ply === line.length}
                      title="End (End)"
                      aria-label="End" className="stepbtn"
                    >
                      »
                    </button>
                    <button
                      onClick={() => stepLine(-1)}
                      disabled={lineIdx <= 0}
                      title="Previous variation (up arrow)"
                      aria-label="Previous variation" className="stepbtn"
                    >
                      ↑
                    </button>
                    <button
                      onClick={() => stepLine(1)}
                      disabled={lineIdx >= rep.lines.length - 1}
                      title="Next variation (down arrow)"
                      aria-label="Next variation" className="stepbtn"
                    >
                      ↓
                    </button>
                    <label className="inlinecheck" title="Next / Previous variation start where the line leaves its neighbour">
                      <input
                        type="checkbox"
                        checked={skipShared}
                        onChange={(e) => {
                          setSkipShared(e.target.checked)
                          localStorage.setItem('openingSkipShared', e.target.checked ? '1' : '0')
                        }}
                      />
                      Skip shared moves
                    </label>
                  </>
                )}
                <button
                  onClick={() => onPlay(practice ? path : line.slice(0, ply), player)}
                  title="Continue this position as a game against Stockfish"
                >
                  Play from here
                </button>
              </div>
            </div>
            <div className="editor">
              {moves.length === 0 ? (
                <p>
                  {practice
                    ? `${rep.name}. You play ${side}: answer with the repertoire moves and the opponent replies with a random line. Pick a variation to drill just that one.`
                    : `${rep.name}. Step through the line with the arrow keys or the buttons, or play your own moves on the board (the opponent answers by itself). Moves marked with a dot have an explanation.`}
                </p>
              ) : (
                <p className="opennote">
                  {bad ? (
                    <span className="muted">This is not a move of this repertoire.</span>
                  ) : note ? (
                    <NoteText text={note.text} onHover={(square) => setHover(square ? { square, key: movesKey } : null)} />
                  ) : (
                    <span className="muted">No comment on this move.</span>
                  )}
                </p>
              )}
            </div>
          </div>
          <div className="movesbox" ref={boxRef}>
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
          </div>
        </div>
      </aside>
    </div>
  )
}
