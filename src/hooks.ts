import { useCallback, useEffect, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { Engine } from './engine'
import {
  moveLoss,
  rateMove,
  terminalAnalysis,
  toAnalysis,
  uciToSan,
  type Analysis,
  type Rating,
} from './analysis'
import { loadOpenings, type OpeningDb } from './openings'
import { playGameEnd, playMove, type MoveSound } from './sound'
import { ENGINE_URL, RATING_COLOR, RATING_ORDER, type Arrow, type Color, type MoveOption } from './helpers'

/** Analysis time per position: more time means a deeper, more reliable evaluation. */
export const ANALYSIS_LEVELS = [
  { ms: 400, label: 'Fast' },
  { ms: 1000, label: 'Normal' },
  { ms: 2500, label: 'Deep' },
]

/** One shared analyzer (MultiPV 2, level 20) plus a per-FEN cache of its results. */
export function useEvals() {
  const [analyzer, setAnalyzer] = useState<{ engine: Engine; ms: number } | null>(null)
  const [evals, setEvals] = useState<Record<string, Analysis>>({})
  const [ms, setMsState] = useState(() => {
    const saved = Number(localStorage.getItem('analysisMs'))
    return ANALYSIS_LEVELS.some((l) => l.ms === saved) ? saved : ANALYSIS_LEVELS[0].ms
  })
  const evalsRef = useRef(evals) // latest evaluations, for async callbacks
  evalsRef.current = evals
  const requested = useRef(new Set<string>())

  // A new analysis time restarts the engine (dropping queued searches) and re-analyzes from scratch.
  useEffect(() => {
    const b = new Engine(ENGINE_URL)
    b.setMultiPv(2) // the second line shows whether the best move was the only good one
    setAnalyzer({ engine: b, ms })
    return () => {
      b.terminate()
      requested.current.clear()
    }
  }, [ms])

  function setMs(value: number) {
    localStorage.setItem('analysisMs', String(value))
    setEvals({})
    setMsState(value)
  }

  // Analyze every position not yet evaluated (results are cached per FEN).
  const analyze = useCallback(
    (fens: string[]) => {
      if (!analyzer) return
      for (const f of fens) {
        if (requested.current.has(f)) continue
        requested.current.add(f)
        const t = terminalAnalysis(f)
        if (t) {
          setEvals((p) => ({ ...p, [f]: t }))
          continue
        }
        analyzer.engine.search(f, analyzer.ms).then((r) => setEvals((p) => ({ ...p, [f]: toAnalysis(f, r) })))
      }
    },
    [analyzer],
  )

  return { evals, evalsRef, analyze, ms, setMs }
}
export type EvalStore = ReturnType<typeof useEvals>

export function useOpenings(): OpeningDb | null {
  const [book, setBook] = useState<OpeningDb | null>(null)
  useEffect(() => {
    loadOpenings().then(setBook)
  }, [])
  return book
}

/** Play a sound only when a move was added (not on undo, new game or navigation backwards). */
export function useMoveSound(game: Chess, fen: string, player: Color) {
  const plies = useRef(0) // number of moves already played, to detect new moves
  useEffect(() => {
    const h = game.history({ verbose: true })
    const added = h.length > plies.current
    plies.current = h.length
    if (!added) return
    const last = h[h.length - 1]
    if (game.isCheckmate()) {
      playGameEnd(last.color === player ? 'win' : 'loss')
    } else if (game.isDraw()) {
      playGameEnd('draw')
    } else {
      let kind: MoveSound = 'move'
      if (game.inCheck()) kind = 'check'
      else if (last.captured) kind = 'capture'
      else if (last.isKingsideCastle() || last.isQueensideCastle()) kind = 'castle'
      playMove(kind)
    }
  }, [fen, game, player])
}

/**
 * Move options: rate every legal move with one MultiPV search, then pick one move per rating
 * (or show all of them when `always` is on). `allowed` says whether it is your move to make.
 */
export function useMoveOptions(fen: string, game: Chess, evalsRef: { current: Record<string, Analysis> }, allowed: boolean) {
  const [optionsFen, setOptionsFen] = useState<string | null>(null) // position the options were requested for
  const [data, setData] = useState<{ fen: string; items: MoveOption[]; all: MoveOption[] } | null>(null)
  const [always, setAlways] = useState(() => localStorage.getItem('alwaysOptions') === '1') // all legal moves shown permanently
  const [pick, setPick] = useState<{ fen: string; uci: string } | null>(null)
  const scoutRef = useRef<Engine | null>(null) // MultiPV engine, created on first use

  const show = allowed && (always || (optionsFen !== null && optionsFen === fen))

  useEffect(() => {
    if (!show || data?.fen === fen) return
    const g = new Chess(fen)
    const n = g.moves().length
    if (n === 0) return
    let cancelled = false
    scoutRef.current ??= new Engine(ENGINE_URL)
    const scout = scoutRef.current
    scout.setMultiPv(n)
    scout.search(fen, 1500).then((r) => {
      if (cancelled || !r.lines || r.lines.length === 0) return
      const best = toAnalysis(fen, { move: r.lines[0].move, score: r.lines[0].score, lines: r.lines })
      best.best = r.lines[0].move
      // How much the opponent's previous move cost them (needed to tell a Miss from an Inaccuracy).
      const prev = game.history({ verbose: true }).at(-1)
      const prevBefore = prev ? evalsRef.current[prev.before] : undefined
      const prevLoss = prev && prevBefore ? moveLoss(prev.color, prevBefore, best) : 0
      const groups = new Map<Rating, MoveOption[]>()
      const all: MoveOption[] = []
      const seen = new Set<string>() // a search cut off mid-iteration can list the same move on two lines
      for (const l of r.lines) {
        if (seen.has(l.move)) continue
        seen.add(l.move)
        const ev = toAnalysis(fen, { move: l.move, score: l.score })
        const review = rateMove(g.turn(), l.move, best, ev, { fen, prevLoss })
        const san = uciToSan(fen, l.move)
        if (!san) continue
        const option = { uci: l.move, san, review, eval: ev }
        all.push(option)
        groups.set(review.rating, [...(groups.get(review.rating) ?? []), option])
      }
      const items: MoveOption[] = []
      for (const rating of RATING_ORDER) {
        const list = groups.get(rating)
        if (list) items.push(rating === 'blunder' ? list[list.length - 1] : list[0])
      }
      setData({ fen, items, all })
    })
    return () => {
      cancelled = true
    }
  }, [show, fen])

  useEffect(
    () => () => {
      scoutRef.current?.terminate()
      scoutRef.current = null
    },
    [],
  )

  const items = data?.fen === fen ? (always ? data.all : data.items) : null
  const picked = show && pick?.fen === fen ? items?.find((o) => o.uci === pick.uci) : undefined
  const arrows: Arrow[] = []
  if (show && always && items) {
    // Worst moves first so the best moves are drawn on top.
    for (const o of [...items].reverse()) {
      if (o === picked) continue
      arrows.push({ startSquare: o.uci.slice(0, 2), endSquare: o.uci.slice(2, 4), color: RATING_COLOR[o.review.rating] + 'b3' })
    }
  }
  if (picked) {
    arrows.push({ startSquare: picked.uci.slice(0, 2), endSquare: picked.uci.slice(2, 4), color: RATING_COLOR[picked.review.rating] })
  }

  return {
    show,
    always,
    items,
    pick,
    arrows,
    togglePick: (uci: string) => setPick(pick?.uci === uci ? null : { fen, uci }),
    toggleOnce: () => setOptionsFen(show ? null : fen),
    toggleAlways: () => {
      localStorage.setItem('alwaysOptions', always ? '0' : '1')
      setAlways(!always)
    },
    reset: () => {
      setOptionsFen(null)
      setPick(null)
    },
  }
}
export type MoveOptions = ReturnType<typeof useMoveOptions>
