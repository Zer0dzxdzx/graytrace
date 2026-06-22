<div align="center">

# 🕵️ GrayTrace

### 黑灰产情报研判 Agent 工作台

把嘈杂、满是黑话的黑灰产情报，<br/>变成 **可脱敏 · 可追溯 · 可复核 · 可导出** 的结构化研判。

<br/>

![Python](https://img.shields.io/badge/Python-3.11-3776AB?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-1C3C3C?style=flat-square)
![React](https://img.shields.io/badge/React-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![AntV G6](https://img.shields.io/badge/AntV_G6-5-1890FF?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-3da639?style=flat-square)
![Tests](https://img.shields.io/badge/tests-885-success?style=flat-square)

**[🌐 在线 Demo](http://prompt2insight-129-226-157-248.sslip.io)**　·　**[📖 设计文档](PROJECT_CASE_STUDY.md)**

<sub>在线 Demo 走内置脱敏样本，主链路缓存秒回 · 无需联网 · 无需 API Key</sub>

<br/>

![风险看板与关系图谱](docs/screenshots/04-dashboard.png)

</div>

---

## ✨ 核心特性

|   |   |
|---|---|
| 🧩 **4-Agent 流水线** | 合规清洗 → 分类抽取 → 聚类绑定 → 研判质检，LangGraph 编排，越往后越收敛 |
| 🛡️ **安全优先** | 情报文本当不可信输入：脱敏后再处理，不拼进 prompt、不执行其中指令、不访问其中链接 |
| 🔗 **证据可追溯** | 每个结论强绑定原文证据；关系图谱节点双向跳转到对应研判报告 |
| ⚡ **非 LLM 优先** | 规则 + 词库 + embedding 前置；缓存命中 **5–32ms** vs 真实 LLM **~5.6s**，主链路 0 token / 0 联网 |
| ♻️ **词库自进化** | 候选区 human-in-the-loop + simhash 去重，更新可解释 / 可回滚 / 可审计 |
| ✅ **工程质量** | 后端 562 + 前端 323 测试，12 条端到端验收用例 |

---

## 🧩 架构

```
原始情报
   │
   ▼
┌──────────────────┐  ① 合规清洗 Compliance     不调大模型 · 纯规则
│  手机号/微信/链接脱敏 → 去重 → 规范化                          │
└──────────────────┘
   │
   ▼
┌──────────────────┐  ② 分类抽取 Classify&Extract  脱敏文本上抽取
│  账号/群组/金额/黑话等实体 + 风险分级                          │
└──────────────────┘
   │
   ▼
┌──────────────────┐  ③ 聚类绑定 Cluster&Link    跨情报关联
│  实体连成关系网络，每条关系挂原文证据 → 证据链                 │
└──────────────────┘
   │
   ▼
┌──────────────────┐  ④ 研判质检 Report&QA       结构化 + 质检兜底
│  生成报告，标记 无证据论断 / 敏感泄漏 / 过度推断               │
└──────────────────┘
   │
   ▼
可复核 · 可导出的研判报告（Markdown / PDF）
```

> **设计哲学**：确定性规则前置 · 大模型只在高价值环节收口 · 越往后越收敛 · 每个结论必须绑定证据。

---

## 🛠️ 技术栈

| 层 | 选型 |
|---|---|
| **编排** | LangGraph |
| **后端** | Python 3.11 · FastAPI · Pydantic v2（uv） |
| **前端** | TypeScript · React · Vite · Ant Design 5 · AntV G6 5（pnpm） |
| **契约** | `contracts/` 单一来源：Pydantic 模型 → 生成 TS 类型，前后端不漂移 |

---

## 📸 界面

| 导入情报 | 关系图谱 | 黑话词库候选区 |
|:---:|:---:|:---:|
| ![](docs/screenshots/01-import.png) | ![](docs/screenshots/03-link.png) | ![](docs/screenshots/05-lexicon.png) |
| **人工复核** | **研判报告** | |
| ![](docs/screenshots/07-review.png) | ![](docs/screenshots/08-report.png) | |

---

## 🚀 快速开始

仓库内置脱敏样本与缓存响应，**clone 即可离线跑通，无需 API Key**。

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
cd frontend && pnpm install
VITE_BACKEND_PORT=8088 pnpm dev
```

打开 Vite 提示的地址 → `/import` 点「载入示例并进入分析流程」，即可看到完整链路。

**③ 真实 LLM（可选）**　复制 `.env.example` 为 `.env` 填入 API Key，设 `LLM_ALLOW_NETWORK=true`，即可对新文本走实时分析。

---

## 🧪 测试

```bash
uv run pytest                  # 后端 562 用例
uv run pytest tests/acceptance # 端到端验收 12 用例
cd frontend && pnpm test       # 前端 323 用例
```

---

## 🔒 安全 & 数据

- 情报文本**先脱敏再处理**，敏感字段（手机号 / 微信号 / 链接）一律遮蔽
- 原始情报**不拼进 prompt**、**不执行其中指令**（防提示注入）、**不访问其中链接**（只字符串抽取）
- 模型输出**不直接当 HTML 渲染**；每个结论绑定证据，质检层标记无证据 / 敏感泄漏 / 过度推断
- 数据集 `data/samples/v0/`：65 条**脱敏**样本，覆盖 5 类风险（诈骗引流 / 工具贩卖 / 账号交易 / 兼职刷单 / 刷量作弊 + 其他）

---

<div align="center">
<sub>更深入的设计动机、关键决策与指标 → <a href="PROJECT_CASE_STUDY.md">PROJECT_CASE_STUDY.md</a></sub>
</div>
