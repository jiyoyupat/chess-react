import type { ReactNode } from 'react'

const SAN = String.raw`(?:O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?)[+#]?[!?]{0,2}`
const TOKEN = new RegExp(String.raw`(?<![\w-])(?:(\d+)?(\.\.\.|\.))?(${SAN})(?![\w-])`, 'g')
const SQUARE = /(?<![\w])[a-h][1-8](?!\w)/g

// Shows moves written like "4.e5" or "4...Ng8" as a coloured chip without the number and dots:
// light for White, dark for Black. A move that follows a chip directly takes the opposite colour.
export function NoteText({ text, onHover }: { text: string; onHover?: (square: string | null) => void }) {
  const out: ReactNode[] = []
  // Plain text: squares such as "e5" or "c1-bishop" tint that square on the board while hovered.
  const plain = (s: string, at: number) => {
    let from = 0
    for (const q of s.matchAll(SQUARE)) {
      if (q.index > from) out.push(s.slice(from, q.index))
      out.push(
        <span
          key={`${at}-${q.index}`}
          className="notesq"
          onMouseEnter={() => onHover?.(q[0])}
          onMouseLeave={() => onHover?.(null)}
        >
          {q[0]}
        </span>,
      )
      from = q.index + q[0].length
    }
    if (from < s.length) out.push(s.slice(from))
  }
  let last = 0
  let prevEnd = -1
  let prevSide: 'w' | 'b' | null = null
  for (const m of text.matchAll(TOKEN)) {
    const start = m.index
    const [whole, number, dots, san] = m
    let side: 'w' | 'b' | null = null
    if (dots === '...') side = 'b'
    else if (dots === '.' && number) side = 'w'
    else if (!dots && prevSide && prevEnd >= 0 && /^\s+$/.test(text.slice(prevEnd, start))) {
      side = prevSide === 'w' ? 'b' : 'w'
    }
    if (!side) {
      // A move with no number or colour to go by (and not just a square): bold, no chip colour.
      if (/^[a-h][1-8]$/.test(san)) continue
      if (start > last) plain(text.slice(last, start), last)
      out.push(
        <span key={start} className="notemv">
          {san}
        </span>,
      )
      last = start + whole.length
      continue
    }
    if (start > last) plain(text.slice(last, start), last)
    out.push(
      <span key={start} className={`mv ${side}`}>
        {san}
      </span>,
    )
    last = start + whole.length
    prevEnd = last
    prevSide = side
  }
  if (last < text.length) plain(text.slice(last), last)
  return <>{out}</>
}
