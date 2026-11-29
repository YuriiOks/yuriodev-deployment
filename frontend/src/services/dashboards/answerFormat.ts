/**
 * The assistant's answer is plain text, but a model sometimes still writes a little markdown. This is a tiny, forgiving reader of just that:
 * paired `**` / `__` emphasis, a leading `#` heading, and "- " / "• " list lines. It produces data (never HTML), so the card draws it with
 * React text nodes only. It reads whatever text it is given, so a half-streamed answer is fine: a marker without its partner stays as typed.
 */

export interface Span {
  text: string;
  strong: boolean;
}

export type Block =
  | { kind: 'paragraph'; lines: Span[][] }
  | { kind: 'label'; spans: Span[] }
  | { kind: 'list'; items: Span[][] };

const MARKERS = ['**', '__'] as const;

/** One line's spans: a marker with a closing partner and something between becomes a strong span without its markers; any other stays as typed. */
export function parseInline(line: string): Span[] {
  const spans: Span[] = [];
  const push = (text: string, strong: boolean) => {
    if (text === '') return;
    const previous = spans[spans.length - 1];
    if (previous && previous.strong === strong) previous.text += text;
    else spans.push({ text, strong });
  };
  let at = 0;
  while (at < line.length) {
    let open = -1;
    let marker: (typeof MARKERS)[number] = '**';
    for (const candidate of MARKERS) {
      const found = line.indexOf(candidate, at);
      if (found !== -1 && (open === -1 || found < open)) {
        open = found;
        marker = candidate;
      }
    }
    if (open === -1) {
      push(line.slice(at), false);
      break;
    }
    const close = line.indexOf(marker, open + 2);
    if (close === -1 || close === open + 2) {
      // Unpaired (or empty): the marker is text.
      push(line.slice(at, open + 2), false);
      at = open + 2;
      continue;
    }
    push(line.slice(at, open), false);
    push(line.slice(open + 2, close), true);
    at = close + 2;
  }
  return spans;
}

const HEADING = /^#{1,6}[ \t]+(\S.*)$/;
const BULLET = /^[-•][ \t]+(\S.*)$/;

/** The answer's blocks: headings as labels, consecutive bullet lines as one list, other lines as paragraphs (a blank line ends one). */
export function parseAnswer(text: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: Span[][] | null = null;
  let list: Span[][] | null = null;
  const close = () => {
    paragraph = null;
    list = null;
  };
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (line.trim() === '') {
      close();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      close();
      blocks.push({ kind: 'label', spans: parseInline(heading[1]) });
      continue;
    }
    const bullet = BULLET.exec(line);
    if (bullet) {
      paragraph = null;
      if (!list) {
        list = [];
        blocks.push({ kind: 'list', items: list });
      }
      list.push(parseInline(bullet[1]));
      continue;
    }
    list = null;
    if (!paragraph) {
      paragraph = [];
      blocks.push({ kind: 'paragraph', lines: paragraph });
    }
    paragraph.push(parseInline(line));
  }
  return blocks;
}
