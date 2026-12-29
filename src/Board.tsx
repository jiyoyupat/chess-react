import { useState, type CSSProperties } from 'react'
import { Chessboard } from 'react-chessboard'
import { RATINGS, formatEval, winPct, type Analysis, type Rating } from './analysis'
import { GLYPH, PROMOTIONS, type Arrow, type Color, type PromotionPiece } from './helpers'
import { PIECES } from './pieces'

type Square2 = { sourceSquare: string; targetSquare: string | null }

export type BoardProps = {
  id: string // must be unique per mounted board: piece animations look squares up by DOM id
  animate: boolean // false while the page is hidden: a hidden board has no square size and animating would throw
  position: string | Record<string, { pieceType: string }>
  flipped: boolean
  player: Color
  mine: string[] // pieces captured by `player`
  theirs: string[] // pieces captured by the opponent
  lead: number // material balance from `player`'s view
  current: Analysis | undefined // evaluation of the shown position
  hideEval?: boolean
  fog?: boolean // hazy squares: the position is off the imported PGN (custom branch)
  badge: { square: string; rating: Rating | 'pending' | 'wrong' | 'right' } | null
  onBadgeClick?: () => void // clicking the red cross
  promo: { from: string; to: string; color: Color } | null
  onPromote: (from: string, to: string, piece: PromotionPiece) => void
  onCancelPromo: () => void
  squareStyles: Record<string, CSSProperties>
  arrows: Arrow[]
  allowDragging: boolean
  onPieceDrop: (a: Square2) => boolean
  onPieceDrag?: (a: { square: string | null }) => void
  onSquareClick: (a: { square: string }) => void
}

/** Captured-pieces column, evaluation bar and the board itself (three siblings of the `.boardrow`). */
export function Board(p: BoardProps) {
  const opponent: Color = p.player === 'w' ? 'b' : 'w'
  const whitePct = p.current ? winPct(p.current.cp) : 50
  const { badge, promo } = p

  // Right-click marks a square in red (like chess.com). The marks belong to one position and go away with it, or on any left click.
  const posKey = typeof p.position === 'string' ? p.position : JSON.stringify(p.position)
  // Only the side to move can grab pieces (read from the FEN; the editor passes a piece map and may grab anything).
  // Other pieces stay plain click targets, so clicking an enemy piece to capture it still works.
  const turn = typeof p.position === 'string' ? p.position.split(' ')[1] : null
  const [marks, setMarks] = useState<{ pos: string; squares: string[] }>({ pos: posKey, squares: [] })
  const marked = marks.pos === posKey ? marks.squares : []
  const clearMarks = () => {
    if (marked.length > 0) setMarks({ pos: posKey, squares: [] })
  }
  const squareStyles = { ...p.squareStyles }
  for (const sq of marked) {
    squareStyles[sq] = {
      ...squareStyles[sq],
      backgroundImage: 'linear-gradient(rgba(235, 97, 80, 0.8), rgba(235, 97, 80, 0.8))',
    }
  }
  return (
    <>
      <div className="captured" aria-label="Captured pieces">
        <div className="capgroup" title={`Captured by ${opponent === 'w' ? 'White' : 'Black'}`}>
          {p.theirs.map((x, i) => (
            <span key={i}>{GLYPH[p.player][x]}</span>
          ))}
          {p.lead < 0 && <small>+{-p.lead}</small>}
        </div>
        <div className="capgroup" title={`Captured by ${p.player === 'w' ? 'White' : 'Black'}`}>
          {p.mine.map((x, i) => (
            <span key={i}>{GLYPH[opponent][x]}</span>
          ))}
          {p.lead > 0 && <small>+{p.lead}</small>}
        </div>
      </div>
      <div
        className={`evalbar${p.flipped ? ' flipped' : ''}`}
        title="Position evaluation"
        style={p.hideEval ? { visibility: 'hidden' } : undefined}
      >
        <div className="evalfill" style={{ '--pct': `${whitePct}%` } as CSSProperties} />
        <span
          className={`evaltext${whitePct >= 50 !== p.flipped ? '' : ' top'}${whitePct >= 50 ? '' : ' blackside'}`}
        >
          {formatEval(p.current)}
        </span>
      </div>
      <div className={`board${p.fog ? ' fog' : ''}`}>
        {badge && (
          <div
            className="badgecell"
            style={{
              left: `${(p.flipped ? 7 - 'abcdefgh'.indexOf(badge.square[0]) : 'abcdefgh'.indexOf(badge.square[0])) * 12.5}%`,
              top: `${(p.flipped ? Number(badge.square[1]) - 1 : 8 - Number(badge.square[1])) * 12.5}%`,
            }}
          >
            <span
              className={`badge ${badge.rating}`}
              onClick={badge.rating === 'wrong' ? p.onBadgeClick : undefined}
              title={
                badge.rating === 'pending'
                  ? 'Analyzing…'
                  : badge.rating === 'wrong'
                    ? 'Not a move of this repertoire'
                    : badge.rating === 'right'
                      ? 'In the repertoire'
                      : RATINGS[badge.rating].label
              }
            >
              {badge.rating === 'pending'
                ? '…'
                : badge.rating === 'wrong'
                  ? '✕'
                  : badge.rating === 'right'
                    ? '✓'
                    : RATINGS[badge.rating].symbol}
            </span>
          </div>
        )}
        {promo && (
          <div className="promo" role="dialog" aria-label="Choose promotion piece">
            <strong>Promote to:</strong>
            <div className="promo-options">
              {PROMOTIONS.map((o) => (
                <button key={o.piece} title={o.label} onClick={() => p.onPromote(promo.from, promo.to, o.piece)}>
                  <span className="glyph">{promo.color === 'w' ? o.white : o.black}</span>
                  <span>{o.label}</span>
                </button>
              ))}
            </div>
            <button onClick={p.onCancelPromo}>Cancel</button>
          </div>
        )}
        <Chessboard
          options={{
            id: p.id,
            position: p.position,
            boardOrientation: p.flipped ? 'black' : 'white',
            onPieceDrop: (a) => (a.sourceSquare === a.targetSquare ? false : p.onPieceDrop(a)), // a click without moving: the piece just stays selected
            canDragPiece: ({ piece }) => turn === null || piece.pieceType[0] === turn,
            dragActivationDistance: 0, // the piece is grabbed (and follows the cursor) the moment the button goes down
            onPieceDrag: (a) => {
              clearMarks()
              p.onPieceDrag?.(a)
            },
            onSquareClick: (a) => {
              clearMarks()
              p.onSquareClick(a)
            },
            onSquareRightClick: ({ square }) =>
              setMarks({
                pos: posKey,
                squares: marked.includes(square) ? marked.filter((s) => s !== square) : [...marked, square],
              }),
            squareStyles,
            arrows: p.arrows,
            allowDragOffBoard: true,
            lightSquareStyle: { backgroundColor: '#ebecd0' },
            darkSquareStyle: { backgroundColor: '#739552' },
            boardStyle: { borderRadius: 2, overflow: 'hidden', boxShadow: '0 4px 16px rgba(0, 0, 0, 0.4)' },
            lightSquareNotationStyle: { color: '#739552' },
            darkSquareNotationStyle: { color: '#ebecd0' },
            alphaNotationStyle: {
              fontWeight: 900,
              fontSize: 15,
              position: 'absolute',
              bottom: 1,
              right: 4,
              userSelect: 'none',
            },
            numericNotationStyle: {
              fontWeight: 900,
              fontSize: 15,
              position: 'absolute',
              top: 2,
              left: 3,
              userSelect: 'none',
            },
            pieces: PIECES,
            dropSquareStyle: { boxShadow: 'inset 0 0 0 4px rgba(255, 255, 255, 0.6)' },
            showAnimations: p.animate,
            animationDurationInMs: 180,
            draggingPieceStyle: { transform: 'scale(1.08)' },
            draggingPieceGhostStyle: { opacity: 0.3 },
            allowDragging: p.allowDragging,
          }}
        />
      </div>
    </>
  )
}
