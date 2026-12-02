import { normalizeAnswerMarkdown } from './answerMath.js';
import { errorMessage } from './api.js';
import { formatDuration } from './video.js';

function inlineText(text) {
  return text.replace(/\s+/g, ' ').trim().replace(/[\\`*_{}\[\]()#+.!<>|~&$]/g, '\\$&');
}

function quote(text) {
  return text.split(/\r\n?|\n/).map(line => line ? `> ${line}` : '>').join('\n');
}

function markdownTable(headers, rows) {
  return [headers, headers.map(() => '---'), ...rows]
    .map(cells => `| ${cells.join(' | ')} |`).join('\n');
}

export function formatChatMarkdown(chat, turns) {
  const videoUrl = `https://www.youtube.com/watch?v=${chat.videoId}`;
  const sections = [`# ${inlineText(chat.title)}`, `[Ver vídeo en YouTube](${videoUrl})`];

  for (const turn of turns) {
    sections.push('---', '## Tú');
    if (turn.prompt) {
      sections.push(`**Prompt: ${inlineText(turn.prompt.title)}**`, quote(turn.prompt.instructions));
    }
    if (turn.question) sections.push(quote(turn.question));

    sections.push('## YT Chat');
    if (turn.status !== 'completed') {
      sections.push(turn.status === 'pending' ? 'Generando respuesta…' : errorMessage({ code: turn.error }));
      continue;
    }

    sections.push(`Tramo: ${formatDuration(turn.range.start)}–${formatDuration(turn.range.end)}`);
    if (turn.insufficient_evidence) {
      sections.push(turn.citations?.length ? 'Evidencia parcial en este tramo.' : 'Evidencia insuficiente en este tramo.');
    }
    if (turn.answer) sections.push(normalizeAnswerMarkdown(turn.answer));
    else if (!turn.insufficient_evidence) sections.push('No se pudo verificar la respuesta del vídeo.');

    if (turn.citations?.length) {
      const citations = turn.citations.map(({ id, start, text, excerpt }) => {
        const timestamp = `[${formatDuration(start)}](${videoUrl}&t=${Math.floor(start)}s)`;
        return [String(id), timestamp, inlineText(excerpt || text)];
      });
      sections.push('### Subtítulos citados', markdownTable(['Cita', 'Tiempo', 'Fragmento'], citations));
    }
    if (turn.web_answer) sections.push('### Conocimiento externo', normalizeAnswerMarkdown(turn.web_answer));
    if (turn.web_answer === '') sections.push('No hay fuentes web disponibles para esta respuesta.');
    if (turn.web_sources?.length) {
      const links = turn.web_sources.map(({ title, url }) => [
        inlineText(title || url), `[Abrir fuente](<${url.replaceAll('|', '\\|')}>)`,
      ]);
      sections.push('### Fuentes web', markdownTable(['Fuente', 'Enlace'], links));
    }
  }

  return `${sections.join('\n\n')}\n`;
}
