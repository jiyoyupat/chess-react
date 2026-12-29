import type { Chess, Move, Square } from 'chess.js'
import { findThreats, type Analysis, type MoveReview, type Rating, type Threat } from './analysis'
import type { CSSProperties } from 'react'

export type Color = 'w' | 'b'
export type PromotionPiece = 'q' | 'r' | 'b' | 'n'

export const PROMOTIONS: { piece: PromotionPiece; label: string; white: string; black: string }[] = [
  { piece: 'q', label: 'Queen', white: '♕', black: '♛' },
  { piece: 'r', label: 'Rook', white: '♖', black: '♜' },
  { piece: 'b', label: 'Bishop', white: '♗', black: '♝' },
  { piece: 'n', label: 'Knight', white: '♘', black: '♞' },
]

export const ENGINE_URL = `${import.meta.env.BASE_URL}stockfish/stockfish-19-lite-single.js`
export const ANALYSIS_MS = 400

export const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 }
export const GLYPH: Record<Color, Record<string, string>> = {
  w: { p: '♙', n: '♘', b: '♗', r: '♖', q: '♕' },
  b: { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛' },
}

export function averageAccuracy(reviews: (MoveReview | null)[], history: Move[], color: Color): string {
  const list = reviews.filter((r, i): r is MoveReview => r !== null && history[i]?.color === color)
  if (list.length === 0) return '-'
  return `${Math.round(list.reduce((s, r) => s + r.accuracy, 0) / list.length)}%`
}

/**
 * Rough Elo estimate from the average centipawn loss (ACPL) of one side's moves:
 * Elo ~ 3100 * e^(-0.01 * ACPL). Needs a few analysed moves; very approximate.
 */
export function estimateElo(evals: Record<string, Analysis>, history: Move[], color: Color): string {
  const sign = color === 'w' ? 1 : -1
  const losses: number[] = []
  for (const m of history) {
    if (m.color !== color) continue
    const before = evals[m.before]
    const after = evals[m.after]
    if (!before || !after) continue
    // Cap each move so a single mate-score swing doesn't dominate the average.
    losses.push(Math.min(500, Math.max(0, sign * (before.cp - after.cp))))
  }
  if (losses.length < 6) return '-'
  const acpl = losses.reduce((s, l) => s + l, 0) / losses.length
  const elo = Math.min(3200, Math.max(400, 3100 * Math.exp(-0.01 * acpl)))
  return `~${Math.round(elo / 50) * 50}`
}

/** Rough Elo for a Stockfish Skill Level (0 -> ~1350, 20 -> ~3200), rounded to 50. */
export function approxElo(level: number): number {
  return Math.round((1350 + (level * (3190 - 1350)) / 20) / 50) * 50
}

/** Random pause (0.8-1.8s) before the bot plays, so its moves don't appear instantly. */
export function botDelay(): number {
  return 800 + Math.random() * 1000
}

export const RATING_ORDER: Rating[] = [
  'brilliant',
  'great',
  'excellent',
  'good',
  'miss',
  'inaccuracy',
  'mistake',
  'blunder',
]
export const RATING_COUNT_ORDER: Rating[] = [
  'brilliant',
  'great',
  'book',
  'excellent',
  'good',
  'miss',
  'inaccuracy',
  'mistake',
  'blunder',
]
export const RATING_COLOR: Record<Rating, string> = {
  book: '#a88865',
  brilliant: '#3b82f6',
  great: '#3b82f6',
  excellent: '#22b8cf',
  good: '#9aa5b1',
  miss: '#d9a81c',
  inaccuracy: '#f5c518',
  mistake: '#ff8c1a',
  blunder: '#ff3b3b',
}

export type MoveOption = { uci: string; san: string; review: MoveReview; eval: Analysis }
export type Arrow = { startSquare: string; endSquare: string; color: string }

/** Pieces each side has captured, cheapest first, plus the material balance for `player`. */
export function capturedPieces(history: Move[], player: Color) {
  const by = (color: Color) =>
    history
      .filter((m) => m.color === color && m.captured)
      .map((m) => m.captured as string)
      .sort((a, b) => PIECE_VALUE[a] - PIECE_VALUE[b])
  const mine = by(player)
  const theirs = by(player === 'w' ? 'b' : 'w')
  const sum = (ps: string[]) => ps.reduce((n, p) => n + PIECE_VALUE[p], 0)
  return { mine, theirs, lead: sum(mine) - sum(theirs) } // lead > 0: `player` is ahead in material
}

/** Board highlights: last move, red tint on hanging pieces, hint threats, selected piece and its moves. */
export function buildSquareStyles(o: {
  game: Chess
  selected: string | null
  last: Move | undefined
  tintFor: Color | null // tint this side's hanging pieces red (null: no tint)
  hintThreats: Threat[]
}): Record<string, CSSProperties> {
  const styles: Record<string, CSSProperties> = {}
  if (o.last) {
    for (const sq of [o.last.from, o.last.to]) styles[sq] = { backgroundColor: 'rgba(255, 255, 51, 0.5)' }
  }
  if (o.tintFor) {
    for (const t of findThreats(o.game, o.tintFor)) {
      styles[t.square] = { ...styles[t.square], backgroundColor: 'rgba(255, 40, 40, 0.55)' }
    }
  }
  for (const t of o.hintThreats) {
    styles[t.square] = { ...styles[t.square], boxShadow: 'inset 0 0 0 4px rgba(255, 60, 60, 0.9)' }
  }
  if (o.selected) {
    styles[o.selected] = { ...styles[o.selected], backgroundColor: 'rgba(255, 255, 51, 0.5)' } // same tint as the last move
    for (const m of o.game.moves({ square: o.selected as Square, verbose: true })) {
      styles[m.to] = {
        ...styles[m.to],
        backgroundImage: m.captured
          ? 'radial-gradient(circle, transparent 58%, rgba(0, 0, 0, 0.3) 60%)'
          : 'radial-gradient(circle, rgba(0, 0, 0, 0.3) 17%, transparent 19%)',
      }
    }
  }
  return styles
}

/**
 * The board keys arrows by their squares, so two arrows with the same squares (hint + best move,
 * promotion variants) leave a stale arrow behind. Keep only the last (topmost) one per square pair.
 */
export function dedupeArrows(arrows: Arrow[]): Arrow[] {
  return arrows.filter(
    (a, i) => !arrows.some((b, j) => j > i && b.startSquare === a.startSquare && b.endSquare === a.endSquare),
  )
}

/**
 * Scroll the nearest scrollable ancestor just enough to show `el`. Unlike `scrollIntoView` it never
 * scrolls the page itself, which on small screens (list below the board) made the page jump down.
 */
export function keepInView(el: Element | null | undefined) {
  if (!el) return
  let box = el.parentElement
  while (box && !(box.scrollHeight > box.clientHeight && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) {
    box = box.parentElement
  }
  if (!box) return
  const e = el.getBoundingClientRect()
  const b = box.getBoundingClientRect()
  if (e.top < b.top) box.scrollTop += e.top - b.top
  else if (e.bottom > b.bottom) box.scrollTop += e.bottom - b.bottom
}
