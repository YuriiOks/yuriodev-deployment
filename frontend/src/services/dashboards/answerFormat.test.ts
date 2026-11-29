import { describe, expect, it } from 'vitest';
import { parseAnswer, parseInline } from './answerFormat';

const plain = (text: string) => ({ text, strong: false });
const strong = (text: string) => ({ text, strong: true });

describe('parseInline', () => {
  it('turns paired ** and __ into strong spans without the markers', () => {
    expect(parseInline('You made **10 payments** today')).toEqual([plain('You made '), strong('10 payments'), plain(' today')]);
    expect(parseInline('__Today__ and **more**')).toEqual([strong('Today'), plain(' and '), strong('more')]);
  });

  it('leaves an unpaired or empty marker as typed', () => {
    expect(parseInline('half **open')).toEqual([plain('half **open')]);
    expect(parseInline('trailing *')).toEqual([plain('trailing *')]);
    expect(parseInline('empty **** pair')).toEqual([plain('empty **** pair')]);
    expect(parseInline('**a** then **b')).toEqual([strong('a'), plain(' then **b')]);
  });

  it('never reads markup: tags stay text', () => {
    expect(parseInline('**<b>x</b>**')).toEqual([strong('<b>x</b>')]);
  });

  it('gives nothing for an empty line', () => {
    expect(parseInline('')).toEqual([]);
  });
});

describe('parseAnswer', () => {
  it('reads a leading # heading as a label, whatever its depth', () => {
    expect(parseAnswer('# Today\n### Later')).toEqual([
      { kind: 'label', spans: [plain('Today')] },
      { kind: 'label', spans: [plain('Later')] },
    ]);
  });

  it('keeps a # that is not a heading as text', () => {
    expect(parseAnswer('#1 priority\n#')).toEqual([{ kind: 'paragraph', lines: [[plain('#1 priority')], [plain('#')]] }]);
  });

  it('groups consecutive "- " and "• " lines into one list', () => {
    expect(parseAnswer('Items:\n- one\n• two **b**\n- three')).toEqual([
      { kind: 'paragraph', lines: [[plain('Items:')]] },
      { kind: 'list', items: [[plain('one')], [plain('two '), strong('b')], [plain('three')]] },
    ]);
  });

  it('splits paragraphs on a blank line and keeps single line breaks inside one', () => {
    expect(parseAnswer('a\nb\n\nc')).toEqual([
      { kind: 'paragraph', lines: [[plain('a')], [plain('b')]] },
      { kind: 'paragraph', lines: [[plain('c')]] },
    ]);
  });

  it('starts a new list after a paragraph line, and a dash without text or space is text', () => {
    expect(parseAnswer('- a\nmid\n- b\n-c\n-')).toEqual([
      { kind: 'list', items: [[plain('a')]] },
      { kind: 'paragraph', lines: [[plain('mid')]] },
      { kind: 'list', items: [[plain('b')]] },
      { kind: 'paragraph', lines: [[plain('-c')], [plain('-')]] },
    ]);
  });

  it('copes with every prefix of a streamed answer without throwing', () => {
    const full = 'Intro **bold**\n## Head\n- a **x**\n- b\n\nEnd __u__';
    for (let n = 0; n <= full.length; n += 1) expect(() => parseAnswer(full.slice(0, n))).not.toThrow();
    expect(parseAnswer('Intro **bo')).toEqual([{ kind: 'paragraph', lines: [[plain('Intro **bo')]] }]);
    expect(parseAnswer('')).toEqual([]);
  });
});
