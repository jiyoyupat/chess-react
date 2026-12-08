import { useEffect, useRef, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { Icon } from './icons'
import { Board } from './Board'
import { TRAPS } from './traps'
import { useMoveSound } from './hooks'
import { buildSquareStyles, capturedPieces, dedupeArrows, type Arrow, type Color } from './helpers'

type Mode = 'spring' | 'dodge'
type Outcome = 'dodged' | 'fell' | null
type Stats = Record<string, { spring: number; dodge: number }>

const plain = (san: string) => san.replace(/[+#]/g, '')

function loadStats(): Stats {
  try {
    return JSON.parse(localStorage.getItem('trapStats') ?? '{}') ?? {}
  } catch {
    return {}
  }
}

export default function Traps({ active }: { active: boolean }) {
  const gameRef = useRef(new Chess())
  const [fen, setFen] = useState(gameRef.current.fen())
  const [trapId, setTrapId] = useState(() => {
    const saved = localStorage.getItem('trapId')
    return TRAPS.some((t) => t.id === saved) ? saved! : TRAPS[0].id
  })
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem('trapMode') === 'dodge' ? 'dodge' : 'spring'))
  const [k, setK] = useState(0) // index of the next move of the line
  const [outcome, setOutcome] = useState<Outcome>(null)
  const [hint, setHint] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [stats, setStats] = useState<Stats>(loadStats)

  const game = gameRef.current
  const trap = TRAPS.find((t) => t.id === trapId) ?? TRAPS[0]
  const player: Color = mode === 'spring' ? trap.side : trap.side === 'w' ? 'b' : 'w'
  const ended = outcome === 'dodged' || k >= trap.line.length
  const turnColor: Color = k % 2 === 0 ? 'w' : 'b' // who plays line[k]
  const myTurn = !ended && outcome === null && turnColor === player
  const autoTurn = !ended && (outcome === 'fell' || turnColor !== player)

  useMoveSound(game, fen, player)

  function start(id: string, m: Mode) {
    localStorage.setItem('trapId', id)
    localStorage.setItem('trapMode', m)
    gameRef.current = new Chess()
    setTrapId(id)
    setMode(m)
    setK(0)
    setOutcome(null)
    setHint(false)
    setMsg(null)
    setSelected(null)
    setFen(gameRef.current.fen())
  }

  // Everything that is not your move (the victim in "spring", the trapper in "dodge", or the rest after a fall) plays itself.
  useEffect(() => {
    if (!autoTurn) return
    const timer = setTimeout(() => {
      gameRef.current.move(trap.line[k])
      setFen(gameRef.current.fen())
      setK(k + 1)
    }, k === 0 ? 400 : 700)
    return () => clearTimeout(timer)
  }, [autoTurn, k, trap, fen])

  function bump(kind: Mode) {
    setStats((s) => {
      const cur = s[trap.id] ?? { spring: 0, dodge: 0 }
      const next = { ...s, [trap.id]: { ...cur, [kind]: cur[kind] + 1 } }
      localStorage.setItem('trapStats', JSON.stringify(next))
      return next
    })
  }

  function tryMove(from: string, to: string): boolean {
    if (!myTurn) return false
    let san: string
    try {
      san = game.move({ from, to }).san
    } catch {
      return false
    }
    const p = plain(san)
    setSelected(null)
    if (mode === 'dodge' && k === trap.bait) {
      if (p === plain(trap.line[k])) {
        setOutcome('fell')
        setMsg(null)
      } else if (trap.safe.some((s) => plain(s) === p)) {
        setOutcome('dodged')
        setMsg(null)
        bump('dodge')
      } else {
        game.undo()
        setMsg('That does not dodge it. What is the opponent threatening?')
        return false
      }
    } else if (p !== plain(trap.line[k])) {
      game.undo()
      setMsg(mode === 'spring' ? 'Not the trap line. Hint shows the move.' : 'That is not the move from this line. Hint shows it.')
      return false
    } else {
      setMsg(null)
      if (mode === 'spring' && k + 1 >= trap.line.length) bump('spring')
    }
    setHint(false)
    setFen(game.fen())
    setK(k + 1)
    return true
  }

  function onSquareClick({ square }: { square: string }) {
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
    try {
      const m = new Chess(fen).move(mode === 'dodge' && k === trap.bait ? trap.safe[0] : trap.line[k])
      arrows.push({ startSquare: m.from, endSquare: m.to, color: 'rgba(59, 130, 246, 0.85)' })
    } catch {
      // not playable: no arrow
    }
  }
  const squareStyles = buildSquareStyles({
    game,
    selected,
    last: history.at(-1),
    tintFor: null,
    hintThreats: [],
  })
  const { mine, theirs, lead } = capturedPieces(history, player)

  const status = outcome === 'dodged'
    ? 'Dodged it!'
    : outcome === 'fell'
      ? ended
        ? 'You fell for it.'
        : 'Uh-oh...'
      : ended
        ? 'Trap sprung!'
        : myTurn
          ? `Your move (${player === 'w' ? 'White' : 'Black'}).`
          : 'Opponent is moving...'

  const nextTrap = TRAPS[(TRAPS.findIndex((t) => t.id === trap.id) + 1) % TRAPS.length]

  return (
    <div className="boardrow">
      <Board
        id="traps-board"
        animate={active}
        position={fen}
        flipped={player === 'b'}
        player={player}
        mine={mine}
        theirs={theirs}
        lead={lead}
        current={undefined}
        hideEval
        badge={null}
        promo={null}
        onPromote={() => {}}
        onCancelPromo={() => {}}
        squareStyles={squareStyles}
        arrows={dedupeArrows(arrows)}
        allowDragging={myTurn}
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
                  onClick={() => setHint(!hint)}
                  disabled={!myTurn}
                  title="Hint: show the move"
                  aria-label="Hint"
                  aria-pressed={hint && myTurn}
                >
                  <Icon name="hint" />
                </button>
                <button onClick={() => start(trap.id, mode)}>Restart</button>
                {ended && (
                  <button className="primary" onClick={() => start(nextTrap.id, mode)}>
                    Next trap
                  </button>
                )}
              </div>
            </div>
            <div className="editor">
              <div className="controls">
                <button onClick={() => start(trap.id, 'spring')} aria-pressed={mode === 'spring'}>
                  Spring the trap
                </button>
                <button onClick={() => start(trap.id, 'dodge')} aria-pressed={mode === 'dodge'}>
                  Dodge the trap
                </button>
              </div>
              <p>
                {mode === 'spring'
                  ? 'Play the trapper: make the moves that set it up and punish the mistake.'
                  : 'Play the victim: follow the line, then find the move that avoids the trap.'}
              </p>
              {msg && <p className="notice">{msg}</p>}
              {ended && (
                <p className="feedback">
                  <b>{trap.name}.</b> {trap.idea}
                </p>
              )}
            </div>
          </div>
          <div className="movesbox">
            <ul className="traplist">
              {TRAPS.map((t) => {
                const s = stats[t.id]
                return (
                  <li key={t.id}>
                    <button onClick={() => start(t.id, mode)} aria-pressed={t.id === trap.id}>
                      {t.name}
                    </button>
                    <small>
                      {t.side === 'w' ? 'White' : 'Black'} · sprung {s?.spring ?? 0} · dodged {s?.dodge ?? 0}
                    </small>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      </aside>
    </div>
  )
}
