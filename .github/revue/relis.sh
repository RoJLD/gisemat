#!/usr/bin/env bash
# Lance la revue dans le dossier préparé. Claude peut lire ce dossier, et rien d'autre : ni commande, ni écriture, ni réseau.
# Usage : relis.sh <dossier> <resultat.json>
set -euo pipefail
ici=$(cd "$(dirname "$0")" && pwd)
sortie=$(realpath -m "$2")
cd "$1"
claude -p --restricted --safe-mode --strict-mcp-config --no-session-persistence \
  --tools "Read,Grep,Glob" --permission-mode dontAsk --allowedTools "Read,Grep,Glob" \
  --model claude-opus-5-6 --effort high --max-budget-usd 5 \
  --output-format json --json-schema "$(cat "$ici/schema.json")" < "$ici/consigne.md" > "$sortie"
