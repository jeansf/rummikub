#!/usr/bin/env bash
# Gera a página e a envia para o ramo gh-pages, de onde o GitHub Pages serve o jogo.
# SEM_PUSH=1 só monta o ramo local.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

if [ -n "$(git status --porcelain)" ]; then
  echo "Há mudanças sem commit: faça o commit antes de publicar." >&2
  exit 1
fi
npm run build
touch dist/.nojekyll

parent=()
if [ -z "${SEM_PUSH:-}" ] && [ -n "$(git ls-remote origin refs/heads/gh-pages)" ]; then
  git fetch -q origin gh-pages
  parent=(-p "$(git rev-parse FETCH_HEAD)")
fi

# Índice à parte: não mexe nos arquivos nem no que estiver preparado para commit.
index=$(mktemp -u)
trap 'rm -f "$index"' EXIT
GIT_INDEX_FILE=$index git --work-tree=dist add -A -f .
tree=$(GIT_INDEX_FILE=$index git write-tree)
version=$(node -p 'require("./package.json").version')
commit=$(git commit-tree "$tree" "${parent[@]}" -m "Cobogó $version ($(git rev-parse --short HEAD))")
git update-ref refs/heads/gh-pages "$commit"
[ -n "${SEM_PUSH:-}" ] || git push origin main gh-pages
