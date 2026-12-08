import type { Color } from './helpers'

/**
 * An opening trap: a short line where one side (the victim) takes a tempting but losing step.
 * `line` is the whole sequence in SAN; `bait` is the ply index of the victim's mistake.
 */
export type Trap = {
  id: string
  name: string
  side: Color // the side that springs the trap
  line: string[]
  bait: number
  safe: string[] // sound alternatives for the victim at the bait ply
  idea: string
}

export const TRAPS: Trap[] = [
  {
    id: 'scholar',
    name: "Scholar's Mate (Qh5 attack)",
    side: 'w',
    line: ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#'],
    bait: 5,
    safe: ['g6', 'Qe7', 'Nh6', 'Qf6'],
    idea: 'Queen and bishop both aim at f7, which only the king defends. ...Nf6 attacks the queen but ignores the mate. Defend f7 or kick the queen with ...g6.',
  },
  {
    id: 'legal',
    name: "Legal's Mate",
    side: 'w',
    line: ['e4', 'e5', 'Nf3', 'd6', 'Bc4', 'Bg4', 'Nc3', 'g6', 'Nxe5', 'Bxd1', 'Bxf7+', 'Ke7', 'Nd5#'],
    bait: 7,
    safe: ['Nf6', 'Nc6', 'Be7', 'c6'],
    idea: 'Black\'s bishop pins the Nf3, but the pin is a bluff. Nxe5! offers the queen: if Black takes it, Bxf7+ and Nd5 is mate with only minor pieces.',
  },
  {
    id: 'petrov',
    name: 'Petrov trap (Nc6+ fork)',
    side: 'w',
    line: ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nxe4', 'Qe2', 'Nf6', 'Nc6+', 'Qe7', 'Nxe7'],
    bait: 7,
    safe: ['d5', 'Qe7'],
    idea: 'After Qe2 the knight on e4 is pinned in a sense: if it leaves the e-file, Nc6+ is a discovered check and the knight forks the queen. Play ...d5 or ...Qe7 instead.',
  },
  {
    id: 'liver',
    name: 'Fried Liver Attack',
    side: 'w',
    line: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Nxd5', 'Nxf7', 'Kxf7', 'Qf3+', 'Ke6', 'Nc3'],
    bait: 9,
    safe: ['Na5', 'Nd4', 'b5'],
    idea: 'Taking back on d5 lets White sacrifice on f7. After Kxf7 and Qf3+ the king is dragged into the open and attacked by everything. ...Na5 hits the bishop instead.',
  },
  {
    id: 'elephant',
    name: 'Elephant Trap (Queen\'s Gambit)',
    side: 'b',
    line: ['d4', 'd5', 'c4', 'e6', 'Nc3', 'Nf6', 'Bg5', 'Nbd7', 'cxd5', 'exd5', 'Nxd5', 'Nxd5', 'Bxd8', 'Bb4+', 'Qd2', 'Bxd2+', 'Kxd2', 'Kxd8'],
    bait: 10,
    safe: ['Bxf6', 'Nf3', 'e3'],
    idea: 'Grabbing the d5 pawn looks free because the Nf6 is pinned to the queen. But ...Nxd5 Bxd8 Bb4+ wins back the queen with an extra piece, because the d2 square is covered.',
  },
  {
    id: 'caro',
    name: 'Caro-Kann smothered mate',
    side: 'w',
    line: ['e4', 'c6', 'd4', 'd5', 'Nc3', 'dxe4', 'Nxe4', 'Nd7', 'Qe2', 'Ngf6', 'Nd6#'],
    bait: 9,
    safe: ['e6', 'Nb6'],
    idea: 'With Qe2 the e7 pawn is pinned against the king. After ...Ngf6?? the knight lands on d6 with mate: the king is boxed in by its own pieces.',
  },
]
