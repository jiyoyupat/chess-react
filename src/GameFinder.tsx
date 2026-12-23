import { useRef, useState } from 'react'
import { fetchChessComGame, fetchGames, type FoundGame, type Site } from './gameSource'
import type { Color } from './helpers'

const SITE_NAME: Record<Site, string> = { chesscom: 'Chess.com', lichess: 'Lichess' }

function outcome(g: FoundGame): { label: string; className: string } {
  if (g.result === '1/2-1/2') return { label: 'Draw', className: 'draw' }
  if (g.result !== '1-0' && g.result !== '0-1') return { label: '?', className: 'draw' }
  const won = (g.result === '1-0') === (g.color === 'w')
  return won ? { label: 'Win', className: 'win' } : { label: 'Loss', className: 'loss' }
}

/** Looks up the latest games of a Chess.com / Lichess user and hands the picked one to `onPick`. */
export function GameFinder({ onPick }: { onPick: (pgn: string, color: Color) => void }) {
  const [site, setSite] = useState<Site>(() => (localStorage.getItem('finderSite') === 'lichess' ? 'lichess' : 'chesscom'))
  const [user, setUser] = useState(() => localStorage.getItem('finderUser') ?? '')
  const [games, setGames] = useState<FoundGame[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [gameId, setGameId] = useState('')
  const [idLoading, setIdLoading] = useState(false)
  const [idError, setIdError] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  const abortId = useRef<AbortController | null>(null)

  async function search() {
    const name = user.trim()
    if (!name) return
    abort.current?.abort()
    const ctl = new AbortController()
    abort.current = ctl
    localStorage.setItem('finderSite', site)
    localStorage.setItem('finderUser', name)
    setLoading(true)
    setError(null)
    setGames(null)
    try {
      const found = await fetchGames(site, name, ctl.signal)
      if (ctl.signal.aborted) return
      setGames(found)
      if (found.length === 0) setError('No standard games found for this user.')
    } catch (e) {
      if (ctl.signal.aborted) return
      setError(e instanceof Error ? e.message : 'Could not fetch games.')
    } finally {
      if (abort.current === ctl) setLoading(false)
    }
  }

  async function fetchById() {
    const input = gameId.trim()
    if (!input) return
    abortId.current?.abort()
    const ctl = new AbortController()
    abortId.current = ctl
    setIdLoading(true)
    setIdError(null)
    try {
      const g = await fetchChessComGame(input, user.trim(), ctl.signal)
      if (ctl.signal.aborted) return
      onPick(g.pgn, g.color)
    } catch (e) {
      if (ctl.signal.aborted) return
      setIdError(e instanceof Error ? e.message : 'Could not fetch the game.')
    } finally {
      if (abortId.current === ctl) setIdLoading(false)
    }
  }

  return (
    <div className="finder">
      <strong>Fetch a Chess.com game by ID or link</strong>
      <form
        className="controls"
        onSubmit={(e) => {
          e.preventDefault()
          void fetchById()
        }}
      >
        <input
          value={gameId}
          onChange={(e) => setGameId(e.target.value)}
          placeholder="game ID or chess.com/game/live/…"
          aria-label="Chess.com game ID or link"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button className="primary" type="submit" disabled={!gameId.trim() || idLoading}>
          {idLoading ? 'Loading…' : 'Fetch'}
        </button>
      </form>
      {idError && <p className="notice">{idError}</p>}
      <strong>Fetch games by username</strong>
      <form
        className="controls"
        onSubmit={(e) => {
          e.preventDefault()
          void search()
        }}
      >
        <select value={site} onChange={(e) => setSite(e.target.value as Site)} aria-label="Site">
          {(Object.keys(SITE_NAME) as Site[]).map((s) => (
            <option key={s} value={s}>
              {SITE_NAME[s]}
            </option>
          ))}
        </select>
        <input
          value={user}
          onChange={(e) => setUser(e.target.value)}
          placeholder="username"
          aria-label="Username"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button className="primary" type="submit" disabled={!user.trim() || loading}>
          {loading ? 'Loading…' : 'Fetch'}
        </button>
      </form>
      {error && <p className="notice">{error}</p>}
      {games && games.length > 0 && (
        <ul className="gamelist">
          {games.map((g, i) => {
            const o = outcome(g)
            const foe = g.color === 'w' ? g.black : g.white
            const foeElo = g.color === 'w' ? g.blackElo : g.whiteElo
            return (
              <li key={i}>
                <button onClick={() => onPick(g.pgn, g.color)} title={`${g.white} vs ${g.black}`}>
                  <b className={o.className}>{o.label}</b>
                  <span>
                    {g.color === 'w' ? 'White' : 'Black'} vs {foe}
                    {foeElo && foeElo !== '?' ? ` (${foeElo})` : ''}
                  </span>
                  <small>
                    {[g.speed, g.date.replace(/\./g, '-')].filter(Boolean).join(' · ')}
                  </small>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
