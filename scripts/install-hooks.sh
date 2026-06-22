#!/usr/bin/env bash
# 把 git hooks 路径切到仓库共享的 .githooks/
# 首次 clone 后跑一次即可。

set -e

cd "$(dirname "$0")/.."
git config core.hooksPath .githooks
chmod +x .githooks/pre-commit

echo "✅ git hooks 已切到 .githooks/（仓库共享）"
echo "   每次 commit 会自动扫描密钥泄露。"
echo "   误报时可 git commit --no-verify 跳过（请群里同步）。"
