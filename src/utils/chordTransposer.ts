// Chromatic scales
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

// Map to get semitone values (0-11)
const NOTE_TO_SEMITONE: { [key: string]: number } = {
  'C': 0, 'C#': 1, 'Db': 1,
  'D': 2, 'D#': 3, 'Eb': 3,
  'E': 4,
  'F': 5, 'F#': 6, 'Gb': 6,
  'G': 7, 'G#': 8, 'Ab': 8,
  'A': 9, 'A#': 10, 'Bb': 10,
  'B': 11
};

/**
 * Robust chord regex supporting CifraClub and Brazilian liturgical notation:
 * - Roots: A-G with # or b accidentals
 * - Qualities: m, M, maj, min, dim, aug, sus, sus2, sus4, º, °, +, ø
 * - Extensions: 2, 4, 5, 6, 7, 7M, 9, 11, 13, add2, add4, add9, add11
 * - Slash extensions: /9, /11, /13, 6/9
 * - Altered tones: b5, #5, 5-, 5+, b9, #9, 9-, 9+, #11, 11+, b13, 13-
 * - Parenthesised modifiers (one or more): (11), (9), (b5), (4/9), (9/13), (add9)
 * - Inverted bass note: /A, /F#, /G#, /Bb
 */
const CHORD_REGEX =
  /^\(?[A-G](?:#|b)?(?:(?:maj|min|aug|dim|sus|add)(?:\d{1,2})?|[mMº°ø\+])?(?:\d{1,2}(?:M|\+|-)?)*(?:\/\d{1,2})*(?:(?:b|#|\+|-)(?:5|9|11|13)|\d{1,2}(?:b|#|\+|-))*(?:\([A-Za-z0-9#b+\-\/,\s]{1,12}\))*(?:\/[A-G](?:#|b)?)?\)?$/;

/** Repeat tokens commonly placed on chord lines in CifraClub, e.g. (2x), 3x, (bis) */
const REPEAT_TOKEN_RE = /^\(?(?:\d{1,2}x|bis)\)?$/i;

/** Section labels that can prefix a chord line on the same line, e.g. [Intro] D E F#m */
const CHORD_LINE_PREFIX_RE = /^(?:intro(?:du[cç][aã]o)?|final|solo|instrumental|interl[uú]dio|passagem|ponte|base|riff|dedilhado)$/i;

/** Tokens that are structural separators and do not count as chords or invalid words. */
const STRUCTURAL_RE = /^[|:\-\[\]()+\/]+$/;

/**
 * Sanitizes raw text extracted from a PDF or web page, removing common formatting artefacts
 * like stray dollar signs, backslashes, and non-printable characters that corrupt chord names.
 */
export function sanitizePdfText(text: string): string {
  if (!text) return '';
  return (
    text
      .replace(/[\u200B-\u200D\uFEFF\u2060]/g, '')
      .replace(/\$/g, '')
      .replace(/\\(#|b|[A-Za-z])/g, '$1')
      .replace(/\\/g, '')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/[\u00A0\u202F\u2009]/g, ' ')
  );
}

export const sanitizeSongText = sanitizePdfText;

/**
 * Unwraps outer grouping parentheses or trailing punctuation around a candidate chord token
 * while keeping internal modifier parentheses like F#m7(11).
 */
function unwrapChordCandidate(token: string): string {
  let tok = token.replace(/[\u200B-\u200D\uFEFF\u2060]/g, '').trim();
  // Remove leading '(' or '[' and trailing ',', ';', ':', ']'
  while (tok.startsWith('(') || tok.startsWith('[')) {
    tok = tok.slice(1);
  }
  tok = tok.replace(/[,;:\]]+$/g, '');
  while (
    tok.endsWith(')') &&
    (tok.match(/\)/g)?.length ?? 0) > (tok.match(/\(/g)?.length ?? 0)
  ) {
    tok = tok.slice(0, -1);
  }
  return tok;
}

/**
 * Checks if a token is strictly an actual musical chord (not just a structural separator or repeat).
 * Supports hyphenated chord groups like "(E-B/D#" or "E-B/D#".
 */
export function isStrictChordToken(token: string): boolean {
  const clean = token.replace(/[\u200B-\u200D\uFEFF\u2060]/g, '').trim();
  if (!clean || STRUCTURAL_RE.test(clean) || REPEAT_TOKEN_RE.test(clean)) return false;

  const unwrapped = unwrapChordCandidate(clean);
  if (!unwrapped) return false;
  if (CHORD_REGEX.test(clean) || CHORD_REGEX.test(unwrapped)) return true;

  // Support hyphen-glued chords like "(E-B/D#" or "A9-Asus4-A"
  if (unwrapped.includes('-')) {
    const subParts = unwrapped.split('-').map(unwrapChordCandidate).filter(Boolean);
    if (subParts.length >= 2 && subParts.every((sp) => CHORD_REGEX.test(sp))) {
      return true;
    }
  }

  return false;
}

/**
 * Checks if a single string token is a valid chord or structural chord-line token.
 */
export function isChordToken(token: string): boolean {
  const clean = token.replace(/[\u200B-\u200D\uFEFF\u2060]/g, '').trim();
  if (!clean) return false;
  if (STRUCTURAL_RE.test(clean) || REPEAT_TOKEN_RE.test(clean)) return true;
  return isStrictChordToken(clean);
}

/**
 * Replaces parenthesized commentary words (e.g. "(Cm Gm D7 Gm para voltar)" -> "Cm Gm D7 Gm ")
 * so musical notes inside parentheses are preserved as chords while Portuguese instructions
 * inside parentheses do not disqualify the chord line.
 */
function stripParentheticalNotesForCheck(line: string): string {
  return line.replace(/\(([^()]{1,80})\)/g, (fullMatch, inner: string) => {
    // If the entire parenthetical is already a chord modifier like "(11)", "(b5)", "(4/9)", "(9)"
    if (/^[A-Za-z0-9#b+\-\/,\s]{1,12}$/.test(inner) && /\d/.test(inner) && !/[a-z]{4,}/i.test(inner)) {
      return fullMatch;
    }
    // Keep tokens inside the parentheses that are chords or structural, drop explanatory words ("para", "voltar", "terminar", "vezes", etc.)
    const kept = inner
      .replace(/[|\-–—:.,]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .filter((tok) => {
        const u = unwrapChordCandidate(tok);
        return CHORD_REGEX.test(u) || REPEAT_TOKEN_RE.test(u);
      });
    return ' ' + kept.join(' ') + ' ';
  });
}

/**
 * Checks if a line (or column slice) is a chord line.
 */
export function isChordLine(line: string): boolean {
  const trimmed = line?.replace(/[\u200B-\u200D\uFEFF\u2060]/g, '').trim();
  if (!trimmed) return false;

  // Reject ASCII guitar tablature lines like "E|---0---|" or "D|-----------|"
  if (/^[A-Ga-g][#b]?\|[-0-9hHpPbBrRsS/\\~xX()\s|]+$/.test(trimmed)) {
    return false;
  }

  // Pure section header like [Primeira Parte] or [Refrão] (with nothing after `]`) is a header, not a chord line
  if (trimmed.startsWith('[') && trimmed.endsWith(']') && !trimmed.slice(1, -1).includes('[')) {
    const inside = trimmed.slice(1, -1).trim();
    const insideTokens = inside.split(/\s+/).filter(Boolean);
    const allChordsInside = insideTokens.length > 0 && insideTokens.every((t) => CHORD_REGEX.test(t));
    if (!allChordsInside) return false;
  }

  // Strip explanatory words inside parentheses (e.g. "(Cm Gm para voltar)") while keeping chords inside them
  const normalized = stripParentheticalNotesForCheck(trimmed);

  // Replace structural separators (brackets, pipes, dashes, colons, dots) with spaces
  const stripped = normalized.replace(/[\s|\-–—:.,\[\]]+/g, ' ').trim();
  if (!stripped) return false;

  const rawTokens = stripped.split(/\s+/).filter(Boolean);
  if (rawTokens.length === 0) return false;

  // Check if the line starts with a known chord-line prefix (e.g. "Intro", "Final", "Solo")
  const firstToken = rawTokens[0].replace(/^[()]+|[()]+$/g, '');
  const hasPrefix = CHORD_LINE_PREFIX_RE.test(firstToken);

  const candidateTokens = hasPrefix ? rawTokens.slice(1) : rawTokens;

  if (hasPrefix && candidateTokens.length === 0) return true;

  let validChordCount = 0;

  for (const raw of candidateTokens) {
    if (STRUCTURAL_RE.test(raw) || REPEAT_TOKEN_RE.test(raw)) {
      continue;
    }
    const tok = unwrapChordCandidate(raw);
    if (!tok || REPEAT_TOKEN_RE.test(tok)) continue;

    if (CHORD_REGEX.test(tok)) {
      validChordCount++;
    } else {
      return false;
    }
  }

  return validChordCount > 0;
}

/**
 * Splits a wide line into horizontal segments separated by large whitespace gaps (6+ spaces).
 * Used to detect and render side-by-side 2-column lines where one side has lyrics and the other has chords!
 */
export interface LineSegment {
  text: string;
  leadingSpaces: string;
  isChords: boolean;
}

export function splitMixedColumnSegments(line: string): { isMixed: boolean; segments: LineSegment[] } {
  const clean = line.replace(/[\u200B-\u200D\uFEFF\u2060]/g, '');
  if (!clean.trim() || isChordLine(clean)) {
    return { isMixed: false, segments: [] };
  }

  // Split into chunks separated by at least 6 spaces
  const parts: { leadingSpaces: string; text: string }[] = [];
  const regex = /(\s{6,})|(\S+(?:\s{1,5}\S+)*)/g;
  let pendingSpaces = '';
  let match: RegExpExecArray | null;

  // Capture initial leading spaces (< 6 spaces) if any
  const leadingMatch = clean.match(/^(\s+)/);
  let startIdx = 0;
  if (leadingMatch) {
    pendingSpaces = leadingMatch[1];
    startIdx = leadingMatch[1].length;
  }

  regex.lastIndex = startIdx;
  while ((match = regex.exec(clean)) !== null) {
    if (match[1]) {
      pendingSpaces += match[1];
    } else if (match[2]) {
      parts.push({ leadingSpaces: pendingSpaces, text: match[2] });
      pendingSpaces = '';
    }
  }

  if (parts.length < 2) {
    return { isMixed: false, segments: [] };
  }

  const segments: LineSegment[] = parts.map((p) => ({
    leadingSpaces: p.leadingSpaces,
    text: p.text,
    isChords: isChordLine(p.text),
  }));

  const hasChordSeg = segments.some((s) => s.isChords);
  const hasLyricSeg = segments.some((s) => !s.isChords);

  return {
    isMixed: hasChordSeg && hasLyricSeg,
    segments,
  };
}

/**
 * Detects whether a song text is formatted in 2 side-by-side columns (common in desktop PDF songbooks).
 * Returns the column split index if detected, or null if single-column.
 */
export function detectTwoColumnSplitIndex(content: string): number | null {
  if (!content) return null;
  const lines = sanitizePdfText(content).split('\n');
  const wideLines = lines.filter((l) => l.trimEnd().length >= 54);
  if (wideLines.length < 5) return null;

  // Test candidate column split positions between char 30 and 68
  let bestCol: number | null = null;
  let bestScore = -Infinity;

  for (let col = 30; col <= 68; col++) {
    let validGapLines = 0;
    let midWordBreaks = 0;
    let bothSidesPopulated = 0;

    for (const raw of lines) {
      const line = raw.trimEnd();
      if (line.length <= col + 2) continue;

      // Ignore URLs
      if (/https?:\/\//i.test(line)) continue;

      const leftChar = line[col - 1] ?? ' ';
      const atChar = line[col] ?? ' ';
      const rightSlice = line.slice(col);
      const leftSlice = line.slice(0, col);

      if (leftChar !== ' ' && atChar !== ' ') {
        midWordBreaks++;
      } else {
        // Prefer splits where at least 4 spaces precede the right column text
        const gapBeforeRight = (leftSlice.match(/ +$/)?.[0].length ?? 0) + (rightSlice.match(/^ +/)?.[0].length ?? 0);
        if (gapBeforeRight >= 5) {
          validGapLines++;
          if (leftSlice.trim().length > 0 && rightSlice.trim().length > 0) {
            bothSidesPopulated++;
          }
        }
      }
    }

    if (midWordBreaks <= 1 && bothSidesPopulated >= 4) {
      const score = bothSidesPopulated * 4 + validGapLines * 2 - midWordBreaks * 15;
      if (score > bestScore) {
        bestScore = score;
        bestCol = col;
      }
    }
  }

  // Also check if mixed chord+lyric segments exist across at least 2 lines as strong confirmation
  if (bestCol !== null) {
    const mixedCount = lines.filter((l) => splitMixedColumnSegments(l).isMixed).length;
    if (mixedCount >= 2 || bestScore >= 24) {
      return bestCol;
    }
  }

  return null;
}

/**
 * Converts a 2-column side-by-side chord sheet into a clean 1-column mobile-friendly chord sheet.
 * Preserves exact chord-to-lyric spacing within both the left column and the right column!
 */
export function convertTwoColumnToSingleColumn(content: string): string {
  const sanitized = sanitizePdfText(content);
  const splitCol = detectTwoColumnSplitIndex(sanitized);
  if (splitCol === null) return content;

  const rawLines = sanitized.split('\n');
  const headerLines: string[] = [];
  const footerLines: string[] = [];
  const leftRaw: string[] = [];
  const rightRaw: string[] = [];

  let bodyStarted = false;

  // Separate trailing URLs / credits ("https://...", "Por ...") as footer
  let endIdx = rawLines.length;
  while (endIdx > 0) {
    const t = rawLines[endIdx - 1].trim();
    if (!t || /^https?:\/\//i.test(t) || /^por\s+/i.test(t) || /^psr\s+/i.test(t)) {
      endIdx--;
    } else {
      break;
    }
  }
  for (let i = endIdx; i < rawLines.length; i++) {
    if (rawLines[i].trim()) footerLines.push(rawLines[i].trim());
  }

  for (let i = 0; i < endIdx; i++) {
    const line = rawLines[i].replace(/\s+$/, '');
    const trimmed = line.trim();

    // Centered artist/author line at very top before chords start
    if (!bodyStarted) {
      if (!trimmed) continue;
      const leading = line.length - line.trimStart().length;
      if (leading >= 20 && !isChordLine(line) && line.length < splitCol + 20) {
        headerLines.push(trimmed);
        continue;
      }
      bodyStarted = true;
    }

    const leftPart = line.slice(0, splitCol).replace(/\s+$/, '');
    const rightPart = line.length > splitCol ? line.slice(splitCol).replace(/\s+$/, '') : '';

    leftRaw.push(leftPart);
    rightRaw.push(rightPart);
  }

  const normalizeColumnIndent = (colLines: string[]): string[] => {
    const nonEmpty = colLines.filter((l) => l.trim().length > 0);
    if (nonEmpty.length === 0) return [];
    const minIndent = Math.min(
      ...nonEmpty.map((l) => l.length - l.trimStart().length)
    );
    const dedented = colLines.map((l) =>
      l.trim().length === 0 ? '' : l.slice(Math.min(minIndent, l.length - l.trimStart().length))
    );
    // Collapse consecutive empty lines and trim outer empty lines
    const cleaned: string[] = [];
    for (const l of dedented) {
      if (!l.trim()) {
        if (cleaned.length > 0 && cleaned[cleaned.length - 1] !== '') {
          cleaned.push('');
        }
      } else {
        cleaned.push(l);
      }
    }
    while (cleaned.length > 0 && cleaned[cleaned.length - 1] === '') {
      cleaned.pop();
    }
    return cleaned;
  };

  const leftClean = normalizeColumnIndent(leftRaw);
  const rightClean = normalizeColumnIndent(rightRaw);

  const sections: string[] = [];
  if (headerLines.length > 0) sections.push(headerLines.join('\n'));
  if (leftClean.length > 0) sections.push(leftClean.join('\n'));
  if (rightClean.length > 0) sections.push(rightClean.join('\n'));
  if (footerLines.length > 0) sections.push(footerLines.join('\n'));

  return sections.join('\n\n');
}

/**
 * Auto-detects the original key from the first valid chord line in the content.
 */
export function autoDetectKey(content: string): string {
  const lines = content.split('\n');
  for (const line of lines) {
    if (isChordLine(line)) {
      const normalized = stripParentheticalNotesForCheck(
        line.replace(/[\u200B-\u200D\uFEFF\u2060]/g, '')
      );
      const stripped = normalized.replace(/[\s|\-–—:.\[\]]+/g, ' ').trim();
      const tokens = stripped.split(/\s+/).filter(Boolean);

      for (const raw of tokens) {
        const token = unwrapChordCandidate(raw);
        if (!token || CHORD_LINE_PREFIX_RE.test(token) || REPEAT_TOKEN_RE.test(token)) {
          continue;
        }

        if (CHORD_REGEX.test(token)) {
          const match = token.match(/^([A-G](?:#|b)?(?:m(?!aj))?)/);
          if (match) {
            return match[1];
          }
        }
      }
    }
  }
  return 'C';
}

/**
 * Transposes a single note by a given number of semitones, outputting in the preferred accidental scale.
 */
function transposeNote(note: string, semitones: number, preferredScale: string[]): string {
  const currentSemitone = NOTE_TO_SEMITONE[note];
  if (currentSemitone === undefined) return note;

  let newSemitone = (currentSemitone + semitones) % 12;
  if (newSemitone < 0) {
    newSemitone += 12;
  }

  return preferredScale[newSemitone];
}

/**
 * Transposes a single chord string (e.g., C#m7(11), G/B, (D2), (E-B/D#) by a given number of semitones.
 */
export function transposeChord(chord: string, semitones: number, preferredScale: string[]): string {
  if (semitones === 0) return chord;

  const cleanChord = chord.replace(/[\u200B-\u200D\uFEFF\u2060]/g, '');

  // Support hyphenated chord clusters like "(E-B/D#" or "A9-Asus4-A"
  if (cleanChord.includes('-') && isStrictChordToken(cleanChord)) {
    return cleanChord
      .split('-')
      .map((part) => transposeSingleChordToken(part, semitones, preferredScale))
      .join('-');
  }

  return transposeSingleChordToken(cleanChord, semitones, preferredScale);
}

function transposeSingleChordToken(chord: string, semitones: number, preferredScale: string[]): string {
  let prefix = '';
  let suffix = '';
  let core = chord;

  while (core.startsWith('(') || core.startsWith('[')) {
    prefix += core[0];
    core = core.slice(1);
  }
  while (core.endsWith(',') || core.endsWith(';') || core.endsWith(']')) {
    suffix = core[core.length - 1] + suffix;
    core = core.slice(0, -1);
  }
  while (core.endsWith(')') && (core.match(/\)/g)?.length ?? 0) > (core.match(/\(/g)?.length ?? 0)) {
    suffix = ')' + suffix;
    core = core.slice(0, -1);
  }

  if (!core || !CHORD_REGEX.test(core)) {
    return chord;
  }

  const transposeRoot = (c: string): string => {
    const match = c.match(/^([A-G](?:#|b)?)(.*)$/);
    if (!match) return c;
    const [, root, extension] = match;
    const transposedRoot = transposeNote(root, semitones, preferredScale);
    return transposedRoot + extension;
  };

  const bassMatch = core.match(/\/([A-G](?:#|b)?)$/);

  if (bassMatch) {
    const bassNote = bassMatch[1];
    const mainChord = core.slice(0, -bassMatch[0].length);
    const transposedMain = transposeRoot(mainChord);
    const transposedBass = transposeNote(bassNote, semitones, preferredScale);
    return `${prefix}${transposedMain}/${transposedBass}${suffix}`;
  }

  return `${prefix}${transposeRoot(core)}${suffix}`;
}

/**
 * Analyzes the song content to decide if sharps or flats are preferred.
 */
export function getPreferredScale(content: string): string[] {
  let sharpCount = 0;
  let flatCount = 0;

  const lines = content.split('\n');
  for (const line of lines) {
    if (isChordLine(line)) {
      const tokens = line.trim().split(/\s+/);
      for (const token of tokens) {
        if (isStrictChordToken(token)) {
          if (/[A-G]#/.test(token)) sharpCount++;
          if (/[A-G]b/.test(token)) flatCount++;
        }
      }
    }
  }

  return flatCount > sharpCount ? FLATS : SHARPS;
}

/**
 * Transposes all chord tokens in a chord segment/line while maintaining exact character alignment.
 */
function transposeChordSegmentTokens(cleanLine: string, semitones: number, preferredScale: string[]): string {
  if (semitones === 0) return cleanLine;

  const tokenRegex = /\S+/g;
  let match;
  const tokens: { text: string; index: number }[] = [];

  while ((match = tokenRegex.exec(cleanLine)) !== null) {
    tokens.push({
      text: match[0],
      index: match.index,
    });
  }

  let outputLine = '';
  let lastOutputEnd = 0;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const transposedText = isStrictChordToken(token.text)
      ? transposeChord(token.text, semitones, preferredScale)
      : token.text;

    let spacesNeeded = token.index - lastOutputEnd;
    if (i > 0 && spacesNeeded < 1) {
      spacesNeeded = 1;
    } else if (i === 0 && spacesNeeded < 0) {
      spacesNeeded = 0;
    }

    outputLine += ' '.repeat(spacesNeeded) + transposedText;
    lastOutputEnd = outputLine.length;
  }

  return outputLine;
}

/**
 * Transposes a single line, maintaining exact spacing if it is a chord line
 * OR if it is a 2-column mixed line (lyrics on one side, chords on the other).
 */
export function transposeLine(line: string, semitones: number, preferredScale: string[]): string {
  const cleanLine = line.replace(/[\u200B-\u200D\uFEFF\u2060]/g, '');
  if (semitones === 0) return cleanLine;

  if (isChordLine(cleanLine)) {
    return transposeChordSegmentTokens(cleanLine, semitones, preferredScale);
  }

  // Also transpose chord segments inside 2-column mixed lines!
  const mixed = splitMixedColumnSegments(cleanLine);
  if (mixed.isMixed) {
    return mixed.segments
      .map(
        (seg) =>
          seg.leadingSpaces +
          (seg.isChords ? transposeChordSegmentTokens(seg.text, semitones, preferredScale) : seg.text)
      )
      .join('');
  }

  return cleanLine;
}

/**
 * Transposes all chord lines in a full song content string.
 */
export function transposeSongContent(content: string, semitones: number): string {
  if (semitones === 0) return content;

  const preferredScale = getPreferredScale(content);
  const lines = content.split('\n');
  const transposedLines = lines.map((line) => transposeLine(line, semitones, preferredScale));

  return transposedLines.join('\n');
}

/**
 * Calculates the exact semitone difference between an original key and a target key.
 */
export function getSemitoneDifference(originalKey: string, targetKey: string): number {
  const matchOrig = originalKey.match(/^([A-G](?:#|b)?)/);
  const matchTarget = targetKey.match(/^([A-G](?:#|b)?)/);
  if (!matchOrig || !matchTarget) return 0;

  const origSt = NOTE_TO_SEMITONE[matchOrig[1]];
  const targetSt = NOTE_TO_SEMITONE[matchTarget[1]];
  if (origSt === undefined || targetSt === undefined) return 0;

  let diff = targetSt - origSt;
  if (diff < -6) diff += 12;
  if (diff > 6) diff -= 12;
  return diff;
}

/**
 * Gets the transposed key string given a base key and semitones to shift.
 */
export function getTransposedKey(baseKey: string, semitones: number, preferredScale: string[]): string {
  if (semitones === 0) return baseKey;
  const match = baseKey.match(/^([A-G](?:#|b)?)(.*)$/);
  if (!match) return baseKey;

  const [, root, extension] = match;
  const current = NOTE_TO_SEMITONE[root];
  if (current === undefined) return baseKey;

  let newSt = (current + semitones) % 12;
  if (newSt < 0) newSt += 12;
  return preferredScale[newSt] + extension;
}
