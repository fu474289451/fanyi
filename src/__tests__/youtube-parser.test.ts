import { describe, expect, it } from 'vitest';
import {
  decodeHtmlEntities,
  mergeCaptionCues,
  parseYouTubeCaptions,
} from '../content/youtube/parser';

describe('YouTube caption parser and ASR merger', () => {
  it('parses json3 format cleanly and skips empty newline events', () => {
    const json3 = JSON.stringify({
      events: [
        { tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: '\n' }] },
        { tStartMs: 1000, dDurationMs: 1800, segs: [{ utf8: 'Hello ' }, { utf8: 'everyone' }] },
        { tStartMs: 2800, dDurationMs: 2000, segs: [{ utf8: 'today we build.' }] },
      ],
    });
    expect(parseYouTubeCaptions(json3)).toEqual([
      { startMs: 1000, endMs: 2800, text: 'Hello everyone' },
      { startMs: 2800, endMs: 4800, text: 'today we build.' },
    ]);
  });

  it('parses XML <text> format and decodes entities without DOM innerHTML', () => {
    const xml = `<?xml version="1.0"?><transcript>
      <text start="1.5" dur="2.0">It&apos;s &quot;fast&quot; &amp; clean &#39;ok&#39;</text>
      <text start="4.0" dur="1.5">Line&#x20;two</text>
    </transcript>`;
    expect(parseYouTubeCaptions(xml)).toEqual([
      { startMs: 1500, endMs: 3500, text: `It's "fast" & clean 'ok'` },
      { startMs: 4000, endMs: 5500, text: 'Line two' },
    ]);
    expect(decodeHtmlEntities('&lt;tag&gt;')).toBe('<tag>');
  });

  it('parses srv3 XML <p> format', () => {
    const xml = `<timedtext><body><p t="500" d="1200"><s>First </s><s>part</s></p></body></timedtext>`;
    expect(parseYouTubeCaptions(xml)).toEqual([{ startMs: 500, endMs: 1700, text: 'First part' }]);
  });

  it('merges fragmented ASR cues until sentence boundary and deduplicates rolling overlap', () => {
    const merged = mergeCaptionCues([
      { startMs: 0, endMs: 1200, text: 'when you build' },
      { startMs: 1250, endMs: 2500, text: 'you build small tools' },
      { startMs: 2550, endMs: 3800, text: 'they stay fast.' },
      { startMs: 3900, endMs: 5200, text: 'Next topic here.' },
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0].text).toBe('when you build small tools they stay fast.');
    expect(merged[0].startMs).toBe(0);
    expect(merged[0].endMs).toBe(3800);
    expect(merged[1].text).toBe('Next topic here.');
  });

  it('splits cues when silence gap exceeds threshold or duration cap is hit', () => {
    const merged = mergeCaptionCues([
      { startMs: 0, endMs: 2000, text: 'part one' },
      { startMs: 3500, endMs: 5000, text: 'after a long pause' },
      { startMs: 5100, endMs: 12000, text: 'too long duration' },
    ]);
    expect(merged).toHaveLength(3);
  });
});
