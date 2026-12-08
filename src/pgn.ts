import { Chess, type Move } from 'chess.js'

// An imported game being replayed (PGN import), stored as a move tree. Node 0 is the start position;
// children[0] is the main continuation, the other children are variations.
export type RNode = { parent: number; move: Move | null; children: number[]; pref: number } // pref: last visited child
export type Review = {
  nodes: RNode[]
  cur: number
  startFen: string
  white: string
  black: string
  result: string
}

export function replayTo(moves: Move[], n: number, startFen?: string): Chess {
  const g = new Chess(startFen ?? moves[0].before)
  for (let i = 0; i < n; i++) g.move({ from: moves[i].from, to: moves[i].to, promotion: moves[i].promotion })
  return g
}

/** A chain of nodes (no variations) for a list of moves. */
export function chainNodes(moves: Move[]): RNode[] {
  const nodes: RNode[] = [{ parent: -1, move: null, children: [], pref: -1 }]
  moves.forEach((m, i) => {
    nodes[i].children.push(i + 1)
    nodes.push({ parent: i, move: m, children: [], pref: -1 })
  })
  return nodes
}

/** Node ids from the first move down to `id` (excludes the root). */
export function pathTo(nodes: RNode[], id: number): number[] {
  const path: number[] = []
  for (let n = id; n > 0; n = nodes[n].parent) path.unshift(n)
  return path
}

/** The line being viewed: the path to the current node, continued along the last visited / main children. */
export function activeLine(r: Review): number[] {
  const path = pathTo(r.nodes, r.cur)
  let id = r.cur
  for (;;) {
    const n = r.nodes[id]
    if (n.children.length === 0) break
    id = n.children.includes(n.pref) ? n.pref : n.children[0]
    path.push(id)
  }
  return path
}

/** The PGN's own line: always the first child. */
export function mainLine(nodes: RNode[]): number[] {
  const ids: number[] = []
  for (let n = nodes[0].children[0]; n !== undefined; n = nodes[n].children[0]) ids.push(n)
  return ids
}

/** Moves the cursor to `id` and remembers the chosen branch at every ancestor. */
export function withCursor(r: Review, id: number): Review {
  const nodes = r.nodes.slice()
  for (let n = id; n > 0; n = r.nodes[n].parent) {
    const p = r.nodes[n].parent
    nodes[p] = { ...nodes[p], pref: n }
  }
  return { ...r, nodes, cur: id }
}

/** Follows the cursor into the child matching `m`, creating a variation if the move is new. */
export function playInto(r: Review, m: Move): Review {
  const same = r.nodes[r.cur].children.find((c) => {
    const x = r.nodes[c].move!
    return x.from === m.from && x.to === m.to && x.promotion === m.promotion
  })
  if (same !== undefined) return withCursor(r, same)
  const id = r.nodes.length
  const nodes = r.nodes.slice()
  nodes[r.cur] = { ...nodes[r.cur], children: [...nodes[r.cur].children, id] }
  nodes.push({ parent: r.cur, move: m, children: [], pref: -1 })
  return withCursor({ ...r, nodes }, id)
}

export const moveNo = (m: Move) => Number(m.before.split(' ')[5])

const pad = (n: number) => String(n).padStart(2, '0')
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`
}

/** PGN text of a review tree, with variations in parentheses. */
export function buildTreePgn(r: Review): string {
  const main = mainLine(r.nodes).map((id) => r.nodes[id].move!)
  const end = replayTo(main, main.length, r.startFen)
  const result = end.isCheckmate() ? (end.turn() === 'w' ? '0-1' : '1-0') : end.isDraw() ? '1/2-1/2' : r.result
  const headers: [string, string][] = [
    ['Event', 'Casual game'],
    ['Site', 'chess-react'],
    ['Date', today()],
    ['White', r.white],
    ['Black', r.black],
    ['Result', result],
  ]
  if (r.startFen !== new Chess().fen()) headers.push(['SetUp', '1'], ['FEN', r.startFen])
  const tok = (id: number, force: boolean) => {
    const m = r.nodes[id].move!
    return (m.color === 'w' ? `${moveNo(m)}. ` : force ? `${moveNo(m)}... ` : '') + m.san
  }
  const out: string[] = []
  const walk = (parent: number, force: boolean) => {
    const kids = r.nodes[parent].children
    if (kids.length === 0) return
    out.push(tok(kids[0], force))
    for (const alt of kids.slice(1)) {
      out.push('(' + tok(alt, true))
      walk(alt, false)
      out[out.length - 1] += ')'
    }
    walk(kids[0], kids.length > 1)
  }
  walk(0, true)
  const head = headers.map(([k, v]) => `[${k} "${v.replace(/["\\]/g, '')}"]`).join('\n')
  return `${head}\n\n${[...out, result].join(' ')}\n`
}

/** PGN text for a list of moves (starting position taken from the first move). */
export function buildPgn(moves: Move[], white: string, black: string, fallbackResult: string): string {
  const g = replayTo(moves, moves.length)
  const result = g.isCheckmate() ? (g.turn() === 'w' ? '0-1' : '1-0') : g.isDraw() ? '1/2-1/2' : fallbackResult
  g.setHeader('Event', 'Casual game')
  g.setHeader('Site', 'chess-react')
  g.setHeader('Date', today())
  g.setHeader('White', white)
  g.setHeader('Black', black)
  g.setHeader('Result', result)
  return g.pgn()
}

/** Starting a Review from raw PGN text. Throws when the PGN cannot be read or has no moves. */
export function parsePgn(text: string): Review {
  const g = new Chess()
  try {
    g.loadPgn(text)
  } catch {
    throw new Error('Could not read this PGN. Paste the full game text including the moves.')
  }
  const moves = g.history({ verbose: true })
  if (moves.length === 0) throw new Error('No moves found in this PGN.')
  const h = g.getHeaders()
  const name = (n: string | undefined, elo: string | undefined, fallback: string) =>
    `${n && n !== '?' ? n : fallback}${elo && elo !== '?' ? ` (${elo})` : ''}`
  return {
    nodes: chainNodes(moves),
    cur: 0,
    startFen: moves[0].before,
    white: name(h.White, h.WhiteElo, 'White'),
    black: name(h.Black, h.BlackElo, 'Black'),
    result: h.Result ?? '*',
  }
}
