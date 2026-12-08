import type { Move } from 'chess.js'
import { moveLoss, rateMove, type Analysis, type MoveReview } from './analysis'
import { lookup, type Opening, type OpeningDb } from './openings'
import type { RNode } from './pgn'

export type OpeningInfo = { opening: Opening; outOfBook: boolean; ply: number }

/** Last opening matching a position in the history (transpositions match too). */
export function findOpening(book: OpeningDb | null, history: Move[]): OpeningInfo | null {
  if (!book) return null
  for (let i = history.length - 1; i >= 0; i--) {
    const opening = lookup(book, history[i].after)
    if (opening) return { opening, outOfBook: i < history.length - 1, ply: i }
  }
  return null
}

/**
 * Book moves: the move leads to a known opening position and every earlier move was book too.
 * The database skips some positions inside a line, so a hit up to 3 plies further on also counts.
 * Returns the set of FENs (after the move) that count as book.
 */
export function bookPositions(book: OpeningDb | null, nodes: RNode[]): Set<string> {
  const out = new Set<string>()
  if (!book) return out
  const hit = (id: number, d: number): boolean =>
    lookup(book, nodes[id].move!.after) !== null || (d > 0 && nodes[id].children.some((c) => hit(c, d - 1)))
  const flags: boolean[] = []
  for (let id = 1; id < nodes.length; id++) {
    const p = nodes[id].parent
    flags[id] = (p === 0 || flags[p]) && hit(id, 3)
    if (flags[id]) out.add(nodes[id].move!.after)
  }
  return out
}

/** Rates move `m` (played after `p`) from the cached evaluations; null while still analysing. */
export function makeRater(evals: Record<string, Analysis>, book: Set<string>) {
  return (m: Move, p?: Move): MoveReview | null => {
    if (book.has(m.after)) return { rating: 'book', loss: 0, accuracy: 100, best: null }
    const before = evals[m.before]
    const after = evals[m.after]
    if (!before || !after) return null
    const pBefore = p ? evals[p.before] : undefined
    const prevLoss = p && pBefore ? moveLoss(p.color, pBefore, before) : 0
    return rateMove(m.color, m.from + m.to + (m.promotion ?? ''), before, after, { fen: m.before, prevLoss })
  }
}
