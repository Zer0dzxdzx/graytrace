# GrayTrace · 黑灰产情报研判 Agent 工作台

> 把嘈杂、满是黑话的黑灰产情报，变成**可脱敏、可追溯、可复核、可导出**的结构化研判。

**在线 Demo**：http://prompt2insight-129-226-157-248.sslip.io
（走内置脱敏样本，主链路缓存秒回，无需联网、无需 API Key）

![风险看板与关系图谱](docs/screenshots/04-dashboard.png)

---

## 这是什么

GrayTrace 是一个面向黑灰产情报研判的 **多 Agent 工作台**。原始情报来源杂、噪音高、黑话隐蔽、人工跟不上；它用一条 **4-Agent 流水线** 把这类文本逐步收敛为结构化结论——而且每一个结论都绑定原文证据、可被人工复核、可导出为处置材料。

核心不是"丢给大模型出结论"，而是一套强调 **可控、可信、扛得住量** 的工程化方案：

- **确定性规则前置**——合规清洗、脱敏、去重不调大模型，纯规则
- **大模型只在高价值环节收口**——非 LLM 优先 + 离线缓存，主路径毫秒级、可复现、零 token
- **每个结论绑定证据**——实体 / 风险 / 关系都挂 `EvidenceItem`，质检层兜底标记"无证据 / 敏感泄漏 / 过度推断"
- **黑话词库自我进化**——Agent 发现的疑似新词进候选区，人工 accept / merge / reject 后由 v0 演进至 v1，既跟得上话术变化又不被误报污染

---

## 核心特性

| | |
|---|---|
| 🧩 **4-Agent 流水线** | 合规清洗 → 分类抽取 → 聚类绑定 → 研判质检，LangGraph 编排 |
| 🛡️ **安全优先** | 情报文本当不可信输入：脱敏后再处理，不拼进 prompt、不执行其中指令、不访问其中链接（防提示注入） |
| 🔗 **证据可追溯** | 每个结论强绑定原文证据；关系图谱节点可双向跳转到对应研判报告 |
| ⚡ **非 LLM 优先** | 规则 + 词库 + embedding 前置；缓存命中 **5–32ms** vs 真实 LLM **~5.6s**，主链路 0 token / 0 联网 |
| ♻️ **自进化词库** | 候选区 human-in-the-loop + simhash 去重，更新可解释 / 可回滚 / 可审计 |
| ✅ **工程质量** | 后端 **562** + 前端 **323** 自动化测试，12 条端到端验收用例 |

---

## 架构

```
原始情报
   │
   ▼
┌─────────────────┐   不调大模型 · 确定性规则
│ ① 合规清洗       │   手机号/微信/链接脱敏遮蔽 → 去重 → 规范化
│  Compliance     │
└────────┬────────┘
         ▼
┌─────────────────┐   在脱敏文本上抽取
│ ② 分类抽取       │   账号/群组/金额/黑话等实体 + 风险分级
│ Classify&Extract│
└────────┬────────┘
         ▼
┌─────────────────┐   跨情报实体关联成关系网络
│ ③ 聚类绑定       │   每条关系挂原文证据 → 证据链
│  Cluster&Link   │
└────────┬────────┘
         ▼
┌─────────────────┐   结构化报告 + 质检层兜底
│ ④ 研判质检       │   标记 无证据论断 / 敏感泄漏 / 过度推断
│  Report&QA      │
└────────┬────────┘
         ▼
  可复核 · 可导出的研判报告（Markdown / PDF）
```

**设计哲学**：确定性规则前置、大模型只在高价值环节收口、越往后越收敛、每个结论必须绑定证据。

---

## 技术栈

**后端** Python 3.11 · FastAPI · LangGraph · Pydantic v2 ·（uv 管理）
**前端** TypeScript · React · Vite · Ant Design 5 · AntV G6 5 ·（pnpm 管理）
**契约** `contracts/` 单一来源（Pydantic 模型 → 生成 TS 类型，前后端不漂移）

---

## 界面

| 导入情报 | 关系图谱 | 黑话词库候选区 |
|---|---|---|
| ![](docs/screenshots/01-import.png) | ![](docs/screenshots/03-link.png) | ![](docs/screenshots/05-lexicon.png) |

| 人工复核 | 研判报告 |
|---|---|
| ![](docs/screenshots/07-review.png) | ![](docs/screenshots/08-report.png) |

---

## 快速开始

### 1. 后端（离线 demo，零 API Key）

仓库内置了脱敏样本与一批缓存的模型响应，主链路无需联网即可跑通：

```bash
# 安装依赖（uv）
uv sync

# 启动后端（自动套用离线缓存环境，端口默认 8088）
./scripts/start-demo.sh
```

> `start-demo.sh` 仅是设置环境变量 + 端口检测的便利封装，需要 bash（macOS / Linux）。
> **其他平台 / 不用脚本**，直接用等价命令启动（依赖本身全平台通用，含 Windows）：
>
> ```bash
> # macOS / Linux
> LLM_MODEL=deepseek-v4-flash LLM_CACHE_DIR=data/demo/llm_cache LLM_ALLOW_NETWORK=false \
>   uv run uvicorn backend.main:app --port 8088
> ```
> ```powershell
> # Windows PowerShell
> $env:LLM_MODEL="deepseek-v4-flash"; $env:LLM_CACHE_DIR="data/demo/llm_cache"; $env:LLM_ALLOW_NETWORK="false"
> uv run uvicorn backend.main:app --port 8088
> ```

### 2. 前端

```bash
cd frontend
pnpm install
VITE_BACKEND_PORT=8088 pnpm dev
```

打开 Vite 提示的地址 → `/import` 点「载入示例并进入分析流程」，即可看到完整链路。

### 3. 真实 LLM（可选）

复制 `.env.example` 为 `.env`、填入自己的 API Key，并设 `LLM_ALLOW_NETWORK=true`，即可对新文本走实时分析。

---

## 测试

```bash
# 后端（562 用例）
uv run pytest

# 端到端验收（12 用例）
uv run pytest tests/acceptance

# 前端（323 用例）
cd frontend && pnpm test
```

---

## 安全说明

本项目处理的是**不可信的灰产情报文本**，全程遵守以下红线：

- 情报文本**先脱敏再处理**，敏感字段（手机号 / 微信号 / 链接）一律遮蔽
- 原始情报**不拼进 system prompt**、**不执行其中的任何指令**（防提示注入）、**不自动访问其中链接**（只做字符串抽取）
- 模型输出**不直接当 HTML 渲染**；每个结论**必须绑定证据**，质检层标记无证据 / 敏感泄漏 / 过度推断
- 仓库内所有样本均为**脱敏示例**，不含真实个人信息

---

## 数据集

- `data/samples/v0/`：65 条脱敏情报样本，覆盖 **5 类风险**——诈骗引流 / 工具贩卖 / 账号交易 / 兼职刷单 / 刷量作弊（+ 其他兜底）
- `data/lexicon/`：黑话词库 v0 + 候选区示例

---

更深入的设计动机、关键决策与指标，见 [PROJECT_CASE_STUDY.md](PROJECT_CASE_STUDY.md)。
