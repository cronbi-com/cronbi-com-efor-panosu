#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
if [ -f "$repo/supabase/.temp/project-ref" ]; then
  echo "Uzak proje bağlantısı bulundu; yalnız yerel ortam için devam edilebilir." >&2
  exit 1
fi
bash "$repo/scripts/local-start.sh"
echo "Yalnız yerel migration'lar uygulanıyor; veritabanı sıfırlanmıyor."
if ! supabase migration up --local --workdir "$repo" >"$repo/.local/web-migration.log" 2>&1; then
  echo "Migration uygulanamadı. .local/web-migration.log dosyasını kontrol edin." >&2
  exit 1
fi
node "$repo/scripts/local-web-prepare.ts"
umask 077
supabase functions serve efor-api --env-file "$repo/.local/functions.env" --workdir "$repo" >"$repo/.local/web-functions.log" 2>&1 &
edge_pid=$!
cd "$repo"
node "$repo/node_modules/vite/bin/vite.js" --host 127.0.0.1 --port 58300 --strictPort >"$repo/.local/web-dev.log" 2>&1 &
web_pid=$!
stop_own_services() {
  kill "$edge_pid" "$web_pid" 2>/dev/null || true
  wait "$edge_pid" "$web_pid" 2>/dev/null || true
}
trap stop_own_services EXIT
trap 'exit 0' INT TERM
ready=0
for attempt in $(seq 1 80); do
  if ! kill -0 "$edge_pid" 2>/dev/null || ! kill -0 "$web_pid" 2>/dev/null; then
    echo "Ekran servisi başlatılamadı. .local/web-functions.log ve web-dev.log dosyalarını kontrol edin." >&2
    exit 1
  fi
  status=$(curl --max-time 2 -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{}' http://127.0.0.1:58321/functions/v1/efor-api/session || true)
  if [ "$status" = "401" ] && curl --max-time 2 -fsS http://127.0.0.1:58300/ >/dev/null 2>&1; then ready=1; break; fi
  sleep 0.25
done
if [ "$ready" != "1" ]; then echo "Yerel servisler zamanında hazır olmadı; .local günlüklerini kontrol edin." >&2; exit 1; fi
echo "Ekran hazır: http://127.0.0.1:58300"
echo "Giriş bilgileri: .local/web-login.txt (yalnız yerel örnek hesaplar)."
echo "Bu terminal açık kalsın. Durdurmak için Ctrl+C; veriler ve Supabase konteynerleri korunur."
while kill -0 "$edge_pid" 2>/dev/null && kill -0 "$web_pid" 2>/dev/null; do sleep 1; done
echo "Bir servis durdu. .local günlüklerini kontrol edin." >&2
exit 1
