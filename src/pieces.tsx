import type { PieceRenderObject } from 'react-chessboard'

// "Neo" piece set from chess.com (300px PNGs).
const urls = import.meta.glob<string>('./assets/pieces/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
})

export const PIECES: PieceRenderObject = {}
for (const [path, url] of Object.entries(urls)) {
  const type = path.match(/\/([wb][KQRBNP])\.png$/)![1]
  PIECES[type] = () => (
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <img src={url} alt="" draggable={false} style={{ width: '100%', height: '100%', display: 'block' }} />
    </div>
  )
}
