export function formatTime(seconds) {
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;
}

export function formatDuration(seconds) {
  const hours = Math.floor(seconds / 3600);
  const time = formatTime(seconds % 3600);
  return hours ? `${hours}:${time}` : time;
}

function subtitleTimestamp(seconds) {
  const milliseconds = Math.round(seconds * 1000);
  const hours = Math.floor(milliseconds / 3600000);
  const time = formatTime(Math.floor(milliseconds / 1000) % 3600);
  return `${String(hours).padStart(2, '0')}:${time},${String(milliseconds % 1000).padStart(3, '0')}`;
}

const paragraphPauseSeconds = 3;

export function formatTranscript(segments, withTimestamps) {
  const blocks = [];
  let previousTextEnd = 0;
  for (const { start, end, text } of segments) {
    const cleaned = text.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    if (withTimestamps) {
      blocks.push(`${blocks.length + 1}\n${subtitleTimestamp(start)} --> ${subtitleTimestamp(end)}\n${cleaned}\n\n`);
      continue;
    }
    const previousText = blocks.at(-1);
    if (previousText) {
      const paragraphBreak = previousText.endsWith('.') && start >= previousTextEnd + paragraphPauseSeconds;
      blocks.push(paragraphBreak ? '\n\n' : ' ');
    }
    blocks.push(cleaned);
    previousTextEnd = Math.max(previousTextEnd, end);
  }
  return blocks.join('');
}

export function parseTime(value) {
  if (!/^(?:\d{1,3}:[0-5]\d|\d{1,3}):[0-5]\d$/.test(value)) return null;
  const [seconds, minutes, hours = 0] = value.split(':').map(Number).reverse();
  return hours * 3600 + minutes * 60 + seconds;
}

export function youtubeId(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    let id;
    if (url.hostname === 'youtu.be') id = url.pathname.slice(1);
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) {
      id = url.pathname === '/watch' ? url.searchParams.get('v') : /^\/(shorts|embed)\//.test(url.pathname) ? url.pathname.split('/')[2] : null;
    }
    return /^[a-zA-Z0-9_-]{11}$/.test(id || '') ? id : null;
  } catch { return null; }
}

const subtitleLanguages = new Intl.DisplayNames('es', { type: 'language', fallback: 'none' });

export function subtitleLanguageCode(language, kind) {
  return kind === 'automatic' ? language.replace(/-orig$/, '') : language;
}

export function subtitleWordCounts(segments, language) {
  let segmenter;
  if (Intl.Segmenter) {
    try {
      segmenter = new Intl.Segmenter(language, { granularity: 'word' });
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
    }
  }
  return segments.map(({ start, end, text }) => {
    const words = segmenter
      ? Array.from(segmenter.segment(text)).filter(part => part.isWordLike).length
      : text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’][\p{L}\p{M}\p{N}]+)*/gu)?.length ?? 0;
    return { start, end, words };
  });
}

export function wordsInRange(subtitles, start, end) {
  return subtitles.reduce((total, cue) =>
    cue.start >= start && cue.end <= end ? total + cue.words : total, 0);
}

export function subtitleTrackLabel(language, kind) {
  const code = subtitleLanguageCode(language, kind);
  let name = code;
  try {
    name = subtitleLanguages.of(code) ?? code;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    const primary = code.match(/^[a-z]{2,3}(?=[-_])/i)?.[0];
    if (primary) name = subtitleLanguages.of(primary) ?? primary;
  }
  return `${name[0].toLocaleUpperCase('es')}${name.slice(1)} · ${kind === 'manual' ? 'Manual' : 'Automática'}`;
}
