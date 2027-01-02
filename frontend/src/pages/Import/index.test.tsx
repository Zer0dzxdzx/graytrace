import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { caseOf, onMessage, WITH_FAILED } from '../../case/fixtures';
import { useAnalysisStore } from '../../store/analysisStore';
import { openPicture, openSample } from '../Shot/shotStore';
import { useDraft } from './draft';
import { heldAnalysis, startFakeServer } from './fakeAnalysis';
import ImportPage from './index';

vi.mock('../../api/analyze');
vi.mock('../../layouts/AppLayout/newWords');
vi.mock('../lazy', () => ({ WorkPage: { preload: async () => undefined } }));
vi.mock('../Shot/shotStore', async (original) => ({
  ...(await original<typeof import('../Shot/shotStore')>()),
  openPicture: vi.fn(),
  openSample: vi.fn(),
}));

let fake: ReturnType<typeof startFakeServer>;
beforeEach(() => {
  fake = startFakeServer();
  useDraft.setState({ text: '', origin: '', file: null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/** 只看得到地址的页面，还能后退 */
function Elsewhere() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  return (
    <>
      <p data-testid="path">
        {pathname}
        {search}
      </p>
      <button type="button" onClick={() => navigate(-1)}>
        后退
      </button>
    </>
  );
}

/** 打开页面，等最近的案件读完 */
async function openPage(path = '/import') {
  const page = render(
    <StrictMode>
      <MemoryRouter initialEntries={['/', path]} initialIndex={1}>
        <Routes>
          <Route path="/import" element={<ImportPage />} />
          <Route path="*" element={null} />
        </Routes>
        <Elsewhere />
      </MemoryRouter>
    </StrictMode>,
  );
  await waitFor(() => expect(screen.queryByText('正在加载…')).not.toBeInTheDocument());
  return page;
}

const path = () => screen.getByTestId('path').textContent;
const box = () => screen.getByRole('textbox', { name: /聊天记录/ });
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const startButton = () => screen.getByRole('button', { name: /^开始分析/ });
const jsonOf = (...contents: string[]) => JSON.stringify(contents.map((content) => ({ content })));
const fileInput = (accept: string) => document.querySelector(`input[accept="${accept}"]`)!;
const choose = (file: File, accept = '.json,.txt') =>
  fireEvent.change(fileInput(accept), { target: { files: [file] } });
const sentTexts = () => fake.analyze.mock.calls[0][0].map(({ content }) => content);
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('贴文字', () => {
  it('offers text, a picture and the sample on equal terms, and cannot start with nothing', async () => {
    await openPage();
    expect(
      screen.getByRole('heading', { level: 1, name: '把可疑的聊天记录放进来' }),
    ).toBeInTheDocument();
    expect(startButton()).toBeDisabled();
    expect(screen.getByText('先贴一段，或用下面的样例')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '选截图' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '用 6 条样例走一遍' })).toBeEnabled();
    expect(await screen.findByText(/还没有。分析完会自动存在这里/)).toBeInTheDocument();
  });

  it('counts one message a line in the button, sends them, and opens the case', async () => {
    await openPage();
    type('加 wx_demo7788 进群\n\n今晚开奖');
    expect(startButton()).toHaveTextContent('开始分析 2 条');
    fireEvent.click(startButton());
    await waitFor(() => expect(path()).toBe('/cases/new1'));
    expect(fake.analyze.mock.calls[0][0]).toEqual([
      { content: '加 wx_demo7788 进群', sourceType: 'simulated', createdAt: expect.any(String) },
      { content: '今晚开奖', sourceType: 'simulated', createdAt: expect.any(String) },
    ]);
    expect(useDraft.getState().text).toBe('');
  });

  it('asks where the batch comes from once there is something, and numbers the messages in it', async () => {
    await openPage();
    expect(screen.queryByLabelText('这批从哪来的')).not.toBeInTheDocument();
    type('加 wx_demo7788 进群\n今晚开奖');
    fireEvent.change(screen.getByLabelText('这批从哪来的'), { target: { value: ' 工单 0521 ' } });
    fireEvent.click(startButton());
    await waitFor(() => expect(path()).toBe('/cases/new1'));
    expect(fake.server.cases.get('new1')!.analysisSnapshot.messageOrigins).toEqual([
      '工单 0521，第 1 条',
      '工单 0521，第 2 条',
    ]);
    expect(useDraft.getState().origin).toBe('');
  });

  it('says what it did with the name lines of a copied chat', async () => {
    await openPage();
    type('张三 2026/5/21 17:10:05\n进群领资料');
    expect(screen.getByText(/有名字和时间的那几行不算材料/)).toBeInTheDocument();
    expect(startButton()).toHaveTextContent('开始分析 1 条');
  });

  it('says which message is wrong, and waits until it is put right', async () => {
    await openPage();
    type(jsonOf('一条', '两条', '字'.repeat(5001)));
    expect(screen.getByText(/第 3 条：有 5001 个字/)).toBeInTheDocument();
    expect(startButton()).toBeDisabled();
    type(jsonOf('一条', '两条', '三条'));
    expect(screen.queryByText(/第 3 条/)).not.toBeInTheDocument();
    expect(startButton()).toBeEnabled();
  });

  it('says that messages without text will be skipped, and sends the batch all the same', async () => {
    await openPage();
    type(jsonOf('一条', '', '三条'));
    expect(screen.getByText('有 1 条没读到字，分析时会跳过。')).toBeInTheDocument();
    fireEvent.click(startButton());
    await waitFor(() => expect(path()).toBe('/cases/new1'));
    expect(fake.analyze.mock.calls[0][0].map(({ content }) => content)).toEqual([
      '一条',
      '',
      '三条',
    ]);
  });

  it('sends a message of a chat export whole, also when it has an @name in it', async () => {
    await openPage();
    const text = ['日结刷单，加我 ', { type: 'mention', text: '@kefu_sms88' }, ' 先交押金'];
    type(JSON.stringify({ messages: [{ text }, { text: '早上好' }] }));
    expect(screen.queryByText(/没读到字/)).not.toBeInTheDocument();
    fireEvent.click(startButton());
    await waitFor(() => expect(path()).toBe('/cases/new1'));
    expect(sentTexts()).toEqual(['日结刷单，加我 @kefu_sms88 先交押金', '早上好']);
  });

  it('warns that broken JSON will be read line by line', async () => {
    await openPage();
    type('[{"content": "少了引号}]');
    expect(screen.getByText(/看着像 JSON，但读不出来/)).toBeInTheDocument();
    expect(startButton()).toBeEnabled();
  });

  it('takes text pasted anywhere on the page, but leaves pasting in a field to the browser', async () => {
    await openPage();
    type('第一条');
    const clipboardData = { files: [], getData: () => '第二条' };
    fireEvent.paste(document.body, { clipboardData });
    expect(box()).toHaveValue('第一条\n第二条');
    expect(fireEvent.paste(box(), { clipboardData })).toBe(true);
    expect(box()).toHaveValue('第一条\n第二条');
  });

  it('keeps the text while the person looks at another page', async () => {
    const { unmount } = await openPage();
    type('还没分析的一条');
    unmount();
    await openPage();
    expect(box()).toHaveValue('还没分析的一条');
  });
});

describe('选文件', () => {
  it('lists every message of a JSON file, sends only what is needed, and can take the file out again', async () => {
    await openPage();
    const item = {
      content: '第一条线索',
      sourceType: 'public_sample',
      createdAt: '2026-06-09T10:00:00Z',
    };
    choose(
      new File(
        [JSON.stringify([{ id: 'x', ...item, _goldenLabels: {} }, { content: '第二条线索' }])],
        'v0.json',
      ),
    );
    expect(await screen.findByText('v0.json，2 条')).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'v0.json 里的内容' })).getAllByRole('listitem'),
    ).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: '拿掉' }));
    expect(box()).toHaveValue('');
    choose(new File([JSON.stringify([item])], 'v0.json'));
    await screen.findByText('v0.json，1 条');
    fireEvent.click(startButton());
    await waitFor(() => expect(fake.analyze).toHaveBeenCalledWith([item]));
  });

  it('puts a text file into the box, and a dropped file works like a chosen one', async () => {
    await openPage();
    fireEvent.drop(document.body, {
      dataTransfer: { files: [new File(['\uFEFF第一条\n第二条'], 'a.txt')] },
    });
    await waitFor(() => expect(box()).toHaveValue('第一条\n第二条'));
  });

  it('reads a text file from an older program that saves GBK', async () => {
    await openPage();
    // 「进群」的 GBK 编码
    choose(new File([new Uint8Array([0xbd, 0xf8, 0xc8, 0xba])], 'old.txt'));
    await waitFor(() => expect(box()).toHaveValue('进群'));
  });

  it.each([
    [
      'in an encoding nobody knows',
      'a.txt',
      () => new Uint8Array([0xff, 0xfe, 0x31]),
      /另存为 UTF-8/,
    ],
    ['of an unknown kind', 'a.docx', () => 'x', /这种文件读不了/],
    ['with nothing in it', 'a.json', () => '[]', /没有内容/],
    ['that is not valid JSON', 'a.json', () => '{"content": ', /这个文件读不出来/],
    ['that is too big', 'a.json', () => ' '.repeat(3 * 1024 * 1024), /太大了/],
  ])('explains why a file %s was not read', async (_, name, content, reason) => {
    await openPage();
    choose(new File([content()], name));
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(startButton()).toBeDisabled();
  });
});

describe('放截图', () => {
  const picture = new File(['x'], 'shot.png', { type: 'image/png' });

  it.each([
    ['chosen', () => choose(picture, 'image/*')],
    ['dropped', () => fireEvent.drop(document.body, { dataTransfer: { files: [picture] } })],
    [
      'pasted',
      () => fireEvent.paste(box(), { clipboardData: { files: [picture], getData: () => '' } }),
    ],
  ])('opens a %s picture for checking', async (_, give) => {
    await openPage();
    give();
    await waitFor(() => expect(path()).toBe('/import/shot'));
    expect(openPicture).toHaveBeenCalledWith(picture);
  });

  it('stays here and says so when the picture cannot be opened', async () => {
    vi.mocked(openPicture).mockRejectedValueOnce(
      new Error('这张图打不开，请另存为 PNG 或 JPG 再试'),
    );
    await openPage();
    choose(picture, 'image/*');
    expect(await screen.findByRole('alert')).toHaveTextContent('这张图打不开');
    expect(path()).toBe('/import');
  });

  it('opens the sample picture', async () => {
    await openPage();
    fireEvent.click(screen.getByRole('button', { name: '用样例图试试' }));
    await waitFor(() => expect(path()).toBe('/import/shot'));
    expect(openSample).toHaveBeenCalledOnce();
  });
});

describe('用样例', () => {
  it('runs the sample once from the home page, and not again after going back', async () => {
    await openPage('/import?demo=1');
    await waitFor(() => expect(path()).toBe('/cases/new1'));
    expect(fake.analyze).toHaveBeenCalledOnce();
    expect(sentTexts()).toHaveLength(6);

    fireEvent.click(screen.getByText('后退'));
    expect(path()).toBe('/import');
    expect(await screen.findByRole('link', { name: /6 条材料/ })).toBeInTheDocument();
    expect(fake.analyze).toHaveBeenCalledOnce();
  });

  it('leaves the text in the box alone', async () => {
    await openPage();
    type('自己贴的');
    fireEvent.click(screen.getByRole('button', { name: '用 6 条样例走一遍' }));
    await waitFor(() => expect(path()).toBe('/cases/new1'));
    expect(useDraft.getState().text).toBe('自己贴的');
  });

  it('shows a failure right away and runs the sample again on retry', async () => {
    fake.analyze.mockRejectedValueOnce(new Error('断网了'));
    await openPage('/import?demo=1');
    expect(await screen.findByRole('alert')).toHaveTextContent('样例没跑成。断网了');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    await waitFor(() => expect(path()).toBe('/cases/new1'));
  });

  it('does not pull the visitor back after they leave while the sample is running', async () => {
    const held = heldAnalysis();
    fake.analyze.mockImplementation(held.run);
    await openPage('/import?demo=1');
    fireEvent.click(screen.getByText('后退'));
    expect(path()).toBe('/');
    await act(async () => held.resolve());
    await waitFor(() => expect(useAnalysisStore.getState().currentCaseId).toBe('new1'));
    expect(path()).toBe('/');
  });
});

describe('正在分析', () => {
  const line = () => screen.queryByRole('img', { name: /会依次打码、认线索、连关系、写报告/ });

  async function startHeld() {
    const held = heldAnalysis();
    fake.analyze.mockImplementationOnce(held.run);
    await openPage();
    vi.useFakeTimers();
    type('加 wx_demo7788 进群\n今晚开奖');
    fireEvent.click(startButton());
    return held;
  }

  it('shows only the real waiting time, and no stop is ever marked as reached', async () => {
    const held = await startHeld();
    await wait(1100);
    expect(
      screen.getByRole('heading', { level: 1, name: '正在分析 2 条材料' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveTextContent('已等 1 秒');
    const before = line()!.outerHTML;
    await wait(30_000);
    expect(screen.getByRole('timer')).toHaveTextContent('已等 31 秒');
    // 后端没有回传进度，所以等多久四站都一个样
    expect(line()!.outerHTML).toBe(before);
    expect(document.body.textContent).not.toMatch(/%|已完成|正在(打码|认线索|连关系|写报告)/);

    await act(async () => held.resolve());
    expect(path()).toBe('/cases/new1');
  });

  it('moves the line only while a request is really running, and keeps the text when it fails', async () => {
    const held = await startHeld();
    expect(startButton()).toHaveAttribute('aria-busy', 'true');
    expect(line()).toBeNull();
    await wait(400);
    expect(document.querySelector('.run-line__move')).toBeInTheDocument();

    await act(async () => held.reject(new Error('连不上服务器')));
    expect(line()).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(
      '分析没成功，放进来的内容还在。连不上服务器',
    );
    expect(box()).toHaveValue('加 wx_demo7788 进群\n今晚开奖');

    vi.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    await waitFor(() => expect(path()).toBe('/cases/new1'));
    expect(fake.analyze.mock.calls[1][0].map(({ content }) => content)).toEqual(sentTexts());
  });
});

describe('最近的案件', () => {
  it('lists the latest cases with what is left to do', async () => {
    fake.server.cases.set('c1', caseOf());
    await openPage();
    const row = await screen.findByRole('link', { name: /学习群引流/ });
    expect(row).toHaveAttribute('href', '/cases/c1');
    expect(row).toHaveTextContent(/\d 条待确认5 条材料，\d 条可疑/);
  });

  it('says how many messages a person marked as a problem', async () => {
    const reviewDecisions = [onMessage(1, 'approved')];
    fake.server.cases.set('c1', caseOf([{ text: '老地方见。' }], { reviewDecisions }));
    await openPage();
    expect(await screen.findByRole('link', { name: /学习群引流/ })).toHaveTextContent(
      '1 条材料，0 条可疑，1 条人工补上',
    );
  });

  it('says how many messages of a case were not analysed', async () => {
    fake.server.cases.set('c1', caseOf(WITH_FAILED));
    await openPage();
    expect(await screen.findByRole('link', { name: /学习群引流/ })).toHaveTextContent(
      '3 条材料，1 条可疑，1 条没分析成',
    );
  });

  it('can be read again after a failure, without getting in the way of the import', async () => {
    fake.server.failures = ['offline', 'offline'];
    await openPage();
    fireEvent.click(await screen.findByRole('button', { name: '重试' }));
    expect(await screen.findByText(/还没有。分析完会自动存在这里/)).toBeInTheDocument();
  });

  it('says what is stored and for how long', async () => {
    await openPage();
    expect(screen.getByText(/服务器只存打码后的内容/).parentElement).toHaveTextContent(
      '7 天没动过会自动删',
    );
  });
});
