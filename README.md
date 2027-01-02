# GrayTrace · 黑灰产情报研判工作台

<a href="https://prompt2insight-129-226-157-248.sslip.io"><img src="docs/readme/hero.png" width="100%" alt="每条结论，都有出处。一条蓝线从材料 3 的四处原文出发，经过合规清洗、分类抽取、关系绑定、研判质检四步，接到右边的高危结论「诈骗引流」。没有依据的「该团伙已跨平台运营多年」接不回原文，被标出来。"/></a>

**[在线演示](https://prompt2insight-129-226-157-248.sslip.io)**　｜　**[设计文档](PROJECT_CASE_STUDY.md)**　｜　**[快速开始](#快速开始)**

Python 3.11　FastAPI　LangGraph　React 18　TypeScript　｜　4328 个自动化测试　｜　MIT 许可

## 从一批聊天记录到一份报告

用内置的 6 条样例走一遍：系统提出 5 条疑点，人按 `1` 确认、按 `2` 标成误报，处置清单和报告只收确认过的 4 条。

<img src="docs/readme/demo.gif" width="100%" alt="操作演示：导入 6 条样例，在地图页用键盘逐条判断，材料 5 因为证据不够标成误报，其余 4 条确认，再到处置清单，最后看报告"/>

图上的蓝线是出处。点一条风险，或者图上的账号、关系，下面的蓝条就显示它来自哪条材料、依据是哪几个字。

## 四步流水线

下面是同样 6 条样例跑出来的真实结果，最后一步里的三处错误是故意放进去的。材料 6 的链接和联系方式，在系统里星号后面还有四个字母的代号，图里省掉了。

<img src="docs/readme/steps.png" width="100%" alt="四步流水线和每一步的真实例子：遮掉号码和链接，圈出 21 个实体，连成 8 条关系，逐条核对报告，得到 5 条风险结论"/>

1. **合规清洗**，不用大模型。遮掉手机号、账号和链接；完全一样的只留一条，相近的只计数。代码：[`compliance_clean.py`](backend/agents/compliance_clean.py)
2. **分类抽取**，规则和词库先判，大模型补充实体、调高等级。抽出账号、群组、金额、黑话，判断风险类型和等级。代码：[`classify_extract.py`](backend/agents/classify_extract.py)
3. **关系绑定**，不用大模型。把同一条材料里的实体连成关系，每条关系都挂原文证据。代码：[`cluster_link.py`](backend/agents/cluster_link.py)
4. **研判质检**，联网时由大模型写报告，离线时由规则写。写完逐条核对，标出无证据、与证据不符、敏感泄漏和绝对化的说法。代码：[`report_generate.py`](backend/agents/report_generate.py)、[`report_grounding.py`](backend/agents/report_grounding.py)

四步由 LangGraph 串起来，见 [`backend/graph.py`](backend/graph.py)。

## 几个关键设计

- **证据由代码截取。** 模型只能填证据编号，引文从原文里截。报告里的引文、数字、账号会再和证据核对一遍，对不上的标出来。
- **情报当作不可信输入。** 先脱敏，再进提示词；模型没有任何工具，回复不合固定格式就作废；不访问文本里的链接。
- **规则先行，默认离线。** 风险类型只由规则定。离线又没有缓存时，报告改由规则撰写，并在报告里注明。
- **打了码也认得出是同一个号。** 星号后面跟四个字母的代号，例如 `wx_****kfmt`。同一个号代号相同，能跨材料连起来；代号由服务器的密钥算出，看不出原来的号。没把握的只有星号，不给代号。
- **人判过才进报告。** 系统只提出疑点，每条由人确认或标成误报，没判出的也能人工补上。结案前随时能改判，处理记录只增不改。报告和处置清单只收人认定有风险的。
- **新黑话由人审核。** 疑似新词先进候选区；和已有词几乎一样的自动归并，其余由人决定收录、合并或驳回。

## 界面

顶上四站是一条线：导入、研判、处置、报告。另外三页是案件、黑话词库和采集来源。截图里的人和号都是编的。

**导入** `/import`：贴文字、放 JSON 或 TXT、放聊天截图，或者用样例走一遍。

<img src="docs/screenshots/01-import.png" width="100%" alt="导入页：左边贴聊天记录，中间放聊天截图，下面可以用 6 条样例走一遍，右边是最近的案件"/>

**核对截图** `/import/shot`：认出来的字对着原图一条条核对，可能认错的字会标出来。

<img src="docs/screenshots/02-screenshot.png" width="100%" alt="核对截图页：左边是聊天截图，号码已经盖住；中间问材料 5 里的一个字是「二」还是「一」；右边是认出来的 5 条文字"/>

**研判** `/cases/案件编号`：在地图或列表上看账号、群、链接怎么连，逐条确认风险或标成误报。

<img src="docs/screenshots/03-work.png" width="100%" alt="研判页：地图上选中材料 3，蓝线连到高危账号；下面的蓝条是它的原话和判断理由，有确认风险和误报两个按钮；右边是 5 条风险"/>

**处置** `/cases/案件编号/actions`：要去查的账号、群和链接，可以去掉、复制、导出 CSV，最后结案。

<img src="docs/screenshots/04-actions.png" width="100%" alt="处置页：5 条确认过的风险，每条写着要查的账号、群或链接，以及打码后的原话；右边是处理记录"/>

**报告** `/cases/案件编号/report`：确认过的结论、原话和证据，可以导出 PDF 和 Markdown。

<img src="docs/screenshots/05-report.png" width="100%" alt="报告页：6 条材料里有 5 条有风险，上面是关系地图，下面是每条结论和原话；右边是复核结果和质检结果"/>

**案件** `/cases`：自动保存的案件，可以改名、删除，超过 10 个还能搜索。

<img src="docs/screenshots/06-cases.png" width="100%" alt="案件页：最上面是最该先处理的一条高危，下面 4 个案件各有最高风险、材料数和处理进度"/>

**黑话词库** `/lexicon`：收录的词，和等人审核的新词。

**采集来源** `/sources`：从哪里采、依据是什么，挑一批已采集的内容来分析。

<details>
<summary>键盘怎么用</summary>

- `1`、`2`：选第一个、第二个答案，例如确认风险、误报。问为什么是误报时是 `1` 到 `4`
- `Z`：撤销上一步。`Esc`：取消、收起
- 上、下方向键：换一条材料。焦点在地图上时，左、右、`Home`、`End` 也可以
- `Ctrl + F`：在案件里找账号、群、链接，`Enter` 跳到下一条
- 按住 `Ctrl` 滚动：放大、缩小地图
</details>

## 快速开始

仓库内置样本和分类环节缓存的模型回复，**clone 后可以离线跑通，不需要 API Key**。离线时报告由规则撰写，报告里会注明；联网并配好 API Key 以后，报告由大模型撰写。

截图识别需要另装 tesseract 和中文语言包 chi_sim，不装不影响其他功能。

### 1. 启动后端

```bash
uv sync                    # 安装依赖
./scripts/start-demo.sh    # 离线启动（端口默认 8088）
```

<details>
<summary>其他平台 / 不用脚本启动（含 Windows）</summary>

`start-demo.sh` 只是设环境变量 + 端口检测的便利封装（需 bash）。依赖本身全平台通用：

```bash
# macOS / Linux
LLM_MODEL=deepseek-v4-flash LLM_CACHE_DIR=data/demo/llm_cache LLM_ALLOW_NETWORK=false \
  uv run uvicorn backend.main:app --port 8088
```
```powershell
# Windows PowerShell
$env:LLM_MODEL="deepseek-v4-flash"; $env:LLM_CACHE_DIR="data/demo/llm_cache"; $env:LLM_ALLOW_NETWORK="false"
uv run uvicorn backend.main:app --port 8088
```
</details>

### 2. 启动前端

```bash
cd frontend
pnpm install
pnpm dev
```

打开 Vite 提示的地址 → `/import` 点「用 6 条样例走一遍」，即可看到完整链路。

### 3. 接入大模型（可选）

复制 `.env.example` 为 `.env`，填入 API Key，再用下面的命令重新启动后端，新文本就会调用大模型。联网开关要写在命令里，只写进 `.env` 不起作用。

```bash
LLM_ALLOW_NETWORK=true ./scripts/start-demo.sh
```
```powershell
# Windows PowerShell
$env:LLM_MODEL="deepseek-v4-flash"; $env:LLM_CACHE_DIR="data/demo/llm_cache"; $env:LLM_ALLOW_NETWORK="true"
uv run uvicorn backend.main:app --port 8088
```

### 4. 给别人用之前（可选）

用脚本启动时默认只有自己用：所有浏览器看到同一份案件。给别人访问时先设好这几项：

| 环境变量 | 默认 | 作用 |
|---|---|---|
| `P2I_SHARED_CASES` | 脚本里是 `1`，不用脚本是不共用 | 设成 `0`，每个浏览器只看得到自己的案件，靠 cookie 区分；疑似新词也不再带着原话 |
| `P2I_CODE_SECRET` | 自动生成，存在 `data/cases/.code-secret` | 算代号用的密钥，至少 32 个字符。有几台服务器时要设成同一个；换了以后，新案件里的代号和以前的对不上 |
| `P2I_CASE_TTL_DAYS` | `7` | 案件几天没动过就自动删掉。设 `0` 一直留着 |
| `LEXICON_REVIEW_TOKEN` | 不设 | 审核黑话要填的口令。不设时只能在运行后端的电脑上审核 |

没有账号登录，也没有角色权限。最多存 50 个案件；案件分开时，每个浏览器各 50 个。

### 5. 采集公开来源（可选）

采集是单独的脚本，要手动运行，会联网。采到的内容先打码，再存进 `data/samples/collected/`，「采集来源」那一页只读这里。

```bash
uv run python scripts/collect.py --sources all --limit 5          # 三个公开来源
uv run python scripts/collect.py --sources telegram_export --source-config 你的配置.json
```

| 来源 | `--sources` | 条件 |
|---|---|---|
| ThreatHunter 文章 | `threathunter` | 公开，先查 robots.txt，只存标题和摘要 |
| URLhaus 恶意网址 | `urlhaus` | 公开，先查 robots.txt，网址打码 |
| CERT 通告 | `cert` | 公开，先查 robots.txt，只存标题、日期和网址 |
| 论坛订阅 | `forum_rss` | 公开 RSS，先查 robots.txt，地址写在配置里 |
| Telegram 导出 | `telegram_export` | 要授权：用户自己导出的聊天记录 |
| X 搜索 | `x_api` | 要授权：官方接口，密钥放在 `X_BEARER_TOKEN` |

配置的写法见 [`authorized_sources.example.json`](data/samples/collector_configs/authorized_sources.example.json)。

## 技术栈

| 层 | 选型 |
|---|---|
| **后端** | Python 3.11、FastAPI、LangGraph、Pydantic v2，用 uv 管理 |
| **前端** | TypeScript、React、Vite，界面组件和样式自己写，地图是手写 SVG，用 pnpm 管理 |
| **案件** | SQLite，处理记录单独一张表，只能加、不能改 |
| **接口契约** | 核心实体模型集中在 [`contracts/`](contracts)，用 Pydantic 定义，前端用对应的 TypeScript 类型 |

## 测试

```bash
uv run pytest                  # 后端 3478 个用例，含验收
uv run pytest tests/acceptance # 只跑 19 组验收用例
cd frontend && pnpm test       # 前端 850 个用例
```

## 安全、数据和局限

- 情报文本**先脱敏再处理**：手机号、微信号、QQ、邮箱、链接、银行卡号和身份证号按规则遮蔽，全角字母、「薇信」和汉字写的号码也认。目前还会漏的有：没写明是电话、又不按 3-4-4 分开的手机号，用逗号隔开的手机号，没写明是什么的账号（「客服 728451903」只写了找谁），微信、QQ、Telegram 以外的号（抖音、小红书、快手、陌陌、钉钉、蝙蝠、Line、Skype 等），钱包地址，群后面的英文名，连着写几个号时第二个起的（「群号 728451903、728451904」），分两行写的账号，还有人名
- 疑似新词进候选区，所有人都看得到，也不跟着案件一起删。案件按浏览器分开时只记词、次数和日期；设了 `P2I_SHARED_CASES=1`，大家共用一份案件时，才连着前后各约 30 个字（打过码）一起记
- 只有**脱敏后的文本**会进 prompt；模型没有工具可调用，回复必须符合固定格式，证据编号必须真实存在；**不访问文本里的链接**
- 模型输出**不直接当 HTML 渲染**；每个结论绑定证据，质检层标记无证据、与证据不符、敏感泄漏和绝对化表述。「多年」「大量受害」这类词也会标出来；不含引文、数字、账号的其他说法（例如「头目在境外」）规则查不出来，要靠人工复核
- 数据集 `data/samples/v0/`：65 条开发样本，57 条标注为模拟样本，其余 8 条标注为公开样例或脱敏样本，覆盖 5 类风险（诈骗引流 / 工具贩卖 / 账号交易 / 兼职刷单 / 刷量作弊）。规则是对着这 65 条和自己编的练习消息写的，所以在它们上面的成绩不代表真实准确率
- 不接大模型时，规则在 270 条改规则时没看过的消息上打过一次分：120 条骗人的找到 111 条，150 条平常的误报 6 条，误报多出在新闻和提问上。这些消息是用语言模型编的，比真实聊天整齐，不能当成真实使用时的效果。题目在 [`blind-270.json`](data/samples/recognition/blind-270.json)，用 `uv run python scripts/score_rules.py data/samples/recognition/blind-270.json` 可以重跑
- 换成规则没见过的说法还会漏，例如太短的招揽，或者骗人的话后面接一句「安全吗？不会有事」。**没有判出风险，不等于安全**
- 截图只在自己编的图上测过：28 张、154 条，用 Tesseract 5.4 认对 98.1% 的字，没有用真手机的截图测过。认不准的字会标出来让人核对，也有认错了没标的

更多设计动机、关键决策和指标，见[设计文档](PROJECT_CASE_STUDY.md)。代码以 [MIT](LICENSE) 许可开源。
