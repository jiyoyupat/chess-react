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

type ChessComGame = { pgn?: string; url?: string; rules?: string; time_class?: string }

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

/** The numeric game id from a Chess.com game link or a bare id, or null when it is neither. */
export function parseChessComGameId(input: string): string | null {
  const s = input.trim()
  if (/^\d+$/.test(s)) return s
  return s.match(/chess\.com\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?(?:analysis\/)?game\/(?:live|daily)\/(\d+)/i)?.[1] ?? null
}

type ChessComCallback = { game?: { pgnHeaders?: { White?: string; Black?: string; Date?: string } } }

const NOT_FOUND = 'No Chess.com game with this ID.'

/** The game with this id among `games` (a monthly archive), as a FoundGame seen from `me`'s side. */
function pickFromArchive(games: ChessComGame[], id: string, me: string): FoundGame | null {
  const hit = games.find((g) => g.pgn && g.url?.match(/\/(\d+)\/?$/)?.[1] === id)
  if (!hit?.pgn) return null
  if (hit.rules !== 'chess') throw new Error('Only standard chess games are supported.')
  const isMe = header(hit.pgn, 'Black').toLowerCase() === me.toLowerCase()
  return toGame(hit.pgn, isMe ? me : header(hit.pgn, 'White'), hit.time_class ?? '')
}

/** Looks for the id in the player's latest month archives (the public API has no lookup by id). */
async function findInArchives(player: string, id: string, signal: AbortSignal): Promise<FoundGame | null> {
  const name = encodeURIComponent(player.toLowerCase())
  const { archives } = await getJson<{ archives: string[] }>(
    `https://api.chess.com/pub/player/${name}/games/archives`,
    signal,
    'No Chess.com player with this username.',
  )
  for (const url of archives.slice(-12).reverse()) {
    const { games } = await getJson<{ games: ChessComGame[] }>(url, signal, NOT_FOUND)
    const game = pickFromArchive(games, id, player)
    if (game) return game
  }
  return null
}

/**
 * Chess.com's game info by id. Browsers are usually not allowed to read it directly (CORS), so the dev/preview server
 * relays it under `/chesscom-callback` (see vite.config.ts); the direct URL is the fallback.
 */
async function fetchCallback(id: string, signal: AbortSignal): Promise<ChessComCallback> {
  let notFound = false
  for (const base of ['/chesscom-callback', 'https://www.chess.com/callback']) {
    for (const kind of ['live', 'daily']) {
      try {
        return await getJson<ChessComCallback>(`${base}/${kind}/game/${id}`, signal, NOT_FOUND)
      } catch (e) {
        if (signal.aborted) throw e
        if (e instanceof Error && e.message === NOT_FOUND) notFound = true
      }
    }
  }
  if (notFound) throw new Error(NOT_FOUND)
  throw new Error('Could not look up a game by ID here. Fill in a player\u2019s username in the search below and try again.')
}

/** Asks Chess.com who played the game and when, then reads the PGN from that player's month archive. */
async function findViaCallback(id: string, me: string, signal: AbortSignal): Promise<FoundGame> {
  const info = await fetchCallback(id, signal)
  const h = info.game?.pgnHeaders
  const player = h?.White || h?.Black
  const date = h?.Date?.match(/^(\d{4})\.(\d{2})\./)
  if (!player || !date) throw new Error(NOT_FOUND)
  const year = Number(date[1])
  const month = Number(date[2])
  const months = [[year, month]]
  // Dates in the headers are not always in the archive's (UTC) month; also check the neighbours.
  months.push(month === 12 ? [year + 1, 1] : [year, month + 1], month === 1 ? [year - 1, 12] : [year, month - 1])
  const name = encodeURIComponent(player.toLowerCase())
  for (const [y, m] of months) {
    let games: ChessComGame[]
    try {
      ;({ games } = await getJson<{ games: ChessComGame[] }>(
        `https://api.chess.com/pub/player/${name}/games/${y}/${String(m).padStart(2, '0')}`,
        signal,
        NOT_FOUND,
      ))
    } catch (e) {
      if (e instanceof Error && e.message === NOT_FOUND) continue
      throw e
    }
    const game = pickFromArchive(games, id, me)
    if (game) return game
  }
  throw new Error(NOT_FOUND)
}

/** One Chess.com game by its id (or link). `me` is a player's username: it narrows the lookup and picks "your" side. */
export async function fetchChessComGame(input: string, me: string, signal: AbortSignal): Promise<FoundGame> {
  const id = parseChessComGameId(input)
  if (!id) throw new Error('Enter a Chess.com game link or numeric game ID.')
  if (me) {
    // Works from any browser: only the public API is used.
    const game = await findInArchives(me, id, signal)
    if (game) return game
  }
  return findViaCallback(id, me, signal)
}

export function fetchGames(site: Site, user: string, signal: AbortSignal): Promise<FoundGame[]> {
  return site === 'chesscom' ? fromChessCom(user, signal) : fromLichess(user, signal)
}
