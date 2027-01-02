import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { OcrTextPart } from '../../api/ocr';
import { ApiError } from '../../api/request';
import { useAnalysisStore } from '../../store/analysisStore';
import {
  canStack,
  loadPicture,
  paintCovers,
  readScreenshot,
  stackPictures,
  urlOf,
  type Screenshot,
} from '../../utils/screenshot';
import { startFakeServer } from '../Import/fakeAnalysis';
import ShotPage from './index';
import { closeShot, openPicture, openSample } from './shotStore';

vi.mock('../../api/analyze');
vi.mock('../../layouts/AppLayout/newWords');
vi.mock('../lazy', () => ({ WorkPage: { preload: async () => undefined } }));
vi.mock('../../utils/screenshot');

const text = (words: string): OcrTextPart => ({ kind: 'text', text: words, other: null });
const doubt = (words: string, other: string | null): OcrTextPart => ({
  kind: 'doubt',
  text: words,
  other,
});

function shotOf(messages: OcrTextPart[][], rest: Partial<Screenshot> = {}): Screenshot {
  return {
    kind: 'bubbles',
    width: 400,
    height: 800,
    covers: [{ x: 1, y: 2, width: 3, height: 4 }],
    warnings: [],
    messages: messages.map((parts, i) => ({
      n: i + 1,
      side: 'left',
      box: { x: 50, y: i * 100, width: 200, height: 60 },
      text: parts.map((part) => part.text).join(''),
      parts,
      incomplete: false,
    })),
    ...rest,
  };
}

const CHAT = [
  [text('老师带着做首单')],
  [text('进群先加 wx_'), { kind: 'masked', text: '****kfmt', other: null } satisfies OcrTextPart],
  [text('明天做第'), doubt('二', '一'), text('单')],
];
const FILE = new File(['x'], 'shot.png', { type: 'image/png' });

let fake: ReturnType<typeof startFakeServer>;
let urls = 0;
beforeEach(() => {
  fake = startFakeServer();
  const canvas = () => Object.assign(document.createElement('canvas'), { width: 400, height: 800 });
  vi.mocked(loadPicture).mockImplementation(async () => canvas());
  vi.mocked(urlOf).mockImplementation(async () => `blob:painted-${++urls}`);
  vi.mocked(canStack).mockReturnValue(true);
  vi.mocked(stackPictures).mockImplementation(() => ({
    canvas: Object.assign(canvas(), { height: 1624 }),
    y: 824,
  }));
  vi.mocked(readScreenshot).mockResolvedValue(shotOf(CHAT));
  URL.createObjectURL = () => 'blob:raw';
  URL.revokeObjectURL = vi.fn();
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => {
  cleanup();
  closeShot();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function Path() {
  const { pathname, state } = useLocation();
  return (
    <p data-testid="path">
      {pathname} {state?.notice}
    </p>
  );
}

async function openPage() {
  const page = render(
    <StrictMode>
      <MemoryRouter initialEntries={['/import/shot']}>
        <Routes>
          <Route path="/import/shot" element={<ShotPage />} />
          <Route path="*" element={null} />
        </Routes>
        <Path />
      </MemoryRouter>
    </StrictMode>,
  );
  await act(async () => undefined);
  return page;
}

/** 放一张图，等它认完 */
async function openRead() {
  await openPicture(FILE);
  await openPage();
  await screen.findByRole('heading', { name: '核对截图里的文字' });
}

const path = () => screen.getByTestId('path').textContent;
const strip = () => screen.getByRole('group', { name: /^材料/ });
const editor = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: /认出来的文字/ });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (key: string) => fireEvent.keyDown(document.body, { key });
/** 右栏从上往下的每一条：「1 老师带着做首单」 */
const rows = () =>
  within(screen.getByRole('complementary'))
    .getAllByRole('listitem')
    .map((item) => item.textContent);
const startButton = () => button(/^开始分析/);

describe('认字', () => {
  it('shows the picture and the real waiting time, then the messages, with the numbers painted over', async () => {
    let done: (shot: Screenshot) => void = () => undefined;
    vi.mocked(readScreenshot).mockReturnValueOnce(
      new Promise((resolve) => {
        done = resolve;
      }),
    );
    await openPicture(FILE);
    await openPage();
    expect(screen.getByRole('heading', { name: '正在认图里的字' })).toBeInTheDocument();
    expect(screen.getByAltText('要核对的聊天截图')).toHaveAttribute('src', 'blob:raw');
    await waitFor(() => expect(readScreenshot).toHaveBeenCalledOnce());

    await act(async () => done(shotOf(CHAT)));
    await waitFor(() =>
      expect(screen.getByAltText('要核对的聊天截图')).toHaveAttribute(
        'src',
        expect.stringContaining('blob:painted'),
      ),
    );
    expect(vi.mocked(paintCovers).mock.calls[0][1]).toEqual([{ x: 1, y: 2, width: 3, height: 4 }]);
    expect(rows()).toEqual(['1老师带着做首单', '2进群先加 wx_****kfmt', '3明天做第二单待核对']);
  });

  it('keeps the picture when reading fails, and reads it again on retry', async () => {
    vi.mocked(readScreenshot).mockRejectedValueOnce(new ApiError('认字超时，请稍后重试', 504));
    await openPicture(FILE);
    await openPage();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '认字没成功，图还在。认字超时，请稍后重试',
    );
    fireEvent.click(button('重试'));
    expect(await screen.findByRole('heading', { name: '核对截图里的文字' })).toBeInTheDocument();
  });

  it('offers pasting text instead when the server has no program for it', async () => {
    vi.mocked(readScreenshot).mockRejectedValueOnce(new ApiError('服务器 OCR 组件不可用', 503));
    await openPicture(FILE);
    await openPage();
    expect(
      await screen.findByRole('heading', { name: '这台服务器认不了截图' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '去贴文字' })).toHaveAttribute('href', '/import');
    expect(screen.queryByRole('button', { name: '重试' })).not.toBeInTheDocument();
  });

  it('says so when there is no text in the picture', async () => {
    vi.mocked(readScreenshot).mockResolvedValueOnce(shotOf([]));
    await openPicture(FILE);
    await openPage();
    expect(await screen.findByRole('heading', { name: '这张图里没认出字' })).toBeInTheDocument();
  });

  it('shows what the program warns about', async () => {
    vi.mocked(readScreenshot).mockResolvedValueOnce(
      shotOf(CHAT, { warnings: ['中文 OCR 语言包不可用，准确率可能下降。'] }),
    );
    await openRead();
    expect(screen.getByText('中文 OCR 语言包不可用，准确率可能下降。')).toBeInTheDocument();
  });

  it('goes back to the import with a sentence when there is no picture, as after a reload', async () => {
    await openPage();
    await waitFor(() => expect(path()).toContain('/import 截图不保存'));
  });

  it('ignores the result of a picture that was replaced meanwhile', async () => {
    let late: (shot: Screenshot) => void = () => undefined;
    vi.mocked(readScreenshot).mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    await openPicture(FILE);
    await waitFor(() => expect(readScreenshot).toHaveBeenCalledOnce());
    await openRead();
    await act(async () => late(shotOf([[text('旧图里的字')]])));
    expect(screen.queryByText('旧图里的字')).not.toBeInTheDocument();
  });
});

describe('隐私说明照实写', () => {
  it('says that only the bubbles are sent', async () => {
    await openRead();
    expect(
      screen.getByText(/只把气泡剪下来送到服务器认，整张原图不上传，认完不留底/),
    ).toHaveTextContent('没认出来的可能还露着');
  });

  it('says that the whole picture is sent when no bubbles were found, and shows no frames', async () => {
    vi.mocked(readScreenshot).mockResolvedValueOnce(
      shotOf([[text('群公告\n今晚开奖')]], { kind: 'whole' }),
    );
    await openRead();
    expect(screen.getByText(/整张图压成黑白送到服务器认/)).toBeInTheDocument();
    expect(rows()).toEqual(['1群公告', '2今晚开奖']);
    expect(screen.queryByRole('button', { name: /^图上第/ })).not.toBeInTheDocument();
  });

  it('says that the words of the sample were recognised beforehand, and uses that record', async () => {
    const recorded = { messages: [], ocrMode: 'x', warnings: [] };
    vi.stubGlobal('fetch', async (path: string) =>
      path.startsWith('/sample/')
        ? { ok: true, blob: async () => FILE, json: async () => recorded }
        : fake.server.fetch(path),
    );
    await openSample();
    await openPage();
    await screen.findByRole('heading', { name: '核对截图里的文字' });
    expect(screen.getByText(/提前用同一个识别程序认好的/)).toBeInTheDocument();
    await expect(vi.mocked(readScreenshot).mock.calls[0][1]!(new Uint8Array())).resolves.toBe(
      recorded,
    );
  });
});

describe('核对', () => {
  it('starts at the first doubtful message and settles it with one key', async () => {
    await openRead();
    expect(strip()).toHaveAccessibleName('材料 3');
    expect(within(strip()).getByText('二').tagName).toBe('MARK');
    press('2');
    expect(editor()).toHaveValue('明天做第一单');
    expect(rows()[2]).toBe('3明天做第一单已核对');
    expect(screen.getByText('材料 3 核对好了')).toBeInTheDocument();
    expect(screen.queryByText(/条没核对/)).not.toBeInTheDocument();

    press('z');
    expect(editor()).toHaveValue('明天做第二单');
    expect(screen.getByText('还有 1 条没核对')).toBeInTheDocument();
  });

  it('asks only whether it is right when there is no other reading', async () => {
    vi.mocked(readScreenshot).mockResolvedValueOnce(
      shotOf([
        [doubt('赁', null), text('口令进群')],
        [doubt('和', ''), text('凭口令')],
      ]),
    );
    await openRead();
    expect(strip()).toHaveTextContent('可能认错。不对就直接改');
    fireEvent.click(button('就是'));
    expect(strip()).toHaveAccessibleName('材料 2');
    fireEvent.click(button('没有'));
    expect(editor()).toHaveValue('凭口令');
  });

  it('links the picture and the list both ways', async () => {
    await openRead();
    fireEvent.click(button('图上第 1 条'));
    expect(strip()).toHaveAccessibleName('材料 1');
    expect(screen.getByRole('button', { name: /老师带着做首单/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: /进群先加/ }));
    expect(button('图上第 2 条')).toHaveAttribute('aria-pressed', 'true');
    press('ArrowDown');
    expect(strip()).toHaveAccessibleName('材料 3');
  });

  it('takes typed words, which settles the doubt they replace', async () => {
    await openRead();
    fireEvent.change(editor(), { target: { value: '明天做第三单' } });
    expect(strip().querySelector('mark')).toBeNull();
    expect(rows()[2]).toBe('3明天做第三单');
    expect(screen.queryByText(/条没核对/)).not.toBeInTheDocument();
  });

  it('splits at the cursor, joins with the one before, drops and puts back', async () => {
    await openRead();
    fireEvent.click(button('图上第 1 条'));
    expect(button('从光标处拆成两条')).toBeDisabled();
    editor().setSelectionRange(2, 2);
    fireEvent.select(editor());
    fireEvent.click(button('从光标处拆成两条'));
    expect(rows().slice(0, 2)).toEqual(['1老师', '2带着做首单']);
    expect(button('图上第 1、2 条')).toBeInTheDocument();

    press('ArrowDown');
    fireEvent.click(button('接到上一条后面'));
    expect(rows()[0]).toBe('1老师带着做首单');

    fireEvent.click(button('不要这条'));
    expect(rows()).toEqual(['1进群先加 wx_****kfmt', '2明天做第二单待核对', '老师带着做首单放回']);
    fireEvent.click(button(/放回$/));
    expect(rows()[0]).toBe('1老师带着做首单');
  });

  it('offers to take off a name that starts every message', async () => {
    vi.mocked(readScreenshot).mockResolvedValueOnce(
      shotOf([[text('学姐\n三科打包')], [text('学姐\n保过')]]),
    );
    await openRead();
    expect(screen.getByText('「学姐」出现在 2 条的开头，像是昵称。')).toBeInTheDocument();
    fireEvent.click(button('都去掉'));
    expect(rows()).toEqual(['1三科打包', '2保过']);
  });

  it('never claims that somebody checked a picture without doubts', async () => {
    vi.mocked(readScreenshot).mockResolvedValueOnce(shotOf([[text('一条')]]));
    await openRead();
    expect(strip()).toHaveTextContent('没有要核对的了');
    expect(screen.queryByText(/已核对|核对过/)).not.toBeInTheDocument();
  });
});

describe('再加一张', () => {
  const add = () =>
    fireEvent.paste(document.body, { clipboardData: { files: [FILE], getData: () => '' } });

  it('puts the new picture below and its messages behind, keeping what was checked', async () => {
    await openRead();
    press('1');
    add();
    await waitFor(() => expect(rows()).toHaveLength(6));
    expect(rows()[2]).toBe('3明天做第二单已核对');
    expect(strip()).toHaveAccessibleName('材料 6');
    // 框跟着图往下移：(2 * 100 + 824 - 4) / 1624
    expect(button('图上第 6 条').style.top).toBe(`${((200 + 824 - 4) / 1624) * 100}%`);
  });

  it('keeps the first picture when the new one cannot be read', async () => {
    await openRead();
    vi.mocked(readScreenshot).mockRejectedValueOnce(new Error('认字超时'));
    add();
    expect(await screen.findByRole('alert')).toHaveTextContent('新加的那张没认出来。认字超时');
    expect(rows()).toHaveLength(3);
    fireEvent.click(button('不加了'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says when it does not fit any more', async () => {
    await openRead();
    vi.mocked(canStack).mockReturnValue(false);
    add();
    expect(await screen.findByText('放不下了，先分析前面这几张')).toBeInTheDocument();
  });
});

describe('开始分析', () => {
  it('sends the messages that are left, and keeps the painted picture for the case', async () => {
    await openRead();
    fireEvent.click(button('图上第 1 条'));
    fireEvent.click(button('不要这条'));
    fireEvent.click(startButton());
    await waitFor(() => expect(path()).toBe('/cases/new1 '));
    expect(
      fake.analyze.mock.calls[0][0].map(({ content, sourceType }) => [content, sourceType]),
    ).toEqual([
      ['进群先加 wx_****kfmt', 'desensitized'],
      ['明天做第二单', 'desensitized'],
    ]);
    const { originals } = useAnalysisStore.getState();
    expect(originals?.picture).toMatchObject({
      url: expect.stringContaining('blob:painted'),
      boxes: [{ y: 100 }, { y: 200 }],
    });
    expect(URL.revokeObjectURL).not.toHaveBeenCalledWith(originals?.picture?.url);
    expect([...fake.server.cases.values()][0].analysisSnapshot.messageOrigins).toEqual([
      '截图第 2 条',
      '截图第 3 条',
    ]);
  });

  it('stops at a message that is empty', async () => {
    await openRead();
    fireEvent.click(button('图上第 1 条'));
    fireEvent.change(editor(), { target: { value: ' ' } });
    fireEvent.click(button('图上第 2 条'));
    fireEvent.click(startButton());
    expect(strip()).toHaveAccessibleName('材料 1');
    expect(strip()).toHaveTextContent('还空着');
    expect(fake.analyze).not.toHaveBeenCalled();
  });

  it('keeps everything that was checked when the analysis fails', async () => {
    fake.analyze.mockRejectedValueOnce(new Error('连不上服务器'));
    await openRead();
    press('2');
    fireEvent.click(startButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '分析没成功，核对好的都还在。连不上服务器',
    );
    expect(rows()[2]).toBe('3明天做第一单已核对');
    fireEvent.click(button('重试'));
    await waitFor(() => expect(path()).toBe('/cases/new1 '));
  });
});
