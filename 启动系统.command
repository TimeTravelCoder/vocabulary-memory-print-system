#!/usr/bin/env bash
cd "$(dirname "$0")"

echo "正在启动 A4 单词记忆本打印系统..."

if [ -f "server.py" ]; then
    SERVER_DIR="."
elif [ -d "单词打印系统" ]; then
    SERVER_DIR="单词打印系统"
else
    SERVER_DIR="."
fi

cd "$SERVER_DIR"

if command -v python3 >/dev/null 2>&1; then
    python3 server.py
elif command -v python >/dev/null 2>&1; then
    python server.py
else
    echo "============================================================"
    echo "  [错误] 未检测到 Python 环境！"
    echo "  请先安装 Python 3 或将其添加到系统环境变量 PATH 中。"
    echo "============================================================"
    read -n 1 -s -r -p "按任意键退出..."
fi
