#!/usr/bin/env bash
# Range la modification à relire dans un dossier neuf, comme de simples données : rien n'y est exécuté.
# Usage : prepare.sh <base> <tete> <dossier>
set -euo pipefail
base=$1 tete=$2 dossier=$3
mkdir -p "$dossier/code"
git diff --no-ext-diff --no-textconv --no-renames "$base...$tete" -- . ':(exclude)package-lock.json' > "$dossier/modification.diff"
git diff --stat --no-renames "$base...$tete" -- package-lock.json >> "$dossier/modification.diff"
git archive "$tete" | tar -x -C "$dossier/code"
# Un lien pourrait mener hors du dossier ; un fichier de réglages pourrait donner des consignes à Claude.
find "$dossier/code" -type l -delete
find "$dossier/code" \( -name .claude -o -name .mcp.json -o -name 'CLAUDE*.md' -o -name AGENTS.md \) -prune -exec rm -rf {} +
