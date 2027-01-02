import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { MainTerm, PendingCandidate } from '../../api/lexicon';
import { useNewWords } from '../../layouts/AppLayout/newWords';
import LexiconPage from './index';

const wordOf = (
  slang: string,
  contexts: string[],
  rest: Partial<PendingCandidate> = {},
): PendingCandidate => ({
  slang,
  contexts,
  frequency: 2,
  sourceIntels: ['intel-7'],
  firstSeen: '2026-06-01T04:00:00Z',
  lastSeen: '2026-06-02T04:00:00Z',
  ...rest,
});
const WORDS = [
  wordOf('首单礼', ['新人进来先领首单礼，做完再提。', '首单礼要找老师登记。'], { frequency: 3 }),
  wordOf('过审费', ['提现要先交过审费。']),
];
const TERMS: MainTerm[] = [
  { word: '首单', aliases: ['第一单', '试投'] },
  { word: '老师带', aliases: ['导师带'] },
  { word: '口子', aliases: [] },
];

type Part = 'pending' | 'main-terms' | 'stats';
const GONE = { status: 502, detail: '词库文件读不出来' };

/** 内存里的词库接口 */
class FakeLexicon {
  words = [...WORDS];
  terms = [...TERMS];
  version = 1;
  /** 每次审核：地址、内容、口令 */
  reviews: Array<{ path: string; body: unknown; pass: string | null }> = [];
  /** 读这几样时失败 */
  broken = new Set<Part>();
  /** 下一次审核照这样被拒绝 */
  refusal: { status: number; detail: string } | null = null;
  /** 要对上口令才放行 */
  pass: string | null = null;

  fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const [, , , part, slang, action] = String(input).split('/');
    if (action) return this.review(decodeURIComponent(slang), action, String(input), init);
    if (this.broken.has(part as Part)) return refuse(GONE);
    if (part === 'pending') return ok(this.words);
    if (part === 'main-terms') return ok(this.terms);
    return ok({
      mainLexiconSize: this.terms.length,
      pendingCount: this.words.length,
      lexiconVersion: `v${this.version}`,
    });
  };

  private review(slang: string, action: string, path: string, init: RequestInit): Response {
    const headers = new Headers(init.headers);
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    this.reviews.push({ path: decodeURIComponent(path), body, pass: headers.get('Authorization') });
    if (headers.get('X-GrayTrace-Local-Review') !== '1')
      return refuse({ status: 403, detail: '缺少本地审核标记' });
    if (this.pass && headers.get('Authorization') !== `Bearer ${this.pass}`)
      return refuse({ status: 403, detail: '口令不对' });
    const { refusal } = this;
    this.refusal = null;
    if (refusal) return refuse(refusal);
    this.words = this.words.filter((word) => word.slang !== slang);
    if (action === 'accept') this.terms = [...this.terms, { word: slang, aliases: [] }];
    if (action === 'merge')
      this.terms = this.terms.map((term) =>
        term.word === body.targetWord ? { ...term, aliases: [...term.aliases, slang] } : term,
      );
    if (action !== 'reject') this.version += 1;
    return ok({
      action,
      slang,
      lexiconVersion: `v${this.version}`,
      targetWord: body?.targetWord ?? null,
    });
  }
}

const ok = (data: unknown) => Response.json({ ok: true, data, error: null });
const refuse = ({ status, detail }: { status: number; detail: string }) =>
  Response.json({ detail }, { status });

let server: FakeLexicon;

beforeEach(() => {
  server = new FakeLexicon();
  vi.stubGlobal('fetch', server.fetch);
  // jsdom 不会滚动
  Element.prototype.scrollIntoView = vi.fn();
  useNewWords.setState({ count: 0 });
});
afterEach(() => vi.unstubAllGlobals());

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const strip = () => within(screen.getByRole('region', { name: '待审的新词' }));
const zone = () => within(screen.getByRole('complementary'));
const terms = () => screen.getByRole('region', { name: '已收录的词' });
const open = async () => {
  render(<LexiconPage />, { wrapper: MemoryRouter });
  await screen.findByRole('heading', { level: 1, name: '黑话词库' });
};

describe('reading', () => {
  it('shows the first waiting word with the sentences it was found in', async () => {
    render(<LexiconPage />, { wrapper: MemoryRouter });
    expect(screen.getByText('正在加载…')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: '首单礼' })).toBeInTheDocument();
    expect(strip().getByText('出现 3 次')).toBeInTheDocument();
    expect(strip().getByText('6 月 2 日')).toBeInTheDocument();
    expect(strip().getAllByText('首单礼', { selector: 'mark' })).toHaveLength(2);
    expect(zone().getByRole('heading', { name: '2 个新词待审' })).toBeInTheDocument();
    expect(button(/^首单礼3 次/)).toHaveAttribute('aria-current', 'true');
  });

  it('shows the word that is picked in the list', async () => {
    await open();
    press(/^过审费2 次/);
    expect(strip().getByRole('heading', { name: '过审费' })).toBeInTheDocument();
    expect(button(/^过审费2 次/)).toHaveAttribute('aria-current', 'true');
  });

  it('says why there is no sentence when the server keeps none', async () => {
    server.words = [wordOf('过审费', [])];
    await open();
    expect(strip().getByText('没有存原话，因为这一页大家都看得到。')).toBeInTheDocument();
    expect(button(/^过审费2 次$/)).toBeInTheDocument();
  });

  it('gives the size and the version of the lexicon', async () => {
    await open();
    expect(screen.getByText('个词').parentElement).toHaveTextContent('3个词');
    expect(screen.getByText('种变体').parentElement).toHaveTextContent('3种变体');
    expect(within(terms()).getByText('词库版本 v1')).toBeInTheDocument();
  });

  it('finds approved words by their variants too', async () => {
    await open();
    const search = screen.getByRole('searchbox', { name: '查一个词' });
    fireEvent.change(search, { target: { value: '导师' } });
    expect(within(terms()).getAllByRole('listitem')).toHaveLength(1);
    expect(within(terms()).getByText('导师', { selector: 'mark' })).toBeInTheDocument();
    fireEvent.change(search, { target: { value: '没有的' } });
    expect(within(terms()).getByText('词库里没有这个词。')).toBeInTheDocument();
  });

  it('explains where new words come from when none is waiting', async () => {
    server.words = [];
    await open();
    expect(zone().getByRole('heading', { name: '没有待审的新词' })).toBeInTheDocument();
    expect(zone().getByText(/分析时连着大模型，才会找出/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '待审的新词' })).not.toBeInTheDocument();
  });
});

describe('when something cannot be read', () => {
  it('says so, invents nothing, and reads again', async () => {
    server.broken = new Set<Part>(['pending', 'main-terms', 'stats']);
    render(<LexiconPage />, { wrapper: MemoryRouter });
    expect(await screen.findByText('词库没有读出来。')).toBeInTheDocument();
    expect(screen.getByText('词库文件读不出来')).toBeInTheDocument();
    expect(screen.queryByText('没有待审的新词')).not.toBeInTheDocument();
    expect(screen.queryByText(/个词/)).not.toBeInTheDocument();

    server.broken.clear();
    press('重试');
    expect(await screen.findByRole('heading', { name: '首单礼' })).toBeInTheDocument();
    expect(screen.queryByText('词库没有读出来。')).not.toBeInTheDocument();
  });

  it('can still accept and reject without the approved words, but not merge', async () => {
    server.broken.add('main-terms');
    await open();
    expect(screen.getByText('已收录的词没有读出来，先不能并到已有的词。')).toBeInTheDocument();
    expect(button('并到已有的词')).toBeDisabled();
    expect(button('收录')).toBeEnabled();
    press('不收');
    press('确定不收');
    await waitFor(() => expect(server.reviews).toHaveLength(1));
  });

  it('can still look words up without the waiting ones, and does not call the list empty', async () => {
    server.broken.add('pending');
    await open();
    expect(screen.getByText('待审的新词没有读出来。')).toBeInTheDocument();
    expect(within(terms()).getByText('老师带')).toBeInTheDocument();
    expect(screen.queryByText('没有待审的新词')).not.toBeInTheDocument();
  });

  it('just leaves the version out when only that is missing', async () => {
    server.broken.add('stats');
    await open();
    expect(screen.queryByText(/词库版本/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '重试' })).not.toBeInTheDocument();
  });
});

describe('accept', () => {
  it('asks once more, then adds the word and goes on to the next', async () => {
    await open();
    press('收录');
    expect(strip().getByText('收录「首单礼」？收了以后不能撤销。')).toBeInTheDocument();
    expect(server.reviews).toEqual([]);
    press('确定收录');

    expect(await strip().findByRole('heading', { name: '过审费' })).toBeInTheDocument();
    expect(server.reviews).toEqual([
      { path: '/api/lexicon/pending/首单礼/accept', body: undefined, pass: null },
    ]);
    expect(zone().getByRole('status')).toHaveTextContent('「首单礼」已收录');
    expect(zone().getByRole('heading', { name: '1 个新词待审' })).toBeInTheDocument();
    // 刚收录的排最前，版本也跟着变
    expect(within(terms()).getAllByRole('listitem')[0]).toHaveTextContent('首单礼刚收录没有变体');
    expect(await within(terms()).findByText('词库版本 v2')).toBeInTheDocument();
    // 顶栏上的数也跟着变
    await waitFor(() => expect(useNewWords.getState().count).toBe(1));
    expect(screen.getByRole('region', { name: '待审的新词' })).toHaveFocus();
  });

  it('works with the keys, and Esc takes the question back', async () => {
    await open();
    fireEvent.keyDown(window, { key: '1' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(button('收录')).toHaveFocus();
    fireEvent.keyDown(window, { key: '1' });
    fireEvent.keyDown(window, { key: '1' });
    expect(await strip().findByRole('heading', { name: '过审费' })).toBeInTheDocument();
    expect(server.reviews).toHaveLength(1);
  });

  it('keeps the word and says why when it was not saved', async () => {
    server.refusal = { status: 422, detail: '这个词主词库里已经有了' };
    await open();
    press('收录');
    press('确定收录');
    expect(await strip().findByRole('alert')).toHaveTextContent('没存上：这个词主词库里已经有了');
    expect(strip().getByRole('heading', { name: '首单礼' })).toBeInTheDocument();
    expect(zone().getByRole('heading', { name: '2 个新词待审' })).toBeInTheDocument();
    expect(strip().queryByLabelText('审核口令')).not.toBeInTheDocument();
  });

  it('stays on the word until its answer is there', async () => {
    await open();
    press('收录');
    press('确定收录');
    expect(button('正在保存…')).toBeDisabled();
    expect(button(/^过审费2 次/)).toBeDisabled();
    expect(await strip().findByRole('heading', { name: '过审费' })).toBeInTheDocument();
    expect(button(/^过审费2 次/)).toBeEnabled();
  });

  it('keeps saying that it was saved when only the list could not be refreshed', async () => {
    await open();
    server.broken = new Set<Part>(['pending', 'main-terms', 'stats']);
    press('收录');
    press('确定收录');
    expect(await screen.findByText('「首单礼」已收录，但列表没有刷新。')).toBeInTheDocument();
    expect(strip().getByRole('heading', { name: '过审费' })).toBeInTheDocument();
    expect(within(terms()).getByText('刚收录')).toBeInTheDocument();

    server.broken.clear();
    press('重试');
    await waitFor(() => expect(screen.queryByText(/列表没有刷新/)).not.toBeInTheDocument());
  });
});

describe('password', () => {
  it('is asked for only after the server refused, and then used for the next words too', async () => {
    server.pass = 'test-pass';
    await open();
    press('收录');
    expect(strip().queryByLabelText('审核口令')).not.toBeInTheDocument();
    press('确定收录');

    const field = await strip().findByLabelText('审核口令');
    expect(field).toHaveFocus();
    expect(strip().getByRole('alert')).toHaveTextContent(
      '没存上：服务器没有放行（口令不对）。有审核口令就填上，再点一次。',
    );
    fireEvent.change(field, { target: { value: ' test-pass ' } });
    press('确定收录');
    expect(await strip().findByRole('heading', { name: '过审费' })).toBeInTheDocument();

    press('不收');
    expect(strip().getByLabelText('审核口令')).toHaveValue(' test-pass ');
    press('确定不收');
    expect(await screen.findByText('新词都看完了。')).toBeInTheDocument();
    expect(server.reviews.map(({ pass }) => pass)).toEqual([
      null,
      'Bearer test-pass',
      'Bearer test-pass',
    ]);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('test-pass');
  });
});

describe('merge', () => {
  it('suggests words that look alike and merges into the picked one', async () => {
    await open();
    press('并到已有的词');
    expect(
      within(screen.getByRole('group', { name: '并到哪个词' }))
        .getAllByRole('button')
        .map((item) => item.textContent),
    ).toEqual(['首单']);
    expect(screen.queryByRole('button', { name: /^并到「/ })).not.toBeInTheDocument();
    press('首单');
    expect(button('首单')).toHaveAttribute('aria-pressed', 'true');
    press('并到「首单」');

    expect(await strip().findByRole('heading', { name: '过审费' })).toBeInTheDocument();
    expect(server.reviews).toEqual([
      { path: '/api/lexicon/pending/首单礼/merge', body: { targetWord: '首单' }, pass: null },
    ]);
    expect(zone().getByRole('status')).toHaveTextContent('「首单礼」并到「首单」');
    expect(within(terms()).getAllByRole('listitem')[0]).toHaveTextContent(
      '首单刚并入第一单、试投、首单礼',
    );
  });

  it('can search for any other word', async () => {
    await open();
    press('并到已有的词');
    const search = strip().getByRole('searchbox', { name: '找一个词' });
    fireEvent.change(search, { target: { value: '导师' } });
    expect(button('老师带')).toBeInTheDocument();
    fireEvent.change(search, { target: { value: '没有的' } });
    expect(strip().getByText('词库里没有这个词，换一个试试。')).toBeInTheDocument();
  });

  it('says so when no word looks alike', async () => {
    await open();
    press(/^过审费2 次/);
    press('并到已有的词');
    expect(strip().getByText('没有相近的词，在上面找一个。')).toBeInTheDocument();
  });
});

describe('reject', () => {
  it('sends the reason', async () => {
    await open();
    press('不收');
    const reason = strip().getByLabelText('原因');
    expect(reason).toHaveFocus();
    fireEvent.change(reason, { target: { value: ' 普通说法 ' } });
    fireEvent.submit(reason);
    expect(await strip().findByRole('heading', { name: '过审费' })).toBeInTheDocument();
    expect(server.reviews).toEqual([
      { path: '/api/lexicon/pending/首单礼/reject', body: { reason: '普通说法' }, pass: null },
    ]);
    expect(zone().getByRole('status')).toHaveTextContent('「首单礼」不收');
    expect(within(terms()).getAllByRole('listitem')).toHaveLength(3);
  });

  it('works without a reason and says that it is optional', async () => {
    await open();
    press('不收');
    expect(strip().getByPlaceholderText('可以不填')).toBeInTheDocument();
    press('确定不收');
    await waitFor(() =>
      expect(server.reviews).toEqual([
        { path: '/api/lexicon/pending/首单礼/reject', body: { reason: null }, pass: null },
      ]),
    );
  });
});
