#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
if [ "$(supabase --version 2>/dev/null)" != "2.98.2" ] || [ -f "$repo/supabase/.temp/project-ref" ]; then
  echo "Sürüm veya uzak proje bağlantısı kontrolü başarısız; işlem durdu." >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "OrbStack açık olmalı; önce local-start.sh adımını uygulayın." >&2
  exit 1
fi
mkdir -p "$repo/.local"
chmod 700 "$repo/.local"
echo "Yalnız bu projenin yerel test veritabanı yeniden kuruluyor."
if ! supabase db reset --local --no-seed --workdir "$repo" >"$repo/.local/database-reset.log" 2>&1; then
  echo "Yerel migration uygulanamadı: .local/database-reset.log" >&2
  exit 1
fi
supabase status --workdir "$repo" --output json >"$repo/.local/supabase-status.json"
chmod 600 "$repo/.local/supabase-status.json"
npm --prefix "$repo" run check
supabase test db --workdir "$repo"
npm --prefix "$repo" run test:integration
node "$repo/scripts/local-edge-smoke.ts"
echo "Yerel doğrulamalar tamamlandı. Bulut projesinde değişiklik yapılmadı."
