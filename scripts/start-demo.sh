#!/usr/bin/env bash
# Demo 启动脚本：预设 LLM cache hit 必需的 env，避免演示当天忘设导致全 cache miss。
# 用法：scripts/start-demo.sh [port]
#
# 默认行为：
#   - LLM_MODEL=deepseek-v4-flash（cache 文件就是这个 model 生成的，model 名必须一致）
#   - LLM_CACHE_DIR=data/demo/llm_cache（440 个 cached LLM 响应在这里）
#   - LLM_ALLOW_NETWORK=false（D-007 离线优先，不真打 LLM API）
#   - BATCH_REPORT_SOURCE_SPLIT_LIMIT 不设（默认 10）
#
# 如果需要演示真 LLM（PR-A2 hook 在 cache miss 时不 fire 的场景），临时 export
# LLM_ALLOW_NETWORK=true + 设 API key 后再跑本脚本。

set -euo pipefail

cd "$(dirname "$0")/.."

# ── 默认值：演示场景统一从这里走 ─────────────────────────────────
export LLM_MODEL="${LLM_MODEL:-deepseek-v4-flash}"
export LLM_CACHE_DIR="${LLM_CACHE_DIR:-data/demo/llm_cache}"
export LLM_ALLOW_NETWORK="${LLM_ALLOW_NETWORK:-false}"

PORT="${1:-8088}"

# ── 端口占用检测：demo 当天慌乱时不让 start fail without explanation
if lsof -ti tcp:"${PORT}" >/dev/null 2>&1; then
  EXISTING_PID=$(lsof -ti tcp:"${PORT}" | head -1)
  echo "⚠️  端口 ${PORT} 已被占用 (PID ${EXISTING_PID})"
  echo "  选 1：kill -9 ${EXISTING_PID} 然后重跑本脚本"
  echo "  选 2：换端口跑    ./scripts/start-demo.sh 8089"
  echo "  选 3：直接复用现有进程（前端配 VITE_API_BASE_URL=http://localhost:${PORT}）"
  exit 1
fi

# ── 健康提示 ────────────────────────────────────────────────
echo "▶ Demo backend 启动"
echo "  LLM_MODEL=${LLM_MODEL}"
echo "  LLM_CACHE_DIR=${LLM_CACHE_DIR}  ($(ls "${LLM_CACHE_DIR}" 2>/dev/null | wc -l | tr -d ' ') cached responses)"
echo "  LLM_ALLOW_NETWORK=${LLM_ALLOW_NETWORK}"
echo "  PORT=${PORT}"
echo
echo "前端启动命令（让 vite 代理打到本后端，避免 mock fallback）："
echo "  cd frontend && VITE_BACKEND_PORT=${PORT} pnpm dev"
echo

# ── 候选区 bootstrap 提示（不自动 cp，避免覆盖人工 review 的状态）
if [ ! -f data/lexicon/_pending.json ]; then
  echo "ℹ  data/lexicon/_pending.json 不存在；如需 demo 候选区有内容，先运行："
  echo "     cp data/lexicon/_pending.example.json data/lexicon/_pending.json"
  echo
fi

exec uv run uvicorn backend.main:app --port "${PORT}" --log-level info
