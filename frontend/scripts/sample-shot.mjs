/**
 * 画导入页的样例截图，再让真的识别程序认一遍，把它的原话存在旁边。
 * 这样没装识别程序的服务器也能走完样例，而且结果不是编的。群名、人名、账号、号码全是编的。
 *
 * 先起好带 Tesseract 的后端和 vite，再运行：
 *     node frontend/scripts/sample-shot.mjs http://127.0.0.1:5173
 * Chrome 不在默认位置时，用环境变量 CHROME 指过去。画完后还要看一眼图和 chat.json。
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = fileURLToPath(new URL('../public/sample/', import.meta.url));
const SIZE = { width: 360, height: 590, scale: 3 };

const ASSISTANT = { name: '小助理', color: '#5f7f9f' };
const CHAT = [
  { ...ASSISTANT, text: '老师晚上八点带着做首单体验，名额先到先得' },
  { ...ASSISTANT, text: '公开区不方便细讲，进群先加 wx_demo7788' },
  { name: '我', color: '#6f9a6a', text: '怎么收费？', isMine: true },
  { ...ASSISTANT, text: '押金 200 元，做完当天返 260 元，转到客服 13800001234' },
  // 识别程序在「二」和「一」之间真的拿不准：正好演示怎么核对
  { ...ASSISTANT, text: '明天做第二单，凭记录返 360 元' },
];

const bubble = ({ name, color, text, isMine }) => `
  <div class="row${isMine ? ' mine' : ''}">
    <div class="face" style="background: ${color}">${name[0]}</div>
    <div>${isMine ? '' : `<small>${name}</small>`}<p>${text}</p></div>
  </div>`;

const PAGE = `<!doctype html><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  html { background: #ededed; }
  /* Chrome 的窗口最窄约 500，宽度要自己定 */
  body { width: ${SIZE.width}px; color: #191919; font: 17px/1.45 "Microsoft YaHei", sans-serif; }
  h1 { height: 52px; border-bottom: 1px solid #d9d9d9; font-size: 17px; font-weight: 600; line-height: 52px; text-align: center; }
  time { display: block; padding: 14px 0 6px; color: #8a8a8a; font-size: 13px; text-align: center; }
  small { display: block; margin-bottom: 3px; color: #8a8a8a; font-size: 12px; }
  .row { display: flex; gap: 10px; padding: 8px 12px; }
  .mine { flex-direction: row-reverse; }
  .face { flex: none; width: 40px; height: 40px; border-radius: 5px; color: #fff; line-height: 40px; text-align: center; }
  p { max-width: 246px; padding: 9px 12px; border-radius: 6px; background: #fff; overflow-wrap: anywhere; }
  .mine p { background: #95ec69; }
</style><h1>学习交流群(86)</h1><time>晚上 8:01</time>${CHAT.map(bubble).join('')}`;

const chrome = (...args) =>
  spawn(CHROME, ['--headless=new', '--hide-scrollbars', ...args], { stdio: 'ignore' });

async function draw() {
  const folder = mkdtempSync(join(tmpdir(), 'sample-shot-'));
  const page = join(folder, 'chat.html');
  writeFileSync(page, PAGE);
  await once(
    chrome(
      `--screenshot=${join(OUT, 'chat.png')}`,
      `--window-size=${SIZE.width},${SIZE.height}`,
      `--force-device-scale-factor=${SIZE.scale}`,
      pathToFileURL(page).href,
    ),
    'exit',
  );
  rmSync(folder, { recursive: true });
}

/** 切图、上传用的就是网页里的那套代码，所以和人自己选这张图时一模一样。认完由网页发回来 */
async function read(site) {
  const inbox = createServer().listen(0, '127.0.0.1');
  await once(inbox, 'listening');
  const browser = chrome(
    new URL(`/scripts/sample-read.html?to=${inbox.address().port}`, site).href,
  );
  const timer = setTimeout(() => browser.kill(), 60_000);
  const [request, response] = await Promise.race([
    once(inbox, 'request'),
    once(browser, 'exit').then(() => {
      throw new Error('一分钟还没认出来，看看后端和 vite 起好没有');
    }),
  ]);
  const result = JSON.parse(Buffer.concat(await request.toArray()).toString());
  response.end();
  clearTimeout(timer);
  browser.kill();
  inbox.close();
  return result;
}

const site = process.argv[2];
if (!site) throw new Error('要写上 vite 的地址，比如 http://127.0.0.1:5173');
await draw();
const { answer, preview } = await read(site);
writeFileSync(join(OUT, 'chat.json'), `${JSON.stringify(answer, null, 2)}\n`);
writeFileSync(join(OUT, 'preview.webp'), Buffer.from(preview, 'base64'));
console.log(answer.messages.map(({ text }) => text).join('\n'));
