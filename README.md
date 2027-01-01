# GrayTrace · 黑灰产情报研判工作台

<a href="http://prompt2insight-129-226-157-248.sslip.io"><img src="docs/readme/hero.png" width="100%" alt="每条结论，都有出处。一条蓝线从材料 3 的四处原文出发，经过合规清洗、分类抽取、关系绑定、研判质检四步，接到右边的高危结论「诈骗引流」。没有依据的「该团伙已跨平台运营多年」接不回原文，被标出来。"/></a>

**[在线演示](http://prompt2insight-129-226-157-248.sslip.io)**　｜　**[设计文档](PROJECT_CASE_STUDY.md)**　｜　**[快速开始](#快速开始)**

Python 3.11　FastAPI　LangGraph　React 18　TypeScript　｜　1832 个自动化测试　｜　MIT 许可

## 点一条结论，看到它的原文

蓝线是选中内容的出处。点结论或者图上的账号，下面的蓝条就显示它来自哪条材料、依据是哪几个字。

<img src="docs/readme/demo.gif" width="100%" alt="分析看板演示：依次点选材料 5 的结论、账号 wx_****teach31 和材料 3 的结论，图上的蓝线和下方的原文跟着切换"/>

## 四步流水线

下面是内置的 6 条样例跑出来的真实结果，最后一步里的三处错误是故意放进去的。

<img src="docs/readme/steps.png" width="100%" alt="四步流水线和每一步的真实例子：遮掉号码和链接，圈出 21 个实体，连成 8 条关系，逐条核对报告，得到 5 条风险结论"/>

1. **合规清洗**，不用大模型。遮掉手机号、账号和链接；完全一样的只留一条，相近的只计数。代码：[`compliance_clean.py`](backend/agents/compliance_clean.py)
2. **分类抽取**，规则和词库先判，大模型补充实体、调高等级。抽出账号、群组、金额、黑话，判断风险类型和等级。代码：[`classify_extract.py`](backend/agents/classify_extract.py)
3. **关系绑定**，不用大模型。把同一条材料里的实体连成关系，每条关系都挂原文证据。代码：[`cluster_link.py`](backend/agents/cluster_link.py)
4. **研判质检**，联网时由大模型写报告，离线时由规则写。写完逐条核对，标出无证据、与证据不符、敏感泄漏和绝对化的说法。代码：[`report_generate.py`](backend/agents/report_generate.py)、[`report_grounding.py`](backend/agents/report_grounding.py)

四步由 LangGraph 串起来，见 [`backend/graph.py`](backend/graph.py)。

## 几个关键设计

- **证据由代码截取。** 模型只能填证据编号，引文从原文里截。报告里的引文、数字、账号会再和证据核对一遍，对不上的标出来。
- **情报当作不可信输入。** 先脱敏，再进提示词；模型没有任何工具，回复不合固定格式就作废；不访问文本里的链接。
- **规则先行，默认离线。** 风险类型只由规则定。离线又没有缓存时，报告改由规则撰写，并在开头注明。
- **新黑话由人审核。** 疑似新词先进候选区；和已有词几乎一样的自动归并，其余由人决定收录、合并或驳回。

## 界面

<table>
<tr>
<td width="50%"><b>导入情报</b><br/><a href="docs/screenshots/01-import.png"><img src="docs/screenshots/01-import.png" alt="导入情报页面截图"/></a></td>
<td width="50%"><b>关系绑定</b><br/><a href="docs/screenshots/03-link.png"><img src="docs/screenshots/03-link.png" alt="关系绑定页面截图"/></a></td>
</tr>
<tr>
<td width="50%"><b>分析看板</b><br/><a href="docs/screenshots/04-dashboard.png"><img src="docs/screenshots/04-dashboard.png" alt="分析看板页面截图"/></a></td>
<td width="50%"><b>研判报告</b><br/><a href="docs/screenshots/08-report.png"><img src="docs/screenshots/08-report.png" alt="研判报告页面截图"/></a></td>
</tr>
<tr>
<td width="50%"><b>人工复核</b><br/><a href="docs/screenshots/07-review.png"><img src="docs/screenshots/07-review.png" alt="人工复核页面截图"/></a></td>
<td width="50%"><b>候选黑话</b><br/><a href="docs/screenshots/05-lexicon.png"><img src="docs/screenshots/05-lexicon.png" alt="候选黑话页面截图"/></a></td>
</tr>
</table>

## 快速开始

仓库内置样本和分类环节缓存的模型回复，**clone 后可以离线跑通，不需要 API Key**。离线时报告由规则撰写，报告开头会注明；联网并配好 API Key 以后，报告由大模型撰写。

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

打开 Vite 提示的地址 → `/import` 点「跑一遍样例」，即可看到完整链路。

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

## 技术栈

| 层 | 选型 |
|---|---|
| **后端** | Python 3.11、FastAPI、LangGraph、Pydantic v2，用 uv 管理 |
| **前端** | TypeScript、React、Vite、Ant Design 5，关系图谱是手写 SVG，用 pnpm 管理 |
| **接口契约** | 核心实体模型集中在 [`contracts/`](contracts)，用 Pydantic 定义，前端用对应的 TypeScript 类型 |

## 测试

```bash
uv run pytest                  # 后端 1279 个用例，含验收
uv run pytest tests/acceptance # 只跑 19 组验收用例
cd frontend && pnpm test       # 前端 553 个用例
```

## 安全、数据和局限

- 情报文本**先脱敏再处理**：手机号、微信号、QQ、邮箱、链接、银行卡号和身份证号按规则遮蔽。全角字母的账号、谐音「薇信」、汉字写的号码目前还会漏
- 只有**脱敏后的文本**会进 prompt；模型没有工具可调用，回复必须符合固定格式，证据编号必须真实存在；**不访问文本里的链接**
- 模型输出**不直接当 HTML 渲染**；每个结论绑定证据，质检层标记无证据、与证据不符、敏感泄漏和绝对化表述。「多年」「大量受害」这类词也会标出来；不含引文、数字、账号的其他说法（例如「头目在境外」）规则查不出来，要靠人工复核
- 数据集 `data/samples/v0/`：65 条开发样本，57 条标注为模拟样本，其余 8 条标注为公开样例或脱敏样本，覆盖 5 类风险（诈骗引流 / 工具贩卖 / 账号交易 / 兼职刷单 / 刷量作弊）。规则就是对着这 65 条写的，所以在它们上面的成绩不代表真实准确率
- 规则只认得见过的说法，换成没见过的话术多半认不出；**没有判出风险，不等于安全**

更多设计动机、关键决策和指标，见[设计文档](PROJECT_CASE_STUDY.md)。代码以 [MIT](LICENSE) 许可开源。
