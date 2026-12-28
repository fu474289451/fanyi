export interface RawCue {
  startMs: number;
  endMs: number;
  text: string;
}

export interface MergedCue {
  id: number;
  startMs: number;
  endMs: number;
  text: string;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _m;
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _m;
    })
    .replace(/&([a-z]+);/gi, (m, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? m);
}

function normalizeCueText(raw: string): string {
  return raw
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseJson3(rawText: string): RawCue[] {
  const data = JSON.parse(rawText) as {
    events?: Array<{
      tStartMs?: number;
      dDurationMs?: number;
      segs?: Array<{ utf8?: string }>;
    }>;
  };
  if (!Array.isArray(data.events)) return [];

  const cues: RawCue[] = [];
  for (const ev of data.events) {
    if (!Array.isArray(ev.segs) || typeof ev.tStartMs !== 'number') continue;
    const rawJoined = ev.segs.map((s) => (typeof s.utf8 === 'string' ? s.utf8 : '')).join('');
    const text = normalizeCueText(rawJoined);
    if (!text) continue;
    const startMs = ev.tStartMs;
    const duration = typeof ev.dDurationMs === 'number' && ev.dDurationMs > 0 ? ev.dDurationMs : 2500;
    cues.push({ startMs, endMs: startMs + duration, text });
  }
  return cues;
}

function parseXmlCaptions(rawText: string): RawCue[] {
  const cues: RawCue[] = [];

  // Format 1: <text start="1.23" dur="2.5">Hello</text>
  const textRegex = /<text\s+([^>]*?)>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;
  while ((match = textRegex.exec(rawText)) !== null) {
    const attrs = match[1];
    const startMatch = attrs.match(/\bstart=["']([\d.]+)["']/i);
    if (!startMatch) continue;
    const durMatch = attrs.match(/\bdur=["']([\d.]+)["']/i);
    const startMs = Math.round(Number.parseFloat(startMatch[1]) * 1000);
    const durMs = durMatch ? Math.round(Number.parseFloat(durMatch[1]) * 1000) : 2500;
    const body = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ''));
    const text = normalizeCueText(body);
    if (!text) continue;
    cues.push({ startMs, endMs: startMs + Math.max(300, durMs), text });
  }

  if (cues.length > 0) return cues;

  // Format 2: srv3 <p t="1230" d="2500"><s>Hello</s></p>
  const pRegex = /<p\s+([^>]*?)>([\s\S]*?)<\/p>/gi;
  while ((match = pRegex.exec(rawText)) !== null) {
    const attrs = match[1];
    const tMatch = attrs.match(/\bt=["'](\d+)["']/i);
    if (!tMatch) continue;
    const dMatch = attrs.match(/\bd=["'](\d+)["']/i);
    const startMs = Number.parseInt(tMatch[1], 10);
    const durMs = dMatch ? Number.parseInt(dMatch[1], 10) : 2500;
    const body = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ''));
    const text = normalizeCueText(body);
    if (!text) continue;
    cues.push({ startMs, endMs: startMs + Math.max(300, durMs), text });
  }

  return cues;
}

export function parseYouTubeCaptions(rawText: string): RawCue[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('{')) {
    try {
      return parseJson3(trimmed);
    } catch {
      return [];
    }
  }

  if (trimmed.startsWith('<')) {
    return parseXmlCaptions(trimmed);
  }

  return [];
}

const SENTENCE_END_RE = /[.!?。！？…"”’』」)]$/;
const MAX_MERGED_GAP_MS = 900;
const MAX_MERGED_DURATION_MS = 7500;
const MAX_MERGED_CHARS = 140;

function appendWithoutOverlap(prev: string, next: string): string {
  if (!prev) return next;
  if (!next) return prev;
  if (prev === next || prev.endsWith(next)) return prev;
  if (next.startsWith(prev)) return next;

  // Deduplicate rolling ASR word overlap
  const prevWords = prev.split(' ');
  const nextWords = next.split(' ');
  const maxOverlap = Math.min(prevWords.length, nextWords.length, 6);
  for (let len = maxOverlap; len >= 2; len--) {
    const tail = prevWords.slice(-len).join(' ').toLowerCase();
    const head = nextWords.slice(0, len).join(' ').toLowerCase();
    if (tail === head) {
      return prev + (len < nextWords.length ? ' ' + nextWords.slice(len).join(' ') : '');
    }
  }

  // No space needed when joining CJK directly
  const prevLast = prev.charCodeAt(prev.length - 1);
  const nextFirst = next.charCodeAt(0);
  const bothCjk = prevLast >= 0x3000 && nextFirst >= 0x3000;
  return bothCjk ? `${prev}${next}` : `${prev} ${next}`;
}

export function mergeCaptionCues(rawCues: RawCue[]): MergedCue[] {
  if (rawCues.length === 0) return [];

  // Sort chronologically and remove exact duplicates
  const sorted = [...rawCues]
    .filter((c) => c.text.trim().length > 0)
    .sort((a, b) => a.startMs - b.startMs);

  const merged: MergedCue[] = [];
  for (const cue of sorted) {
    const text = normalizeCueText(cue.text);
    if (!text) continue;

    if (merged.length === 0) {
      merged.push({ id: 0, startMs: cue.startMs, endMs: Math.max(cue.endMs, cue.startMs + 400), text });
      continue;
    }

    const curr = merged[merged.length - 1];
    // Skip duplicate rolling lines
    if (cue.startMs <= curr.startMs + 200 && text === curr.text) continue;

    const gapMs = cue.startMs - curr.endMs;
    const candidateText = appendWithoutOverlap(curr.text, text);
    const candidateDuration = Math.max(curr.endMs, cue.endMs) - curr.startMs;

    const canMerge =
      !SENTENCE_END_RE.test(curr.text) &&
      gapMs < MAX_MERGED_GAP_MS &&
      candidateDuration <= MAX_MERGED_DURATION_MS &&
      candidateText.length <= MAX_MERGED_CHARS;

    if (canMerge) {
      curr.text = candidateText;
      curr.endMs = Math.max(curr.endMs, cue.endMs);
    } else {
      // Clamp previous cue end so adjacent cues don't overlap visually
      if (curr.endMs > cue.startMs && cue.startMs > curr.startMs) {
        curr.endMs = cue.startMs;
      }
      merged.push({
        id: merged.length,
        startMs: cue.startMs,
        endMs: Math.max(cue.endMs, cue.startMs + 400),
        text,
      });
    }
  }

  return merged;
}
