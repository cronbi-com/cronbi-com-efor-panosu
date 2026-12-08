#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
if [ "$(supabase --version 2>/dev/null)" != "2.98.2" ] || [ -f "$repo/supabase/.temp/project-ref" ]; then
  echo "Sürüm veya uzak proje bağlantısı kontrolü başarısız; işlem durdu." >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Önce OrbStack'i açın." >&2
  exit 1
fi
mkdir -p "$repo/.local"
chmod 700 "$repo/.local"
# --no-backup kullanılmaz: bu, proje sonu temizliği veya veri silme adımı değildir.
if ! supabase stop --workdir "$repo" >"$repo/.local/supabase-restart.log" 2>&1; then
  echo "Yerel servisler durdurulamadı: .local/supabase-restart.log" >&2
  exit 1
fi
bash "$repo/scripts/local-start.sh"
