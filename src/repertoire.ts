import { Chess } from 'chess.js'
import type { Color } from './helpers'

/**
 * An opening repertoire: every variation as SAN moves from the starting position, plus short
 * explanations for the key moves. Each opening is a pair sharing the name `{white|black}-{opening}-{author}`:
 *   `assets/openings/….txt`        one variation per line, e.g. "1. e4 e5 2. Nc3 Nf6 ..."
 *   `assets/openings/ready/….json` { name, author, color, notes } where `notes` maps the moves played so far
 *                                  (SAN joined by spaces, e.g. "e4 e5 Nc3") to the explanation of the last one.
 * A note is either plain text or an object that also draws on the board while that position is shown:
 *   "e4 e5 Nc3": { "text": "...", "arrows": ["c3d5", "f1c4:red"], "squares": ["e5", "f7:red"] }
 * Arrows are "{from}{to}[:colour]", squares are "{square}[:colour]"; colours: green (default), red, blue, yellow.
 * A .txt without a .json in `ready/` is not shown yet.
 */
export type Tone = 'green' | 'red' | 'blue' | 'yellow'
export type Note = {
  text: string
  arrows: { from: string; to: string; tone: Tone }[]
  squares: { square: string; tone: Tone }[]
}

export type Repertoire = {
  id: string
  name: string
  author: string
  color: Color // the side you play
  lines: string[][]
  notes: Record<string, Note>
}

type RawNote = string | { text: string; arrows?: string[]; squares?: string[] }
type Meta = { name: string; author: string; color: Color; notes: Record<string, RawNote> }

const TONES: Tone[] = ['green', 'red', 'blue', 'yellow']

function parseTone(s: string | undefined, where: string): Tone {
  if (!s) return 'green'
  if (TONES.includes(s as Tone)) return s as Tone
  console.warn(`Unknown colour "${s}" in note "${where}"`)
  return 'green'
}

function parseNote(key: string, raw: RawNote): Note {
  if (typeof raw === 'string') return { text: raw, arrows: [], squares: [] }
  const arrows: Note['arrows'] = []
  for (const a of raw.arrows ?? []) {
    const m = /^([a-h][1-8])([a-h][1-8])(?::(\w+))?$/.exec(a)
    if (m) arrows.push({ from: m[1], to: m[2], tone: parseTone(m[3], key) })
    else console.warn(`Bad arrow "${a}" in note "${key}"`)
  }
  const squares: Note['squares'] = []
  for (const s of raw.squares ?? []) {
    const m = /^([a-h][1-8])(?::(\w+))?$/.exec(s)
    if (m) squares.push({ square: m[1], tone: parseTone(m[2], key) })
    else console.warn(`Bad square "${s}" in note "${key}"`)
  }
  return { text: raw.text, arrows, squares }
}

const texts = import.meta.glob('./assets/openings/*.txt', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const metas = import.meta.glob('./assets/openings/ready/*.json', { import: 'default', eager: true }) as Record<
  string,
  Meta
>

const baseName = (path: string) => (path.split('/').pop() ?? path).replace(/\.\w+$/, '')

function parseLines(text: string): string[][] {
  const lines: string[][] = []
  const seen = new Set<string>()
  for (const row of text.split('\n')) {
    const game = new Chess()
    try {
      for (const token of row.replace(/\d+\.+/g, ' ').split(/\s+/).filter(Boolean)) game.move(token)
    } catch {
      console.warn('Skipping an unplayable opening line:', row)
      continue
    }
    const key = game.history().join(' ')
    if (key && !seen.has(key)) {
      seen.add(key)
      lines.push(game.history())
    }
  }
  return lines
}

export const REPERTOIRES: Repertoire[] = Object.entries(metas)
  .map(([path, meta]): Repertoire | null => {
    const id = baseName(path)
    const text = Object.entries(texts).find(([p]) => baseName(p) === id)?.[1]
    if (!text) return null
    const notes = Object.fromEntries(Object.entries(meta.notes).map(([k, v]) => [k, parseNote(k, v)]))
    return { id, name: meta.name, author: meta.author, color: meta.color, notes, lines: parseLines(text) }
  })
  .filter((r): r is Repertoire => r !== null)

/** The explanation of the move at `ply` (1 = the first move) of a line, if it has one. */
export function noteFor(rep: Repertoire, line: string[], ply: number): Note | undefined {
  return rep.notes[line.slice(0, ply).join(' ')]
}
