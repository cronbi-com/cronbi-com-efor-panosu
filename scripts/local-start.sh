#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
if [ "$(supabase --version 2>/dev/null)" != "2.98.2" ]; then
  echo "Bu proje için doğrulanacak Supabase CLI sürümü: 2.98.2." >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Önce OrbStack uygulamasını açıp Docker hazır olana kadar bekleyin." >&2
  exit 1
fi
if [ -f "$repo/supabase/.temp/project-ref" ]; then
  echo "Uzak proje bağlantısı bulundu; yerel kurulum durduruldu." >&2
  exit 1
fi
mkdir -p "$repo/.local"
chmod 700 "$repo/.local"
if ! supabase start --workdir "$repo" >"$repo/.local/supabase-start.log" 2>&1; then
  echo "Yerel ortam başlatılamadı. Ayrıntı yalnız .local/supabase-start.log dosyasındadır." >&2
  exit 1
fi
supabase status --workdir "$repo" --output json >"$repo/.local/supabase-status.json"
chmod 600 "$repo/.local/supabase-status.json"
echo "Yerel Supabase hazır. API: http://127.0.0.1:58321; DB portu: 58322."
echo "Anahtarlar yalnız git dışında .local/supabase-status.json içinde tutuldu."
