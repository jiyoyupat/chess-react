import type { PieceRenderObject } from 'react-chessboard'

// "Cardinal" piece set by sadsnake1 (via Lichess), CC BY-NC-SA 4.0:
// https://creativecommons.org/licenses/by-nc-sa/4.0/
const urls = import.meta.glob<string>('./assets/pieces/*.svg', {
  eager: true,
  query: '?url',
  import: 'default',
})

export const PIECES: PieceRenderObject = {}
for (const [path, url] of Object.entries(urls)) {
  const type = path.match(/\/([wb][KQRBNP])\.svg$/)![1]
  PIECES[type] = () => (
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <img src={url} alt="" draggable={false} style={{ width: '90%', height: '90%', display: 'block' }} />
    </div>
  )
}
