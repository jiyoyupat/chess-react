import { Chess, type Move } from 'chess.js'
import type { Color } from './helpers'

/** One step of a setup: a piece of a given type standing on one of the squares (or castling). */
export type SetupItem = { label: string; piece: string; to: string[]; castle?: boolean }

/** An opening system: a target structure to build whatever the opponent plays, not a memorised line. */
export type System = {
  id: string
  name: string
  color: Color
  tip: string
  items: SetupItem[] // in the order they are usually played
}

export const SYSTEMS: System[] = [
  {
    id: 'kia-white',
    name: 'White: Fianchetto',
    color: 'w',
    tip: 'e4 and Nf3, g3 and Bg2, castle, then d3. Grab free material first.',
    items: [
      { label: 'e4', piece: 'p', to: ['e4'] },
      { label: 'Nf3', piece: 'n', to: ['f3'] },
      { label: 'g3', piece: 'p', to: ['g3'] },
      { label: 'Bg2', piece: 'b', to: ['g2'] },
      { label: 'O-O', piece: 'k', to: [], castle: true },
      { label: 'd3', piece: 'p', to: ['d3'] },
      { label: 'Nbd2', piece: 'n', to: ['d2'] },
      { label: 'Re1', piece: 'r', to: ['e1'] },
    ],
  },
  {
    id: 'modern-black',
    name: 'Black: Modern Defense',
    color: 'b',
    tip: 'g6, Bg7, d6, Nf6, castle, then strike with e5 or c5. Grab free material first.',
    items: [
      { label: 'g6', piece: 'p', to: ['g6'] },
      { label: 'Bg7', piece: 'b', to: ['g7'] },
      { label: 'd6', piece: 'p', to: ['d6'] },
      { label: 'Nf6', piece: 'n', to: ['f6'] },
      { label: 'O-O', piece: 'k', to: [], castle: true },
      { label: 'e5 / c5', piece: 'p', to: ['e5', 'c5'] },
      { label: 'Nc6 / Nd7', piece: 'n', to: ['c6', 'd7'] },
    ],
  },
]

/** True when the item is in place in this position. */
export function itemDone(game: Chess, color: Color, item: SetupItem): boolean {
  if (item.castle) {
    const rank = color === 'w' ? '1' : '8'
    return ['g', 'c'].some((f) => {
      const p = game.get((f + rank) as never)
      return p?.type === 'k' && p.color === color
    })
  }
  return item.to.some((sq) => {
    const p = game.get(sq as never)
    return p?.type === item.piece && p.color === color
  })
}

/** A legal move that completes the item right now, if there is one. */
export function itemMove(game: Chess, color: Color, item: SetupItem): Move | undefined {
  if (game.turn() !== color) return undefined
  return game
    .moves({ verbose: true })
    .find((m) => (item.castle ? m.isKingsideCastle() : m.piece === item.piece && item.to.includes(m.to)))
}

/** For each item, the ply (0-based index in `history`) at which it was first in place, or -1. */
export function completedAt(history: Move[], items: SetupItem[], color: Color): number[] {
  const boards = history.map((m) => new Chess(m.after))
  return items.map((it) => boards.findIndex((g, n) => history[n].color === color && itemDone(g, color, it)))
}
