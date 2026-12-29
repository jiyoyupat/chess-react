import { useState } from 'react'
import './App.css'
import { Icon } from './icons'
import { isMuted, setMuted } from './sound'
import { ANALYSIS_LEVELS, useEvals } from './hooks'
import type { Color } from './helpers'
import Play, { type PlayRequest } from './Play'
import Review, { type ReviewRequest } from './Review'
import Train from './Train'
import Openings from './Openings'
import Puzzles from './Puzzles'
import Traps from './Traps'

type Tab = 'play' | 'review' | 'train' | 'openings' | 'puzzles' | 'traps'

const TABS: { id: Tab; label: string }[] = [
  { id: 'play', label: 'Play' },
  { id: 'review', label: 'Review' },
  { id: 'train', label: 'Train to 1k' },
  { id: 'openings', label: 'Openings' },
  { id: 'puzzles', label: 'Puzzles' },
  { id: 'traps', label: 'Traps' },
]

export default function App() {
  const [tab, setTab] = useState<Tab>('play')
  const [incoming, setIncoming] = useState<ReviewRequest | null>(null)
  const [playIncoming, setPlayIncoming] = useState<PlayRequest | null>(null)
  const [mute, setMute] = useState(isMuted())
  const store = useEvals() // one analyzer and evaluation cache shared by all pages

  function sendToReview(pgn: string, player: Color) {
    setIncoming({ pgn, player, nonce: Date.now() })
    setTab('review')
  }

  function playFrom(moves: string[], player: Color) {
    setPlayIncoming({ moves, player, nonce: Date.now() })
    setTab('play')
  }

  // Pages stay mounted (just hidden) so switching tabs keeps the game, analysis and review in place.
  return (
    <main className="app">
      <header className="header">
        <img src="/knight.svg" alt="" width={30} height={30} />
        <h1>
          Jiyo <span>main catur</span>
        </h1>
        <nav className="tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
        <select
          className="depthsel"
          value={store.ms}
          onChange={(e) => store.setMs(Number(e.target.value))}
          title="Analysis time per position: deeper analysis is more reliable but slower"
          aria-label="Analysis depth"
        >
          {ANALYSIS_LEVELS.map((l) => (
            <option key={l.ms} value={l.ms}>
              {l.label} ({l.ms / 1000}s)
            </option>
          ))}
        </select>
        <button
          className="soundbtn"
          onClick={() => {
            setMuted(!mute)
            setMute(!mute)
          }}
          title={mute ? 'Unmute sound effects' : 'Mute sound effects'}
          aria-label="Sound"
        >
          <Icon name={mute ? 'soundOff' : 'soundOn'} />
        </button>
      </header>
      <div hidden={tab !== 'play'}>
        <Play store={store} active={tab === 'play'} onReview={sendToReview} incoming={playIncoming} />
      </div>
      <div hidden={tab !== 'review'}>
        <Review store={store} active={tab === 'review'} incoming={incoming} />
      </div>
      <div hidden={tab !== 'train'}>
        <Train store={store} active={tab === 'train'} onReview={sendToReview} />
      </div>
      <div hidden={tab !== 'openings'}>
        <Openings store={store} active={tab === 'openings'} onPlay={playFrom} />
      </div>
      <div hidden={tab !== 'puzzles'}>
        <Puzzles active={tab === 'puzzles'} />
      </div>
      <div hidden={tab !== 'traps'}>
        <Traps active={tab === 'traps'} />
      </div>
    </main>
  )
}
