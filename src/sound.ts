// Sound effects: recorded samples from public/sounds.
let muted = localStorage.getItem('muted') === '1'

export const isMuted = () => muted

export function setMuted(value: boolean) {
  muted = value
  localStorage.setItem('muted', value ? '1' : '0')
}

export type MoveSound = 'move' | 'capture' | 'castle' | 'check' | 'promote'

// Recorded samples from public/sounds, preloaded.
const samples = {
  move: new Audio('/sounds/move-self.mp3'),
  capture: new Audio('/sounds/capture.mp3'),
  castle: new Audio('/sounds/castle.mp3'),
  check: new Audio('/sounds/move-check.mp3'),
  promote: new Audio('/sounds/promote.mp3'),
  end: new Audio('/sounds/game-end.webm'),
}
for (const a of Object.values(samples)) a.preload = 'auto'

/** A fresh clone per play lets quick moves overlap. */
function play(name: keyof typeof samples) {
  void (samples[name].cloneNode() as HTMLAudioElement).play().catch(() => {})
}

export function playMove(kind: MoveSound) {
  if (!muted) play(kind)
}

export function playGameEnd() {
  if (!muted) play('end')
}
