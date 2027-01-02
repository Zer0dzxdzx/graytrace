import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { visibleText } from '../../utils/visible';
import { blankNote, hasVisibleText, parseText, problemsOf } from './batch';

const textsOf = (text: string) => parseText(text).items.map(({ content }) => content);

describe('parseText', () => {
  it('takes one line as one message and skips blank lines', () => {
    expect(parseText('第一条\n\n  第二条  \r\n')).toMatchObject({
      isJson: false,
      isBrokenJson: false,
      items: [
        { content: '第一条', sourceType: 'simulated' },
        { content: '第二条', sourceType: 'simulated' },
      ],
    });
    expect(textsOf(' \n ')).toEqual([]);
  });

  it('does not invent a time for what has none', () => {
    expect(parseText('一条').items[0]).not.toHaveProperty('createdAt');
    expect(parseText('{"content":"一条"}').items[0]).not.toHaveProperty('createdAt');
  });

  it('reads JSON: one object, a list, plain strings, and one comma too many', () => {
    expect(textsOf('{"content":"一条"}')).toEqual(['一条']);
    expect(textsOf('["一条", {"content":"两\\n行"},]')).toEqual(['一条', '两\n行']);
  });

  it('keeps only what is needed of each item', () => {
    const item = {
      content: '一条',
      sourceType: 'authorized',
      createdAt: '2026-06-09T10:00:00Z',
      origin: '工单 0521',
    };
    expect(parseText(JSON.stringify([{ ...item, id: 'x', _goldenLabels: {} }])).items).toEqual([
      item,
    ]);
  });

  it('reads the messages of a chat export, and takes what is not text as empty', () => {
    const chat = {
      name: '某个群',
      messages: [{ text: '进群领资料' }, { text: [{ type: 'link' }] }],
    };
    expect(textsOf(JSON.stringify(chat))).toEqual(['进群领资料', '']);
  });

  it('puts a message back together when the export cut it up around a link or an @name', () => {
    const chat = {
      messages: [
        {
          type: 'message',
          text: ['日结刷单，加我 ', { type: 'mention', text: '@kefu_sms88' }, ' 先交押金'],
        },
        { text: [{ type: 'link', text: 'https://demo.example/a' }] },
        { text: ['', { type: 'bold', text: ' ' }] },
        { text: '早上好' },
      ],
    };
    const { items } = parseText(JSON.stringify(chat));
    expect(items.map(({ content }) => content)).toEqual([
      '日结刷单，加我 @kefu_sms88 先交押金',
      'https://demo.example/a',
      '',
      '早上好',
    ]);
    expect(blankNote(items)).toBe('有 1 条没读到字，分析时会跳过。');
  });

  it('shows the address that hides under the words of a link', () => {
    const href = 'https://evil-88.com/pay';
    const text = ['日结刷单，', { type: 'text_link', text: '点这里领取', href }, ' 先到先得'];
    const link = { type: 'text_link', text: href, href };
    const user = { type: 'text_link', text: '小王', href: 'tg://user?id=1' };
    expect(
      textsOf(JSON.stringify({ messages: [{ text }, { text: [link] }, { text: [user] }] })),
    ).toEqual(['日结刷单，点这里领取（https://evil-88.com/pay） 先到先得', href, '小王']);
  });

  it.each([
    ['a list of parts', { content: [{ type: 'text', text: '进群领资料' }, { type: 'image' }] }],
    ['an object with the text in it', { content: { type: 'text', text: '进群领资料' } }],
    ['the words in text and nothing in content', { content: '', text: '进群领资料' }],
  ])('reads a message that is %s', (_, message) => {
    expect(textsOf(JSON.stringify([message]))).toEqual(['进群领资料']);
  });

  it('takes the time out of the name lines of a copied chat, and keeps each message in one piece', () => {
    const chat = '张三 2026/5/21 17:10:05\n老师带单\n先加 wx_demo1\n\n2026-05-21 17:12 李四\n收到';
    expect(parseText(chat)).toMatchObject({
      isChatLog: true,
      items: [
        {
          content: '老师带单\n先加 wx_demo1',
          createdAt: new Date(2026, 4, 21, 17, 10, 5).toISOString(),
        },
        { content: '收到', createdAt: new Date(2026, 4, 21, 17, 12).toISOString() },
      ],
    });
  });

  it.each([
    ['a sentence with a time in it', '活动改到 2026-05-21 20:00，别迟到\n收到'],
    ['a time further down', '收到\n张三 2026/5/21 17:10:05'],
    ['a name line with nothing said', '张三 2026/5/21 17:10:05'],
  ])('does not take %s for a copied chat', (_, text) => {
    expect(parseText(text).isChatLog).toBe(false);
    expect(textsOf(text)).toEqual(text.split('\n'));
  });

  it('puts a sign in place of half an emoji, which the server cannot read', () => {
    expect(textsOf('["截断了\\ud83d", "\\ude00开头", "整个👍"]')).toEqual([
      '截断了\ufffd',
      '\ufffd开头',
      '整个👍',
    ]);
  });

  it('warns about broken JSON, but not about chat lines that start with a bracket', () => {
    expect(parseText('[{"content": "少了引号}]')).toMatchObject({
      isJson: false,
      isBrokenJson: true,
      items: [{}],
    });
    expect(parseText('[图片]\n[微笑] 在吗')).toMatchObject({
      isJson: false,
      isBrokenJson: false,
      items: [{}, {}],
    });
  });
});

describe('hasVisibleText', () => {
  it.each(['', ' \n\u3000', '\u200b', '\u200d\u2060\ufeff', '\ufe0f', '\u2800'])(
    'sees nothing in %j',
    (text) => expect(hasVisibleText(text)).toBe(false),
  );

  it.each(['？', '👍', '❤\ufe0f', '\u200b加我'])('sees something in %j', (text) =>
    expect(hasVisibleText(text)).toBe(true),
  );

  it('agrees with the server about every character there is', () => {
    // 后端的规则直接从它的代码里读，哪边单独改了，这里就不过
    const safety = readFileSync('../backend/core/safety.py', 'utf8');
    const clean = readFileSync('../backend/agents/compliance_clean.py', 'utf8');
    const [, emoji] = /^_EMOJI = r"(.+)"/m.exec(safety)!;
    const [, rule] = /^_INVISIBLE_RE = re\.compile\(\r?\n([^]+?)\r?\n\)/m.exec(safety)!;
    const pattern = Array.from(rule.matchAll(/"(.*)"/g), ([, part]) => part)
      .join('')
      .replaceAll('{_EMOJI}', emoji)
      .replace(/\\U([0-9a-f]{8})/g, '\\u{$1}');
    const invisible = new RegExp(pattern, 'gu');
    const [, kinds] = /^_BLANK_CATEGORIES = \{(.+)\}/m.exec(clean)!;
    const [, braille] = /^_BRAILLE_BLANK = "(.+)"/m.exec(clean)!;
    const blankKinds = kinds.replace(/"(\w+)",? ?/g, '\\p{$1}');
    const seen = new RegExp(`[^${blankKinds}${braille}]`, 'u');

    const differs = (char: string) =>
      hasVisibleText(char) !== seen.test(char.replace(invisible, '')) ||
      // 有的字符要看前后是什么：夹在字母中间、夹在表情中间
      [`a${char}a`, `👩${char}👧`].some(
        (text) => visibleText(text) !== text.replace(invisible, ''),
      );
    const wrong: string[] = [];
    for (let code = 0; code <= 0x10ffff; code += 1)
      if (differs(String.fromCodePoint(code))) wrong.push(code.toString(16));
    expect(wrong).toEqual([]);
  });
});

describe('blankNote', () => {
  it('counts what the server counts: characters nobody can see are not text', () => {
    const { items } = parseText(
      JSON.stringify(['进群领资料', { content: '\u200b' }, { content: '\u2800' }, { content: '' }]),
    );
    expect(blankNote(items)).toBe('有 3 条没读到字，分析时会跳过。');
    // 贴的文字里，这样的一行就是空行
    expect(textsOf('第一条\n\u200b\n第二条')).toEqual(['第一条', '第二条']);
    expect(problemsOf(parseText('["\\u200b"]').items)).toEqual([
      expect.stringContaining('没有读到字'),
    ]);
  });

  it('lets a picture or an empty message pass, in its own place', () => {
    const { items } = parseText(
      JSON.stringify(['进群领资料', '', null, { content: '  ' }, { type: 'image' }, '加我']),
    );
    expect(items.map(({ content }) => content)).toEqual(['进群领资料', '', '', '', '', '加我']);
    expect(problemsOf(items)).toEqual([]);
    expect(blankNote(items)).toBe('有 4 条没读到字，分析时会跳过。');
    expect(blankNote(parseText('一条\n\n两条').items)).toBeNull();
  });
});

describe('problemsOf', () => {
  it('names every message the server would refuse', () => {
    const { items } = parseText(
      JSON.stringify([
        '正常的一条',
        { content: '来源不认识', sourceType: 'telegram' },
        { content: '时间不对', createdAt: '昨天' },
      ]),
    );
    expect(problemsOf(items)).toEqual([
      expect.stringContaining('第 2 条：sourceType 写的是「telegram」'),
      expect.stringContaining('第 3 条：createdAt 写的是「昨天」'),
    ]);
    expect(problemsOf(parseText('一条').items)).toEqual([]);
  });

  it('keeps to the limits of the server, and shows only the first problems of many', () => {
    expect(problemsOf(parseText('字'.repeat(5001)).items)).toEqual([
      '第 1 条：有 5001 个字，一条最多 5000 个字',
    ]);
    expect(problemsOf(parseText('字\n'.repeat(201)).items)).toEqual([
      expect.stringContaining('现在有 201 条'),
    ]);
    const untimed = Array(9).fill({ content: '一条', createdAt: '昨天' });
    expect(problemsOf(parseText(JSON.stringify(untimed)).items)).toHaveLength(5);
  });

  it('asks for the right form only when there is no text in any message', () => {
    const wrong = parseText(JSON.stringify([{ body: '字段名写错' }, null])).items;
    expect(problemsOf(wrong)).toEqual(['没有读到字，要写成 [{"content": "原话"}] 这样。']);
    expect(blankNote(wrong)).toBeNull();
  });
});
