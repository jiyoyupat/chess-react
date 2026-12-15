import type { Color } from './helpers'

export type Site = 'chesscom' | 'lichess'

export type FoundGame = {
  pgn: string
  white: string
  black: string
  whiteElo: string
  blackElo: string
  result: string // PGN result: 1-0, 0-1, 1/2-1/2
  date: string // YYYY.MM.DD
  speed: string
  color: Color // the side the searched user played
}

const COUNT = 20

const header = (pgn: string, key: string) => pgn.match(new RegExp(`^\\[${key} "([^"]*)"\\]`, 'm'))?.[1] ?? ''

function toGame(pgn: string, user: string, speed: string): FoundGame | null {
  const white = header(pgn, 'White')
  const black = header(pgn, 'Black')
  if (!white || !black) return null
  const variant = header(pgn, 'Variant')
  if (variant && variant !== 'Standard') return null
  return {
    pgn,
    white,
    black,
    whiteElo: header(pgn, 'WhiteElo'),
    blackElo: header(pgn, 'BlackElo'),
    result: header(pgn, 'Result'),
    date: header(pgn, 'UTCDate') || header(pgn, 'Date'),
    speed,
    color: white.toLowerCase() === user.toLowerCase() ? 'w' : 'b',
  }
}

async function getJson<T>(url: string, signal: AbortSignal, notFound: string): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, { signal })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new Error('Could not reach the server. Check your connection.')
  }
  if (res.status === 404) throw new Error(notFound)
  if (!res.ok) throw new Error(`The server answered with an error (${res.status}). Try again later.`)
  return res.json() as Promise<T>
}

type ChessComGame = { pgn?: string; rules?: string; time_class?: string }

/** The latest games, newest first, from the Chess.com public API (month archives, newest month first). */
async function fromChessCom(user: string, signal: AbortSignal): Promise<FoundGame[]> {
  const name = encodeURIComponent(user.toLowerCase())
  const { archives } = await getJson<{ archives: string[] }>(
    `https://api.chess.com/pub/player/${name}/games/archives`,
    signal,
    'No Chess.com player with this username.',
  )
  const out: FoundGame[] = []
  // One month at a time (the API asks for serial requests); stop once there are enough games.
  for (const url of archives.slice(-4).reverse()) {
    const { games } = await getJson<{ games: ChessComGame[] }>(url, signal, 'No games found.')
    for (const g of [...games].reverse()) {
      if (!g.pgn || g.rules !== 'chess') continue
      const game = toGame(g.pgn, user, g.time_class ?? '')
      if (game) out.push(game)
    }
    if (out.length >= COUNT) break
  }
  return out.slice(0, COUNT)
}

/** Lichess's own speed classes from a "base+increment" time control (seconds). */
function speedFromClock(tc: string): string {
  const m = tc.match(/^(\d+)\+(\d+)$/)
  if (!m) return ''
  const total = Number(m[1]) + 40 * Number(m[2])
  return total < 30 ? 'ultrabullet' : total < 180 ? 'bullet' : total < 480 ? 'blitz' : total < 1500 ? 'rapid' : 'classical'
}

/** The latest games, newest first, from the Lichess games export (PGN). */
async function fromLichess(user: string, signal: AbortSignal): Promise<FoundGame[]> {
  let res: Response
  try {
    res = await fetch(
      `https://lichess.org/api/games/user/${encodeURIComponent(user)}?max=${COUNT}&clocks=false&opening=false`,
      { signal, headers: { Accept: 'application/x-chess-pgn' } },
    )
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new Error('Could not reach the server. Check your connection.')
  }
  if (res.status === 404) throw new Error('No Lichess player with this username.')
  if (!res.ok) throw new Error(`The server answered with an error (${res.status}). Try again later.`)
  const text = (await res.text()).replace(/\r\n/g, '\n').trim()
  if (!text) return []
  const out: FoundGame[] = []
  for (const pgn of text.split(/\n\n+(?=\[Event )/)) {
    const speed =
      header(pgn, 'Event').match(/ultrabullet|bullet|blitz|rapid|classical|correspondence/i)?.[0].toLowerCase() ??
      speedFromClock(header(pgn, 'TimeControl'))
    const game = toGame(pgn, user, speed)
    if (game) out.push(game)
  }
  return out
}

export function fetchGames(site: Site, user: string, signal: AbortSignal): Promise<FoundGame[]> {
  return site === 'chesscom' ? fromChessCom(user, signal) : fromLichess(user, signal)
}
