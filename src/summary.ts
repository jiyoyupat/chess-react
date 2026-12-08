import type { Color, Move } from 'chess.js'
import { explainMove, uciToSan, type Analysis, type MoveReview, type Rating } from './analysis'

export type Phase = 'opening' | 'middlegame' | 'endgame'
export const PHASES: Phase[] = ['opening', 'middlegame', 'endgame']
export const PHASE_LABEL: Record<Phase, string> = {
  opening: 'Opening',
  middlegame: 'Middlegame',
  endgame: 'Endgame',
}

export type SideStats = {
  moves: number
  analysed: number
  accuracy: number | null
  acpl: number | null // average centipawn loss
  counts: Partial<Record<Rating, number>>
  phases: Record<Phase, { moves: number; accuracy: number | null }>
  leftBookAt: number | null // move number where this side left opening theory
}

export type Mistake = {
  label: string // "12... Qxb2"
  rating: Rating
  loss: number // win-chance points given up
  best: string | null
  why: string[]
}

export type Summary = {
  sides: Record<Color, SideStats>
  mistakes: Mistake[] // the player's biggest errors
  analysed: number
  total: number
}

const MATERIAL: Record<string, number> = { n: 3, b: 3, r: 5, q: 9 }
const moveNo = (m: Move) => Number(m.before.split(' ')[5])

function phaseOf(m: Move): Phase {
  let total = 0
  for (const ch of m.before.split(' ')[0]) total += MATERIAL[ch.toLowerCase()] ?? 0
  if (total <= 24) return 'endgame'
  return moveNo(m) <= 10 ? 'opening' : 'middlegame'
}

function sideStats(
  moves: Move[],
  reviews: (MoveReview | null)[],
  evals: Record<string, Analysis>,
  color: Color,
): SideStats {
  const sign = color === 'w' ? 1 : -1
  const counts: Partial<Record<Rating, number>> = {}
  const phaseSum: Record<Phase, { n: number; sum: number }> = {
    opening: { n: 0, sum: 0 },
    middlegame: { n: 0, sum: 0 },
    endgame: { n: 0, sum: 0 },
  }
  let n = 0
  let analysed = 0
  let accSum = 0
  const losses: number[] = []
  let sawBook = false
  let leftBookAt: number | null = null
  moves.forEach((m, i) => {
    if (m.color !== color) return
    n++
    const r = reviews[i]
    const before = evals[m.before]
    const after = evals[m.after]
    if (before && after) losses.push(Math.min(500, Math.max(0, sign * (before.cp - after.cp))))
    if (!r) return
    analysed++
    accSum += r.accuracy
    counts[r.rating] = (counts[r.rating] ?? 0) + 1
    const p = phaseSum[phaseOf(m)]
    p.n++
    p.sum += r.accuracy
    if (r.rating === 'book') sawBook = true
    else if (sawBook && leftBookAt === null) leftBookAt = moveNo(m)
  })
  const avg = (s: { n: number; sum: number }) => (s.n ? s.sum / s.n : null)
  return {
    moves: n,
    analysed,
    accuracy: analysed ? accSum / analysed : null,
    acpl: losses.length ? losses.reduce((a, b) => a + b, 0) / losses.length : null,
    counts,
    phases: {
      opening: { moves: phaseSum.opening.n, accuracy: avg(phaseSum.opening) },
      middlegame: { moves: phaseSum.middlegame.n, accuracy: avg(phaseSum.middlegame) },
      endgame: { moves: phaseSum.endgame.n, accuracy: avg(phaseSum.endgame) },
    },
    leftBookAt,
  }
}

const ERRORS: Rating[] = ['blunder', 'mistake', 'miss', 'inaccuracy']

export function buildSummary(
  moves: Move[],
  reviews: (MoveReview | null)[],
  evals: Record<string, Analysis>,
  player: Color,
): Summary {
  const mistakes: Mistake[] = []
  moves.forEach((m, i) => {
    const r = reviews[i]
    if (m.color !== player || !r || !ERRORS.includes(r.rating)) return
    const played = m.from + m.to + (m.promotion ?? '')
    const best = r.best && r.best !== played ? r.best : null
    mistakes.push({
      label: `${moveNo(m)}${m.color === 'w' ? '.' : '...'} ${m.san}`,
      rating: r.rating,
      loss: r.loss,
      best: best ? uciToSan(m.before, best) : null,
      why: best ? explainMove(m.before, best, evals[m.before]).slice(0, 2) : [],
    })
  })
  mistakes.sort((a, b) => b.loss - a.loss)
  return {
    sides: {
      w: sideStats(moves, reviews, evals, 'w'),
      b: sideStats(moves, reviews, evals, 'b'),
    },
    mistakes: mistakes.slice(0, 3),
    analysed: reviews.filter((r) => r !== null).length,
    total: moves.length,
  }
}

/** Plain-language evaluation of the player's game: what went well and what to work on. */
export function buildTips(s: Summary, player: Color): { good: string[]; improve: string[] } {
  const me = s.sides[player]
  const them = s.sides[player === 'w' ? 'b' : 'w']
  const good: string[] = []
  const improve: string[] = []
  if (me.analysed < 4) return { good, improve: ['Not enough analysed moves yet to give advice.'] }

  const c = (r: Rating) => me.counts[r] ?? 0
  const blunders = c('blunder')
  const smaller = c('mistake') + c('inaccuracy')
  const misses = c('miss')

  if (blunders > 0) {
    improve.push(
      `${blunders} blunder${blunders > 1 ? 's' : ''}: the biggest source of lost points. Before every move, check what the opponent's last move threatens and whether the square you are moving to is safe.`,
    )
  }
  if (smaller >= 3) {
    improve.push(
      `${smaller} smaller errors (mistakes and inaccuracies) added up. On critical moves, compare at least two candidate moves instead of playing the first idea.`,
    )
  }
  if (misses > 0) {
    improve.push(
      `${misses} missed chance${misses > 1 ? 's' : ''} after the opponent slipped. After each opponent move, ask what it left undefended or attackable.`,
    )
  }

  const scored = (['opening', 'middlegame', 'endgame'] as Phase[]).filter(
    (p) => me.phases[p].moves >= 3 && me.phases[p].accuracy !== null,
  )
  if (scored.length >= 2 && me.accuracy !== null) {
    const weakest = scored.reduce((a, b) => (me.phases[a].accuracy! <= me.phases[b].accuracy! ? a : b))
    if (me.phases[weakest].accuracy! <= me.accuracy - 6) {
      const advice: Record<Phase, string> = {
        opening: 'Learn the main ideas of your openings (development, center, castling) and use the Opening trainer.',
        middlegame: 'Each move, scan checks, captures and threats for both sides, and keep every piece protected.',
        endgame: 'Practice basic technique: activate the king, push passed pawns, and convert extra material.',
      }
      improve.push(
        `${PHASE_LABEL[weakest]} was your weakest phase (${Math.round(me.phases[weakest].accuracy!)}% accuracy). ${advice[weakest]}`,
      )
    }
  }

  if (me.leftBookAt !== null && me.leftBookAt <= 6) {
    improve.push(
      `You left opening theory early, on move ${me.leftBookAt}. Look up that line and learn the book continuation.`,
    )
  }

  const bright = c('brilliant') + c('great')
  if (bright > 0) good.push(`${bright} brilliant or great move${bright > 1 ? 's' : ''}. Keep looking for forcing ideas.`)
  if (blunders === 0 && c('mistake') === 0) good.push('No blunders or mistakes. Solid, careful play.')
  if (me.accuracy !== null && them.accuracy !== null && me.accuracy > them.accuracy + 5) {
    good.push(`You played more accurately than your opponent (${Math.round(me.accuracy)}% vs ${Math.round(them.accuracy)}%).`)
  }
  const best = (['opening', 'middlegame', 'endgame'] as Phase[])
    .filter((p) => me.phases[p].moves >= 3 && me.phases[p].accuracy !== null)
    .sort((a, b) => me.phases[b].accuracy! - me.phases[a].accuracy!)[0]
  if (best && me.phases[best].accuracy! >= 85) good.push(`Strong ${PHASE_LABEL[best].toLowerCase()} (${Math.round(me.phases[best].accuracy!)}% accuracy).`)

  if (improve.length === 0) improve.push('No clear weaknesses in this game. Keep playing and reviewing.')
  return { good, improve }
}
