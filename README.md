<div align="center">

# 🕵️ GrayTrace

### 黑灰产情报研判工作台

把嘈杂、满是黑话的黑灰产情报，<br/>变成 **可脱敏 · 可追溯 · 可复核 · 可导出** 的结构化研判。

<br/>

![Python](https://img.shields.io/badge/Python-3.11-3776AB?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-1C3C3C?style=flat-square)
![React](https://img.shields.io/badge/React-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Ant Design](https://img.shields.io/badge/Ant_Design-5-1677FF?style=flat-square&logo=antdesign&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-3da639?style=flat-square)
![Tests](https://img.shields.io/badge/tests-1832-success?style=flat-square)

**[🌐 在线 Demo](http://prompt2insight-129-226-157-248.sslip.io)**　·　**[📖 设计文档](PROJECT_CASE_STUDY.md)**

<sub>Demo 使用内置样本，默认离线运行，不需要 API Key</sub>

<br/>

![风险看板与关系图谱](docs/screenshots/04-dashboard.png)

</div>

---

## ✨ 核心特性

|   |   |
|---|---|
| 🧩 **四步流水线** | 合规清洗 → 分类抽取 → 关系绑定 → 研判质检，用 LangGraph 编排；其中两步会用到大模型 |
| 🛡️ **安全优先** | 情报文本当不可信输入：先脱敏，再进 prompt；模型没有任何工具，回复不合固定格式就作废；不访问文本里的链接 |
| 🔗 **证据可追溯** | 引用由代码从原文截取，模型只能填证据编号；报告里的引文、数字、账号会再和证据核对一遍，对不上的标出来 |
| ⚡ **规则先行，默认离线** | 规则和词库先判断，风险类型只由规则定；模型用来补充实体、调高等级和撰写报告。离线又没有缓存时，报告改由规则撰写并注明 |
| ♻️ **词库人工审核** | 疑似新黑话先进候选区；和已有词几乎一样的自动归并，其余由人决定收录、合并或驳回 |
| ✅ **工程质量** | 后端 1279 + 前端 553 个自动化测试，其中 19 组是验收用例 |

---

## 🧩 架构

```
原始情报
   │
   ▼
┌──────────────────┐  ① 合规清洗 Compliance     不调大模型 · 纯规则
│  手机号/微信/链接脱敏 → 完全一样的只留一条，相近的只计数        │
└──────────────────┘
   │
   ▼
┌──────────────────┐  ② 分类抽取 Classify&Extract  脱敏文本上抽取
│  账号/群组/金额/黑话等实体 + 风险分级                          │
└──────────────────┘
   │
   ▼
┌──────────────────┐  ③ 关系绑定 Link             不调大模型 · 纯规则
│  同一条材料里的实体连成关系，每条关系都挂原文证据              │
└──────────────────┘
   │
   ▼
┌──────────────────┐  ④ 研判质检 Report&QA       结构化 + 质检兜底
│  生成报告，标记 无证据 / 与证据不符 / 敏感泄漏 / 绝对化表述     │
└──────────────────┘
   │
   ▼
可复核 · 可导出的研判报告（Markdown / PDF）
```

> **设计原则**：规则先行 · 大模型只做补充和撰写 · 每个结论必须绑定证据 · 拿不准的交给人。

---

## 🛠️ 技术栈

| 层 | 选型 |
|---|---|
| **编排** | LangGraph |
| **后端** | Python 3.11 · FastAPI · Pydantic v2（uv） |
| **前端** | TypeScript · React · Vite · Ant Design 5 · 手写 SVG 关系图谱（pnpm） |
| **契约** | 核心实体模型集中在 `contracts/`（Pydantic），前端用对应的 TS 类型 |

---

## 📸 界面

| 导入情报 | 关系图谱 | 黑话词库候选区 |
|:---:|:---:|:---:|
| ![](docs/screenshots/01-import.png) | ![](docs/screenshots/03-link.png) | ![](docs/screenshots/05-lexicon.png) |
| **人工复核** | **研判报告** | |
| ![](docs/screenshots/07-review.png) | ![](docs/screenshots/08-report.png) | |

---

## 🚀 快速开始

仓库内置样本和分类环节缓存的模型回复，**clone 后可以离线跑通，不需要 API Key**。离线时报告由规则撰写，报告开头会注明；联网并配好 API Key 以后，报告由大模型撰写。

截图识别需要另装 tesseract 和中文语言包 chi_sim，不装不影响其他功能。

**① 后端**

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

**② 前端**

```bash
cd frontend
pnpm install
pnpm dev
```

打开 Vite 提示的地址 → `/import` 点「跑一遍样例」，即可看到完整链路。

**③ 真实 LLM（可选）**　复制 `.env.example` 为 `.env`，填入 API Key，再用下面的命令重新启动后端，新文本就会调用大模型。联网开关要写在命令里，只写进 `.env` 不起作用。

```bash
LLM_ALLOW_NETWORK=true ./scripts/start-demo.sh
```
```powershell
# Windows PowerShell
$env:LLM_MODEL="deepseek-v4-flash"; $env:LLM_CACHE_DIR="data/demo/llm_cache"; $env:LLM_ALLOW_NETWORK="true"
uv run uvicorn backend.main:app --port 8088
```

---

## 🧪 测试

```bash
uv run pytest                  # 后端 1279 个用例，含验收
uv run pytest tests/acceptance # 只跑 19 组验收用例
cd frontend && pnpm test       # 前端 553 个用例
```

---

## 🔒 安全 & 数据

- 情报文本**先脱敏再处理**：手机号、微信号、QQ、邮箱、链接、银行卡号和身份证号按规则遮蔽。全角字母的账号、谐音「薇信」、汉字写的号码目前还会漏
- 只有**脱敏后的文本**会进 prompt；模型没有工具可调用，回复必须符合固定格式，证据编号必须真实存在；**不访问文本里的链接**
- 模型输出**不直接当 HTML 渲染**；每个结论绑定证据，质检层标记无证据、与证据不符、敏感泄漏和绝对化表述。「多年」「大量受害」这类词也会标出来；不含引文、数字、账号的其他说法（例如「头目在境外」）规则查不出来，要靠人工复核
- 数据集 `data/samples/v0/`：65 条开发样本，57 条标注为模拟样本，其余 8 条标注为公开样例或脱敏样本，覆盖 5 类风险（诈骗引流 / 工具贩卖 / 账号交易 / 兼职刷单 / 刷量作弊）。规则就是对着这 65 条写的，所以在它们上面的成绩不代表真实准确率
- 规则只认得见过的说法，换成没见过的话术多半认不出；**没有判出风险，不等于安全**

---

<div align="center">
<sub>更深入的设计动机、关键决策与指标 → <a href="PROJECT_CASE_STUDY.md">PROJECT_CASE_STUDY.md</a></sub>
</div>
