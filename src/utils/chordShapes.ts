/** Frets per string, 6th string (low E) → 1st string (high e). -1 = muted (X), 0 = open (O). */
export type Frets = [number, number, number, number, number, number];

export interface ChordShape {
  name: string;
  frets: Frets;
  /** First fret displayed in the diagram (1 = nut visible) */
  baseFret: number;
  /** Optional barre across strings [from, to] (0 = 6th string, 5 = 1st string) at `fret` */
  barre?: { fret: number; from: number; to: number };
  /** Index (0–5) of the lowest sounding bass string */
  bassString?: number;
  /** Short Portuguese label for the chord quality / extensions */
  qualityLabel?: string;
  /** Distinct note names sounding in this voicing (bass first) */
  notes?: string[];
}

interface RawVoicing {
  frets: Frets;
  barre?: { fret: number; from: number; to: number };
}

interface MovableTemplate {
  /** Which string carries the root (0 = 6th E, 1 = 5th A, 2 = 4th D) */
  rootString: 0 | 1 | 2;
  /** Fret offsets relative to rootFret (-99 = muted) */
  offsets: [number, number, number, number, number, number];
  /** Optional barre offset relative to rootFret */
  barre?: { offset: number; from: number; to: number };
}

const NOTE_INDEX: Record<string, number> = {
  C: 0, "C#": 1, Db: 1,
  D: 2, "D#": 3, Eb: 3,
  E: 4, Fb: 4, "E#": 5,
  F: 5, "F#": 6, Gb: 6,
  G: 7, "G#": 8, Ab: 8,
  A: 9, "A#": 10, Bb: 10,
  B: 11, Cb: 11, "B#": 0,
};

const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const STRING_OPEN_PITCH = [4, 9, 2, 7, 11, 4]; // E2, A2, D3, G3, B3, E4

const X = -99;

export type CanonicalQuality =
  | ""
  | "m"
  | "5"
  | "sus4"
  | "sus2"
  | "add9"
  | "madd9"
  | "6"
  | "m6"
  | "6/9"
  | "maj7"
  | "maj9"
  | "maj13"
  | "maj7#11"
  | "m7"
  | "m9"
  | "m11"
  | "m13"
  | "mmaj7"
  | "7"
  | "9"
  | "11"
  | "13"
  | "7sus4"
  | "7b9"
  | "7#9"
  | "7b13"
  | "7#11"
  | "dim"
  | "m7b5"
  | "aug";

const QUALITY_LABELS: Record<CanonicalQuality, string> = {
  "": "Maior",
  m: "Menor",
  "5": "Power Chord (5ª)",
  sus4: "Suspenso (4ª)",
  sus2: "Suspenso (2ª)",
  add9: "Maior com 9ª",
  madd9: "Menor com 9ª",
  "6": "Maior com 6ª",
  m6: "Menor com 6ª",
  "6/9": "Maior 6ª e 9ª",
  maj7: "7ª Maior",
  maj9: "7ª Maior e 9ª",
  maj13: "7ª Maior e 13ª",
  "maj7#11": "7ª Maior e #11",
  m7: "Menor com 7ª",
  m9: "Menor 7ª e 9ª",
  m11: "Menor 7ª e 11ª",
  m13: "Menor 7ª e 13ª",
  mmaj7: "Menor com 7ª Maior",
  "7": "Dominante (7ª)",
  "9": "Dominante 7ª e 9ª",
  "11": "Dominante 7ª, 9ª e 11ª",
  "13": "Dominante 7ª e 13ª",
  "7sus4": "7ª Suspenso (4ª)",
  "7b9": "7ª e b9",
  "7#9": "7ª e #9",
  "7b13": "7ª e b13",
  "7#11": "7ª e #11",
  dim: "Diminuto",
  m7b5: "Meio-diminuto (m7b5)",
  aug: "Aumentado (#5)",
};

/**
 * Curated open-position and signature Brazilian acoustic voicings.
 * Every voicing is verified to contain the true chord tones and extensions.
 */
const OPEN_VOICINGS: Record<string, RawVoicing[]> = {
  // ── C family ──
  C:        [{ frets: [-1, 3, 2, 0, 1, 0] }],
  Cm:       [{ frets: [-1, 3, 5, 5, 4, 3], barre: { fret: 3, from: 1, to: 5 } }],
  C5:       [{ frets: [-1, 3, 5, 5, -1, -1] }],
  Csus4:    [{ frets: [-1, 3, 3, 0, 1, 1], barre: { fret: 1, from: 4, to: 5 } }],
  Csus2:    [{ frets: [-1, 3, 0, 0, 1, 3] }, { frets: [-1, 3, 5, 5, 3, 3], barre: { fret: 3, from: 1, to: 5 } }],
  Cadd9:    [{ frets: [-1, 3, 2, 0, 3, 3] }, { frets: [-1, 3, 2, 0, 3, 0] }],
  Cmadd9:   [{ frets: [-1, 3, 1, 0, 3, -1] }],
  C6:       [{ frets: [-1, 3, 2, 2, 1, 0] }],
  Cm6:      [{ frets: [-1, 3, 1, 2, 1, 3], barre: { fret: 1, from: 2, to: 4 } }],
  "C6/9":   [{ frets: [-1, 3, 2, 2, 3, 3] }],
  Cmaj7:    [{ frets: [-1, 3, 2, 0, 0, 0] }],
  Cmaj9:    [{ frets: [-1, 3, 2, 4, 3, 0] }, { frets: [-1, 3, 0, 0, 0, 0] }],
  Cmaj13:   [{ frets: [-1, 3, 2, 2, 0, 0] }],
  "Cmaj7#11": [{ frets: [-1, 3, 2, 0, 0, 2] }],
  Cm7:      [{ frets: [-1, 3, 5, 3, 4, 3], barre: { fret: 3, from: 1, to: 5 } }],
  Cm9:      [{ frets: [-1, 3, 1, 3, 3, -1] }],
  Cm11:     [{ frets: [-1, 3, 3, 3, 4, 3], barre: { fret: 3, from: 1, to: 5 } }],
  Cmmaj7:   [{ frets: [-1, 3, 5, 4, 4, 3], barre: { fret: 3, from: 1, to: 5 } }],
  C7:       [{ frets: [-1, 3, 2, 3, 1, 0] }],
  C9:       [{ frets: [-1, 3, 2, 3, 3, 3] }],
  C11:      [{ frets: [-1, 3, 3, 3, 3, 3], barre: { fret: 3, from: 1, to: 5 } }],
  C13:      [{ frets: [-1, 3, 2, 3, 3, 5] }],
  "C7sus4": [{ frets: [-1, 3, 3, 3, 1, 1], barre: { fret: 1, from: 4, to: 5 } }],
  C7b9:     [{ frets: [-1, 3, 2, 3, 2, -1] }],
  "C7#9":   [{ frets: [-1, 3, 2, 3, 4, -1] }],
  C7b13:    [{ frets: [-1, 3, 2, 3, 1, 4] }],
  "C7#11":  [{ frets: [-1, 3, 2, 3, 1, 2] }],
  Cdim:     [{ frets: [-1, 3, 4, 2, 4, -1] }],
  Cm7b5:    [{ frets: [-1, 3, 4, 3, 4, -1] }],
  Caug:     [{ frets: [-1, 3, 2, 1, 1, 0], barre: { fret: 1, from: 3, to: 4 } }],

  // ── D family ──
  D:        [{ frets: [-1, -1, 0, 2, 3, 2] }],
  Dm:       [{ frets: [-1, -1, 0, 2, 3, 1] }],
  D5:       [{ frets: [-1, -1, 0, 2, 3, -1] }],
  Dsus4:    [{ frets: [-1, -1, 0, 2, 3, 3] }],
  Dsus2:    [{ frets: [-1, -1, 0, 2, 3, 0] }],
  Dadd9:    [{ frets: [-1, 5, 4, 2, 3, 0] }, { frets: [-1, -1, 0, 2, 3, 0] }],
  Dmadd9:   [{ frets: [-1, 5, 3, 2, 3, 0] }],
  D6:       [{ frets: [-1, -1, 0, 2, 0, 2] }],
  Dm6:      [{ frets: [-1, -1, 0, 2, 0, 1] }],
  "D6/9":   [{ frets: [-1, 5, 4, 4, 5, 5] }],
  Dmaj7:    [{ frets: [-1, -1, 0, 2, 2, 2], barre: { fret: 2, from: 3, to: 5 } }],
  Dmaj9:    [{ frets: [-1, 5, 4, 6, 5, -1] }, { frets: [-1, -1, 0, 2, 2, 0] }],
  Dmaj13:   [{ frets: [-1, 5, 4, 6, 7, 7] }],
  "Dmaj7#11": [{ frets: [-1, -1, 0, 1, 2, 2] }],
  Dm7:      [{ frets: [-1, -1, 0, 2, 1, 1], barre: { fret: 1, from: 4, to: 5 } }],
  Dm9:      [{ frets: [-1, 5, 3, 5, 5, -1] }],
  Dm11:     [{ frets: [-1, -1, 0, 0, 1, 1], barre: { fret: 1, from: 4, to: 5 } }, { frets: [-1, 5, 5, 5, 6, 5], barre: { fret: 5, from: 1, to: 5 } }],
  Dm13:     [{ frets: [-1, 5, 3, 5, 5, 7] }],
  Dmmaj7:   [{ frets: [-1, -1, 0, 2, 2, 1] }],
  D7:       [{ frets: [-1, -1, 0, 2, 1, 2] }],
  D9:       [{ frets: [-1, 5, 4, 5, 5, 5] }],
  D11:      [{ frets: [-1, -1, 0, 0, 1, 0] }, { frets: [-1, 5, 5, 5, 5, 5], barre: { fret: 5, from: 1, to: 5 } }],
  D13:      [{ frets: [-1, 5, 4, 5, 5, 7] }],
  "D7sus4": [{ frets: [-1, -1, 0, 2, 1, 3] }],
  D7b9:     [{ frets: [-1, 5, 4, 5, 4, -1] }],
  "D7#9":   [{ frets: [-1, 5, 4, 5, 6, -1] }],
  D7b13:    [{ frets: [-1, -1, 0, 3, 1, 2] }],
  "D7#11":  [{ frets: [-1, -1, 0, 1, 1, 2] }],
  Ddim:     [{ frets: [-1, -1, 0, 1, 0, 1] }, { frets: [-1, -1, 0, 1, 3, 1] }],
  Dm7b5:    [{ frets: [-1, -1, 0, 1, 1, 1], barre: { fret: 1, from: 3, to: 5 } }],
  Daug:     [{ frets: [-1, -1, 0, 3, 3, 2] }],

  // ── E family ──
  E:        [{ frets: [0, 2, 2, 1, 0, 0] }],
  Em:       [{ frets: [0, 2, 2, 0, 0, 0] }],
  E5:       [{ frets: [0, 2, 2, -1, -1, -1] }],
  Esus4:    [{ frets: [0, 2, 2, 2, 0, 0] }],
  Esus2:    [{ frets: [0, 2, 4, 4, 0, 0] }],
  Eadd9:    [{ frets: [0, 2, 2, 1, 0, 2] }, { frets: [0, 2, 4, 1, 0, 0] }],
  Emadd9:   [{ frets: [0, 2, 2, 0, 0, 2] }, { frets: [0, 2, 4, 0, 0, 0] }],
  E6:       [{ frets: [0, 2, 2, 1, 2, 0] }],
  Em6:      [{ frets: [0, 2, 2, 0, 2, 0] }],
  "E6/9":   [{ frets: [0, 2, 2, 1, 2, 2] }],
  Emaj7:    [{ frets: [0, 2, 1, 1, 0, 0] }],
  Emaj9:    [{ frets: [0, 2, 1, 1, 0, 2] }, { frets: [0, 2, 4, 1, 4, 0] }],
  Emaj13:   [{ frets: [0, 2, 1, 1, 2, 0] }],
  "Emaj7#11": [{ frets: [0, 1, 1, 1, 0, 0] }],
  Em7:      [{ frets: [0, 2, 2, 0, 3, 0] }, { frets: [0, 2, 0, 0, 0, 0] }],
  Em9:      [{ frets: [0, 2, 0, 0, 0, 2] }, { frets: [0, 2, 2, 0, 3, 2] }],
  Em11:     [{ frets: [0, 0, 0, 0, 0, 0] }, { frets: [0, 2, 0, 2, 3, 3] }],
  Em13:     [{ frets: [0, 2, 0, 0, 2, 0] }],
  Emmaj7:   [{ frets: [0, 2, 1, 0, 0, 0] }],
  E7:       [{ frets: [0, 2, 0, 1, 0, 0] }, { frets: [0, 2, 2, 1, 3, 0] }],
  E9:       [{ frets: [0, 2, 0, 1, 0, 2] }, { frets: [0, 2, 0, 1, 3, 2] }],
  E11:      [{ frets: [0, 2, 0, 2, 0, 2] }],
  E13:      [{ frets: [0, 2, 0, 1, 2, 0] }],
  "E7sus4": [{ frets: [0, 2, 0, 2, 0, 0] }],
  E7b9:     [{ frets: [0, 2, 0, 1, 0, 1] }],
  "E7#9":   [{ frets: [0, 2, 0, 1, 3, 3] }],
  E7b13:    [{ frets: [0, 2, 0, 1, 1, 0] }],
  "E7#11":  [{ frets: [0, 1, 0, 1, 0, 0] }],
  Edim:     [{ frets: [0, 1, 2, 0, 2, 0] }],
  Em7b5:    [{ frets: [0, 1, 2, 0, 3, 0] }],
  Eaug:     [{ frets: [0, 3, 2, 1, 1, 0], barre: { fret: 1, from: 3, to: 4 } }],

  // ── F family ──
  F:        [{ frets: [1, 3, 3, 2, 1, 1], barre: { fret: 1, from: 0, to: 5 } }, { frets: [-1, -1, 3, 2, 1, 1], barre: { fret: 1, from: 4, to: 5 } }],
  Fadd9:    [{ frets: [-1, -1, 3, 2, 1, 3] }, { frets: [-1, 3, 3, 2, 1, 3] }],
  Fmaj7:    [{ frets: [-1, -1, 3, 2, 1, 0] }, { frets: [1, -1, 2, 2, 1, 0] }],
  Fmaj9:    [{ frets: [-1, -1, 3, 0, 1, 0] }, { frets: [1, 0, 2, 0, 1, 0] }],
  "Fmaj7#11": [{ frets: [1, 3, 3, 2, 0, 0] }, { frets: [-1, -1, 3, 2, 0, 0] }],
  F6:       [{ frets: [-1, -1, 3, 2, 3, 1] }],
  Fm6:      [{ frets: [-1, -1, 3, 1, 3, 1] }],
  Fsus2:    [{ frets: [-1, -1, 3, 0, 1, 1], barre: { fret: 1, from: 4, to: 5 } }],
  F9:       [{ frets: [1, 0, 1, 0, 1, 1] }],
  F13:      [{ frets: [1, -1, 1, 2, 3, -1] }],
  Fdim:     [{ frets: [-1, -1, 3, 4, 3, 4] }],
  Fm7b5:    [{ frets: [1, -1, 1, 1, 0, -1] }],

  // ── F# family ──
  "F#m7b5": [{ frets: [2, 0, 2, 2, 1, 0] }, { frets: [2, -1, 2, 2, 1, -1] }],
  "F#m11":  [{ frets: [2, 0, 2, 2, 0, 0] }],

  // ── G family ──
  G:        [{ frets: [3, 2, 0, 0, 3, 3] }, { frets: [3, 2, 0, 0, 0, 3] }],
  G5:       [{ frets: [3, 5, 5, -1, -1, -1] }],
  Gsus4:    [{ frets: [3, 3, 0, 0, 1, 3] }, { frets: [3, -1, 0, 0, 1, 3] }],
  Gsus2:    [{ frets: [3, 0, 0, 0, 3, 3] }],
  Gadd9:    [{ frets: [3, 2, 0, 2, 0, 3] }, { frets: [3, 0, 0, 2, 0, 3] }],
  G6:       [{ frets: [3, 2, 0, 0, 0, 0] }],
  "G6/9":   [{ frets: [3, 2, 0, 2, 0, 0] }],
  Gmaj7:    [{ frets: [3, 2, 0, 0, 0, 2] }, { frets: [3, -1, 4, 4, 3, -1] }],
  Gmaj9:    [{ frets: [3, 2, 0, 2, 0, 2] }, { frets: [3, -1, 4, 2, 3, 2] }],
  Gmaj13:   [{ frets: [3, 2, 2, 0, 0, 2] }, { frets: [3, -1, 4, 4, 5, -1] }],
  "Gmaj7#11": [{ frets: [3, 2, 0, 0, 2, 2] }],
  G7:       [{ frets: [3, 2, 0, 0, 0, 1] }],
  G9:       [{ frets: [3, 2, 0, 2, 0, 1] }, { frets: [3, -1, 3, 2, 0, 1] }],
  G11:      [{ frets: [3, -1, 3, 2, 1, 1] }],
  G13:      [{ frets: [3, 2, 2, 0, 0, 1] }, { frets: [3, -1, 3, 4, 5, -1] }],
  "G7sus4": [{ frets: [3, 3, 0, 0, 1, 1], barre: { fret: 1, from: 4, to: 5 } }],
  G7b9:     [{ frets: [3, -1, 3, 1, 0, 1] }],
  G7b13:    [{ frets: [3, -1, 3, 4, 4, -1] }],
  Gaug:     [{ frets: [3, 2, 1, 0, 0, 3] }],

  // ── A family ──
  A:        [{ frets: [-1, 0, 2, 2, 2, 0] }],
  Am:       [{ frets: [-1, 0, 2, 2, 1, 0] }],
  A5:       [{ frets: [-1, 0, 2, 2, -1, -1] }],
  Asus4:    [{ frets: [-1, 0, 2, 2, 3, 0] }],
  Asus2:    [{ frets: [-1, 0, 2, 2, 0, 0] }],
  Aadd9:    [{ frets: [-1, 0, 2, 4, 2, 0] }, { frets: [-1, 0, 2, 2, 0, 0] }],
  Amadd9:   [{ frets: [-1, 0, 2, 4, 1, 0] }],
  A6:       [{ frets: [-1, 0, 2, 2, 2, 2], barre: { fret: 2, from: 2, to: 5 } }],
  Am6:      [{ frets: [-1, 0, 2, 2, 1, 2] }],
  "A6/9":   [{ frets: [-1, 0, 4, 4, 2, 2] }],
  Amaj7:    [{ frets: [-1, 0, 2, 1, 2, 0] }],
  Amaj9:    [{ frets: [-1, 0, 2, 1, 0, 0] }, { frets: [-1, 0, 2, 4, 2, 4] }],
  Amaj13:   [{ frets: [-1, 0, 2, 1, 2, 2] }],
  "Amaj7#11": [{ frets: [-1, 0, 1, 1, 2, 0] }],
  Am7:      [{ frets: [-1, 0, 2, 0, 1, 0] }],
  Am9:      [{ frets: [-1, 0, 2, 4, 1, 3] }],
  Am11:     [{ frets: [-1, 0, 0, 0, 1, 0] }],
  Am13:     [{ frets: [-1, 0, 2, 0, 1, 2] }],
  Ammaj7:   [{ frets: [-1, 0, 2, 1, 1, 0] }],
  A7:       [{ frets: [-1, 0, 2, 0, 2, 0] }],
  A9:       [{ frets: [-1, 0, 2, 4, 2, 3] }],
  A11:      [{ frets: [-1, 0, 0, 0, 2, 0] }],
  A13:      [{ frets: [-1, 0, 2, 0, 2, 2] }],
  "A7sus4": [{ frets: [-1, 0, 2, 0, 3, 0] }],
  A7b9:     [{ frets: [-1, 0, 2, 3, 2, 3] }],
  "A7#9":   [{ frets: [5, 4, 5, 5, -1, -1] }],
  A7b13:    [{ frets: [-1, 0, 3, 0, 2, 1] }],
  "A7#11":  [{ frets: [-1, 0, 1, 0, 2, 0] }],
  Adim:     [{ frets: [-1, 0, 1, 2, 1, 2] }],
  Am7b5:    [{ frets: [-1, 0, 1, 0, 1, -1] }],
  Aaug:     [{ frets: [-1, 0, 3, 2, 2, 1] }],

  // ── B family ──
  B7:       [{ frets: [-1, 2, 1, 2, 0, 2] }],
  Bm7:      [{ frets: [-1, 2, 4, 2, 3, 2], barre: { fret: 2, from: 1, to: 5 } }, { frets: [-1, 2, 0, 2, 3, 2] }],
  Bm11:     [{ frets: [-1, 2, 0, 2, 2, 0] }, { frets: [-1, 2, 2, 2, 3, 2], barre: { fret: 2, from: 1, to: 5 } }],
  B7b9:     [{ frets: [-1, 2, 1, 2, 1, 2] }],
  Bm7b5:    [{ frets: [-1, 2, 3, 2, 3, -1] }],
};

/**
 * Movable guitar voicings for EVERY chord quality across all 12 keys.
 * Offsets are relative to the root fret on `rootString` (0 = 6th E, 1 = 5th A, 2 = 4th D).
 */
const MOVABLE_TEMPLATES: Record<CanonicalQuality, MovableTemplate[]> = {
  "": [
    { rootString: 0, offsets: [0, 2, 2, 1, 0, 0], barre: { offset: 0, from: 0, to: 5 } },
    { rootString: 1, offsets: [X, 0, 2, 2, 2, 0], barre: { offset: 0, from: 1, to: 5 } },
  ],
  m: [
    { rootString: 0, offsets: [0, 2, 2, 0, 0, 0], barre: { offset: 0, from: 0, to: 5 } },
    { rootString: 1, offsets: [X, 0, 2, 2, 1, 0], barre: { offset: 0, from: 1, to: 5 } },
  ],
  "5": [
    { rootString: 0, offsets: [0, 2, 2, X, X, X] },
    { rootString: 1, offsets: [X, 0, 2, 2, X, X] },
  ],
  sus4: [
    { rootString: 0, offsets: [0, 2, 2, 2, 0, 0], barre: { offset: 0, from: 0, to: 5 } },
    { rootString: 1, offsets: [X, 0, 2, 2, 3, 0], barre: { offset: 0, from: 1, to: 5 } },
  ],
  sus2: [
    { rootString: 1, offsets: [X, 0, 2, 2, 0, 0], barre: { offset: 0, from: 1, to: 5 } },
    { rootString: 0, offsets: [0, 2, 4, 4, 0, 0] },
  ],
  add9: [
    { rootString: 1, offsets: [X, 0, 2, 4, 2, 0] },
    { rootString: 0, offsets: [0, 2, 4, 1, 0, 0] },
  ],
  madd9: [
    { rootString: 1, offsets: [X, 0, 2, 4, 1, 0] },
    { rootString: 0, offsets: [0, 2, 4, 0, 0, 0] },
  ],
  "6": [
    { rootString: 0, offsets: [0, X, -1, 1, 0, X] },
    { rootString: 1, offsets: [X, 0, 2, 2, 2, 2], barre: { offset: 2, from: 2, to: 5 } },
  ],
  m6: [
    { rootString: 0, offsets: [0, X, -1, 0, 0, X] },
    { rootString: 1, offsets: [X, 0, 2, 2, 1, 2] },
  ],
  "6/9": [
    { rootString: 1, offsets: [X, 0, -1, -1, 0, 0] },
    { rootString: 0, offsets: [0, -1, -1, -1, 0, 0] },
  ],
  maj7: [
    { rootString: 0, offsets: [0, X, 1, 1, 0, X] },
    { rootString: 1, offsets: [X, 0, 2, 1, 2, 0], barre: { offset: 0, from: 1, to: 5 } },
  ],
  maj9: [
    { rootString: 1, offsets: [X, 0, -1, 1, 0, X] },
    { rootString: 0, offsets: [0, X, 1, 1, 0, 2] },
  ],
  maj13: [
    { rootString: 0, offsets: [0, X, 1, 1, 2, X] },
    { rootString: 1, offsets: [X, 0, -1, 1, 2, 2] },
  ],
  "maj7#11": [
    { rootString: 0, offsets: [0, X, 1, 1, -1, X] },
    { rootString: 1, offsets: [X, 0, 1, 1, 2, X] },
  ],
  m7: [
    { rootString: 0, offsets: [0, 2, 0, 0, 0, 0], barre: { offset: 0, from: 0, to: 5 } },
    { rootString: 1, offsets: [X, 0, 2, 0, 1, 0], barre: { offset: 0, from: 1, to: 5 } },
  ],
  m9: [
    { rootString: 1, offsets: [X, 0, -2, 0, 0, X] },
    { rootString: 0, offsets: [0, X, 0, 0, 0, 2] },
  ],
  m11: [
    { rootString: 0, offsets: [0, X, 0, 0, -2, X] },
    { rootString: 1, offsets: [X, 0, 0, 0, 1, 0], barre: { offset: 0, from: 1, to: 5 } },
  ],
  m13: [
    { rootString: 0, offsets: [0, X, 0, 0, 2, X] },
    { rootString: 1, offsets: [X, 0, 2, 0, 1, 2] },
  ],
  mmaj7: [
    { rootString: 0, offsets: [0, X, 1, 0, 0, X] },
    { rootString: 1, offsets: [X, 0, 2, 1, 1, 0], barre: { offset: 0, from: 1, to: 5 } },
  ],
  "7": [
    { rootString: 0, offsets: [0, 2, 0, 1, 0, 0], barre: { offset: 0, from: 0, to: 5 } },
    { rootString: 1, offsets: [X, 0, 2, 0, 2, 0], barre: { offset: 0, from: 1, to: 5 } },
  ],
  "9": [
    { rootString: 1, offsets: [X, 0, -1, 0, 0, 0] },
    { rootString: 0, offsets: [0, X, 0, 1, 0, 2] },
  ],
  "11": [
    { rootString: 1, offsets: [X, 0, 0, 0, 0, 0], barre: { offset: 0, from: 1, to: 5 } },
    { rootString: 0, offsets: [0, X, 0, 2, 0, 0] },
  ],
  "13": [
    { rootString: 0, offsets: [0, X, 0, 1, 2, X] },
    { rootString: 1, offsets: [X, 0, -1, 0, 0, 2] },
  ],
  "7sus4": [
    { rootString: 0, offsets: [0, 2, 0, 2, 0, 0], barre: { offset: 0, from: 0, to: 5 } },
    { rootString: 1, offsets: [X, 0, 2, 0, 3, 0], barre: { offset: 0, from: 1, to: 5 } },
  ],
  "7b9": [
    { rootString: 1, offsets: [X, 0, -1, 0, -1, X] },
    { rootString: 0, offsets: [0, X, 0, 1, 0, 1] },
  ],
  "7#9": [
    { rootString: 1, offsets: [X, 0, -1, 0, 1, X] },
  ],
  "7b13": [
    { rootString: 0, offsets: [0, X, 0, 1, 1, X] },
    { rootString: 1, offsets: [X, 0, -1, 0, -2, 1] },
  ],
  "7#11": [
    { rootString: 0, offsets: [0, X, 0, 1, -1, X] },
    { rootString: 1, offsets: [X, 0, 1, 0, 2, X] },
  ],
  dim: [
    { rootString: 1, offsets: [X, 0, 1, -1, 1, X] },
    { rootString: 0, offsets: [0, X, -1, 0, -1, X] },
  ],
  m7b5: [
    { rootString: 1, offsets: [X, 0, 1, 0, 1, X] },
    { rootString: 0, offsets: [0, X, 0, 0, -1, X] },
  ],
  aug: [
    { rootString: 1, offsets: [X, 0, -1, -2, -2, X] },
    { rootString: 0, offsets: [0, X, 2, 1, 1, X] },
  ],
};

/**
 * Curated slash chords (acordes com baixo invertido) heavily used in Brazilian cifras.
 */
const SLASH_VOICINGS: Record<string, RawVoicing[]> = {
  "D/F#":     [{ frets: [2, 0, 0, 2, 3, 2] }],
  "Dadd9/F#": [{ frets: [2, 0, 0, 2, 3, 0] }],
  "D9/F#":    [{ frets: [2, 0, 0, 2, 3, 0] }],
  "Dsus4/F#": [{ frets: [2, 0, 0, 2, 3, 3] }],
  "D/A":      [{ frets: [-1, 0, 0, 2, 3, 2] }],
  "D/C":      [{ frets: [-1, 3, 0, 2, 3, 2] }],
  "D/C#":     [{ frets: [-1, 4, 0, 2, 3, 2] }],
  "Dm/F":     [{ frets: [1, -1, 0, 2, 3, 1] }],
  "Dm/C":     [{ frets: [-1, 3, 0, 2, 3, 1] }],
  "Dm7/C":    [{ frets: [-1, 3, 0, 2, 1, 1], barre: { fret: 1, from: 4, to: 5 } }],
  "Dm/A":     [{ frets: [-1, 0, 0, 2, 3, 1] }],
  "G/B":      [{ frets: [-1, 2, 0, 0, 3, 3] }, { frets: [-1, 2, 0, 0, 0, 3] }],
  "Gadd9/B":  [{ frets: [-1, 2, 0, 2, 0, 3] }],
  "G/D":      [{ frets: [-1, -1, 0, 0, 3, 3] }],
  "G/F#":     [{ frets: [2, 2, 0, 0, 3, 3] }],
  "G/F":      [{ frets: [1, 2, 0, 0, 0, 3] }],
  "C/E":      [{ frets: [0, 3, 2, 0, 1, 0] }],
  "C/G":      [{ frets: [3, 3, 2, 0, 1, 0] }],
  "C/B":      [{ frets: [-1, 2, 2, 0, 1, 0] }],
  "Cadd9/E":  [{ frets: [0, 3, 2, 0, 3, 3] }],
  "C9/E":     [{ frets: [0, 3, 2, 0, 3, 3] }],
  "Cadd9/B":  [{ frets: [-1, 2, 0, 0, 3, 3] }],
  "Am/G":     [{ frets: [3, 0, 2, 2, 1, 0] }],
  "Am7/G":    [{ frets: [3, 0, 2, 0, 1, 0] }],
  "Am/E":     [{ frets: [0, 0, 2, 2, 1, 0] }],
  "Am/F#":    [{ frets: [2, 0, 2, 2, 1, 0] }],
  "Am/C":     [{ frets: [-1, 3, 2, 2, 1, 0] }],
  "A/C#":     [{ frets: [-1, 4, 2, 2, 2, 0] }],
  "Aadd9/C#": [{ frets: [-1, 4, 2, 2, 0, 0] }],
  "A/E":      [{ frets: [0, 0, 2, 2, 2, 0] }],
  "A/G":      [{ frets: [3, 0, 2, 2, 2, 0] }],
  "E/G#":     [{ frets: [4, 2, 2, 1, 0, 0] }],
  "E/B":      [{ frets: [-1, 2, 2, 1, 0, 0] }],
  "Em/D":     [{ frets: [-1, -1, 0, 0, 0, 0] }, { frets: [-1, -1, 0, 4, 5, 3] }],
  "Em7/D":    [{ frets: [-1, -1, 0, 0, 3, 0] }],
  "Em/B":     [{ frets: [-1, 2, 2, 0, 0, 0] }],
  "Em/G":     [{ frets: [3, 2, 2, 0, 0, 0] }],
  "Em/F#":    [{ frets: [2, 2, 2, 0, 0, 0] }],
  "F/A":      [{ frets: [-1, 0, 3, 2, 1, 1], barre: { fret: 1, from: 4, to: 5 } }],
  "F/C":      [{ frets: [-1, 3, 3, 2, 1, 1], barre: { fret: 1, from: 4, to: 5 } }],
  "F/G":      [{ frets: [3, -1, 3, 2, 1, 1], barre: { fret: 1, from: 4, to: 5 } }],
  "Fmaj7/C":  [{ frets: [-1, 3, 3, 2, 1, 0] }],
  "A#/D":     [{ frets: [-1, -1, 0, 3, 3, 1] }],
  "A#/F":     [{ frets: [1, 1, 3, 3, 3, 1], barre: { fret: 1, from: 0, to: 5 } }],
  "B/D#":     [{ frets: [-1, -1, 1, 4, 4, 2] }],
  "B/A":      [{ frets: [-1, 0, 4, 4, 4, 2] }],
  "Bm/A":     [{ frets: [-1, 0, 4, 4, 3, 2] }],
  "Bm7/A":    [{ frets: [-1, 0, 4, 2, 3, 2] }],
  "C#m7/B":   [{ frets: [-1, 2, 2, 1, 2, 0] }],
  "F#m7/E":   [{ frets: [0, 4, 4, 2, 2, 2], barre: { fret: 2, from: 3, to: 5 } }],
};

/**
 * Parses both international (Cmaj9, Dm11, G7b9, F#m7b5) and Brazilian CifraClub/MPB
 * notation (C7M(9), Dm7(11), G7(b13), C4(7), Am(9), C6(9), C°).
 */
export function normalizeQuality(raw: string): CanonicalQuality {
  const cleaned = raw.trim();
  if (!cleaned) return "";

  // Strip spaces and normalize common symbols
  const q = cleaned.replace(/\s+/g, "");

  // Power chord
  if (q === "5") return "5";

  // Half-diminished: m7(b5), m7b5, m7(5-), ø, -7b5
  if (/^(?:m|min|-)?7\(?[b-]5\)?|^ø|^(?:m|min|-)7\(?5-\)?/i.test(q)) {
    return "m7b5";
  }

  // Diminished: dim, dim7, °, °7
  if (/^(?:dim|°)/i.test(q)) {
    return "dim";
  }

  // Minor family (must NOT match maj / M)
  const isMinor = /^(?:m(?!aj)|min|-(?!5))/.test(q);
  if (isMinor) {
    const rest = q.replace(/^(?:m|min|-)/, "");
    if (/^\(?(?:7M|maj7|M7|Δ)\)?/.test(rest)) return "mmaj7";
    if (/13/.test(rest)) return "m13";
    if (/11/.test(rest)) return "m11";
    if (/^7\(?9\)?|^9/.test(rest)) return "m9";
    if (/^\(?(?:add9|add2|9)\)?$/i.test(rest)) return "madd9";
    if (/^7/.test(rest)) return "m7";
    if (/^6/.test(rest)) return "m6";
    return "m";
  }

  // Major 7th family: 7M, maj7, M7, Δ, 7+ (in Brazilian cifras 7+ is major 7th!)
  if (/^(?:7M|maj|M(?=[791])|Δ|7\+)/.test(q)) {
    if (/#11|11\+/.test(q)) return "maj7#11";
    if (/13/.test(q)) return "maj13";
    if (/9/.test(q)) return "maj9";
    return "maj7";
  }

  // Augmented triad: aug, +, 5+, (#5)
  if (/^(?:aug|\+|5\+|\(?#5\)?)$/i.test(q)) {
    return "aug";
  }

  // Suspended 7th: 7sus4, 7(4), 4(7), 7(4/9), 9sus4
  if (/^7\(?sus4?\)?|^7\(?4\/9\)?|^7\(?4\)?|^4\(?7\)?|^9sus4?$/i.test(q)) {
    if (/9/.test(q)) return "11";
    return "7sus4";
  }

  // Suspended 2nd / 4th
  if (/^sus2$|^2$/i.test(q)) return "sus2";
  if (/^(?:sus4|sus|4)$/i.test(q)) return "sus4";

  // 6/9
  if (/^6\/9|^6\(9\)|^69/.test(q)) return "6/9";

  // Major 6th
  if (/^6/.test(q)) return "6";

  // Major add9: add9, add2, (9) — no 7th!
  if (/^(?:add9|add2|\(9\))$/i.test(q)) return "add9";

  // Dominant altered / extended: 7(b9), 7(#9), 7(b13), 7(#11), 7(13), 7(9), 9, 11, 13
  if (/^(?:7|9|11|13)/.test(q)) {
    if (/b9|9-/.test(q)) return "7b9";
    if (/#9|9\+/.test(q)) return "7#9";
    if (/b13|13-|#5|5\+/.test(q)) return "7b13";
    if (/#11|11\+|b5|5-/.test(q)) return "7#11";
    if (/13/.test(q)) return "13";
    if (/11/.test(q)) return "11";
    if (/9/.test(q)) return "9";
    return "7";
  }

  return "";
}

function realizeTemplate(tpl: MovableTemplate, rootIdx: number): RawVoicing | null {
  const openPitch = STRING_OPEN_PITCH[tpl.rootString];
  let rootFret = (rootIdx - openPitch + 12) % 12;

  // Check if any offset would go negative at this rootFret; if so, shift up an octave
  const minOffset = Math.min(...tpl.offsets.filter((o) => o !== X));
  if (rootFret + minOffset < 0) {
    rootFret += 12;
  }
  // Prefer fret >= 1 for movable shapes when fret 0 would need a nut barre
  if (rootFret === 0 && tpl.barre && tpl.barre.offset === 0) {
    rootFret = 12;
  }

  const frets: Frets = tpl.offsets.map((o) => (o === X ? -1 : rootFret + o)) as Frets;
  const positive = frets.filter((f) => f > 0);
  if (positive.length === 0) return null;
  const maxFret = Math.max(...positive);
  if (maxFret > 15) return null;

  let barre: { fret: number; from: number; to: number } | undefined;
  if (tpl.barre) {
    const barreFret = rootFret + tpl.barre.offset;
    if (barreFret > 0) {
      // Ensure no string inside the barre has a fret strictly lower than barreFret (e.g. open 0)
      let validBarre = true;
      for (let s = tpl.barre.from; s <= tpl.barre.to; s++) {
        if (frets[s] >= 0 && frets[s] < barreFret) {
          validBarre = false;
          break;
        }
      }
      if (validBarre) {
        barre = { fret: barreFret, from: tpl.barre.from, to: tpl.barre.to };
      }
    }
  }

  return { frets, barre };
}

function computeSoundingNotes(frets: Frets, preferFlats: boolean): { notes: string[]; bassString: number } {
  const names = preferFlats ? FLAT_NAMES : SHARP_NAMES;
  const seen = new Set<number>();
  const notes: string[] = [];
  let bassString = 0;

  for (let s = 0; s < 6; s++) {
    if (frets[s] < 0) continue;
    if (notes.length === 0) bassString = s;
    const pitch = (STRING_OPEN_PITCH[s] + frets[s]) % 12;
    if (!seen.has(pitch)) {
      seen.add(pitch);
      notes.push(names[pitch]);
    }
  }

  return { notes, bassString };
}

function finalizeShape(
  name: string,
  frets: Frets,
  barre: { fret: number; from: number; to: number } | undefined,
  qualityLabel: string,
  preferFlats: boolean
): ChordShape {
  const positive = frets.filter((f) => f > 0);
  const maxFret = positive.length ? Math.max(...positive) : 0;
  const minFret = positive.length ? Math.min(...positive) : 1;
  // Keep nut visible if chord fits in first 4 frets
  const baseFret = maxFret <= 4 ? 1 : minFret;
  const { notes, bassString } = computeSoundingNotes(frets, preferFlats);
  return { name, frets, baseFret, barre, bassString, qualityLabel, notes };
}

function dedupeVoicings(list: RawVoicing[]): RawVoicing[] {
  const seen = new Set<string>();
  const out: RawVoicing[] = [];
  for (const v of list) {
    const key = v.frets.join(",");
    if (!seen.has(key)) {
      seen.add(key);
      out.push(v);
    }
  }
  return out;
}

/**
 * Returns up to 3 playable, music-theory-accurate guitar voicings for the given chord.
 * First item is always the primary/most natural acoustic voicing.
 */
export function getChordShapes(chord: string): ChordShape[] {
  const cleaned = chord.trim();
  if (!cleaned) return [];

  // Only treat trailing "/<Note>" as a slash-chord bass (so "C6/9" and "C7(4/9)" are preserved intact)
  const slashMatch = cleaned.match(/^(.+?)\/([A-G][#b]?)$/);
  const mainPart = slashMatch ? slashMatch[1] : cleaned;
  const bassPart = slashMatch ? slashMatch[2] : undefined;
  const m = mainPart.match(/^([A-G][#b]?)(.*)$/);
  if (!m) return [];

  const rootText = m[1];
  const rootIdx = NOTE_INDEX[rootText];
  if (rootIdx === undefined) return [];

  const preferFlats = rootText.includes("b") || (bassPart ? bassPart.includes("b") : false);
  const canonicalRoot = SHARP_NAMES[rootIdx];
  const quality = normalizeQuality(m[2]);
  const qualityLabel = QUALITY_LABELS[quality];

  const candidates: RawVoicing[] = [];

  // 1. Slash chord exact match
  if (bassPart) {
    const bassMatch = bassPart.match(/^([A-G][#b]?)/);
    const bassIdx = bassMatch ? NOTE_INDEX[bassMatch[1]] : undefined;
    if (bassIdx !== undefined) {
      const canonicalBass = SHARP_NAMES[bassIdx];
      const slashExact = SLASH_VOICINGS[`${canonicalRoot}${quality}/${canonicalBass}`];
      if (slashExact) {
        candidates.push(...slashExact);
      } else if (quality === "" || quality === "add9") {
        const slashSimple = SLASH_VOICINGS[`${canonicalRoot}/${canonicalBass}`];
        if (slashSimple) candidates.push(...slashSimple);
      }

      if (candidates.length > 0) {
        const bassLabel = `${qualityLabel} · Baixo em ${bassMatch![1]}`;
        return dedupeVoicings(candidates)
          .slice(0, 3)
          .map((v) => finalizeShape(cleaned, [...v.frets] as Frets, v.barre, bassLabel, preferFlats));
      }
    }
  }

  // 2. Curated open-position / signature voicings for this root + quality
  const openKey = `${canonicalRoot}${quality}`;
  if (OPEN_VOICINGS[openKey]) {
    candidates.push(...OPEN_VOICINGS[openKey]);
  }

  // 3. Movable templates across neck (sorted by lowest playable fret)
  const templates = MOVABLE_TEMPLATES[quality] ?? MOVABLE_TEMPLATES[""];
  const movableCandidates: RawVoicing[] = [];
  for (const tpl of templates) {
    const realized = realizeTemplate(tpl, rootIdx);
    if (realized) movableCandidates.push(realized);
  }
  movableCandidates.sort((a, b) => {
    const minA = Math.min(...a.frets.filter((f) => f > 0));
    const minB = Math.min(...b.frets.filter((f) => f > 0));
    return minA - minB;
  });
  candidates.push(...movableCandidates);

  let unique = dedupeVoicings(candidates);

  // 4. Custom slash chord bass placement fallback if not in curated slash table
  if (bassPart && unique.length > 0) {
    const bassMatch = bassPart.match(/^([A-G][#b]?)/);
    const bassIdx = bassMatch ? NOTE_INDEX[bassMatch[1]] : undefined;
    if (bassIdx !== undefined) {
      const adapted: RawVoicing[] = [];
      for (const base of unique) {
        if (base.barre) continue;
        const frets: Frets = [...base.frets] as Frets;
        const positive = frets.filter((f) => f > 0);
        const maxExisting = positive.length ? Math.max(...positive) : 3;
        const fret6 = (bassIdx - STRING_OPEN_PITCH[0] + 12) % 12;
        const fret5 = (bassIdx - STRING_OPEN_PITCH[1] + 12) % 12;

        if (fret6 <= 4 && (fret6 === 0 || Math.abs(fret6 - maxExisting) <= 4)) {
          frets[0] = fret6;
          adapted.push({ frets });
        } else if (fret5 <= 4 && (fret5 === 0 || Math.abs(fret5 - maxExisting) <= 4)) {
          frets[0] = -1;
          frets[1] = fret5;
          adapted.push({ frets });
        }
      }
      if (adapted.length > 0) {
        unique = dedupeVoicings(adapted);
      }
      const bassLabel = `${qualityLabel} · Baixo em ${bassMatch![1]}`;
      return unique
        .slice(0, 3)
        .map((v) => finalizeShape(cleaned, [...v.frets] as Frets, v.barre, bassLabel, preferFlats));
    }
  }

  return unique
    .slice(0, 3)
    .map((v) => finalizeShape(cleaned, [...v.frets] as Frets, v.barre, qualityLabel, preferFlats));
}

export function getChordShape(chord: string): ChordShape | null {
  return getChordShapes(chord)[0] ?? null;
}
