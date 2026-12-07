# Faz 2 teslim raporu

Tarih: 2026-12-08 00:15 Europe/Istanbul. Dal: v2-gelistirme. Başlangıç commit'i: 6d6c1f9. Durum: yerel uygulama ve testler tamamlandı; kullanıcı incelemesi, commit ve push bekleniyor.

## Teslim edilen davranış

- Özel veritabanı şemasında 14 tablo, dört sürümlü migration; açık erişim yerine RLS/ACL ve sunucuya ayrılmış RPC izinleri.
- Ortak çalışan hesabıyla ekip dökümlerinin okunması; ayrı yönetici hesabıyla ayar, atama, düzeltme, önizleme ve kesinleştirme işlemleri.
- Supabase Auth doğrulaması ve her istekte güncel allowlist/rol denetimi; metadata değişikliğiyle veya eski tokenla rol yükseltilemez.
- Sürümlü kişi/title/varsayılan ücretler, ortak hedef/tolerans ve dönemsel atamalar. Ayar önizlemesi gerçek DB kısıtlarından geçip geri alınır; kayıt veya veri sürümü bırakmaz.
- Tek TypeScript çekirdeğiyle sunucuda hesap; worker cevabına ham çekim/gelecek parametreler aktarılmaz. Ay sürerken nihai kesinti/fatura gizlenir.
- Yöneticiye gösterilen hesap review kaydıyla mühürlenir. Aynı girdi sürümü, ay sırası, takvim, kaynak ve hesap engelleri doğrulanmadan kapanmaz.
- Döküm, global ödenmiş görev anahtarları, kapalı dönem ve audit aynı transaction içinde yazılır. Aynı istek ikinci ödeme üretmez; yarım hata bütün kapanışı geri alır.
- Kesin döküm ve kapalı dönemin para kayıtları uygulama/otomasyon yollarından değiştirilemez. Yeni ayar eski dökümü yeniden hesaplatmaz.
- İç aktarım ayrı anahtara sahiptir. Başarısız aktarım önceki doğru kaynağı korur; kesilen job 30 dakika sonunda sonraki job tarafından devralınabilir.
- Saltlı giriş sayacı, JSON boyut sınırı, köken kontrolü, güvenli hata yanıtları ve yerel kurulum/test betikleri.

## Kabul senaryoları ve kanıt

| Alan | Kanıt / sonuç |
|---|---|
| Biçim/tip | npm run check: Prettier ve tsc PASS; Deno giriş dosyası dar tip yüzeyiyle ayrıca kapsanıyor |
| Hesap/servis regresyonu | npm test: 180/180 PASS |
| SQL transaction/erişim | npm run test:database: PGlite 10/10 PASS |
| Gerçek Supabase şeması | Kullanıcı local-verify.sh: pgTAP 8/8 PASS |
| Gerçek Auth | npm run test:integration: çalışan/admin/allowlist dışı/devre dışı hesap ve metadata denetimi PASS |
| Gerçek servis RPC | Aynı fonksiyona service çağrısı geçer; kullanıcı JWT'siyle doğrudan çağrı reddedilir |
| İki aynı kapanış | Ayrı bağlantılarla iki eşzamanlı istekten biri kapanış, diğeri aynı sonuç; tek döküm ve tek global görev kaydı |
| İki farklı kapanış | Aynı sürümü kullanan iki sekmeden yalnız biri başarılı |
| Aktarım-kapanış yarışı | Gerçek kilitte bekleyen bağlantı gözlemlenerek eski sürüm kapanışı reddedildi |
| Herkese açık signup | Email girişi açıkken signup_disabled ile yeni kayıt reddedildi |
| Gerçek Edge worker | Kullanıcı local-edge-smoke.ts: ortak TypeScript kaynakları paketlendi; girişsiz istek 401 |
| Ara commit ölçümü | HEAD arşivi geçici kopyaya çıkarıldı; üç grup sırayla eklendi. 155+10, 180+10, 180+10 PASS; stash/commit yapılmadı |
| Bağımlılıklar | Üretim bağımlılığı yok; dev bağımlılıkları lockfile ile sabit. Kurulum anında npm denetimi 0 bilinen açık |

Gerçek bütünleşme testleri rastgele yerel Auth kullanıcıları ve geçici efor_test_* veritabanlarıyla yürütüldü. Geçici DB'de yalnız Auth kimliği FK'sını karşılayan dar fixture bulunur; JWT/parola doğrulaması gerçek yerel Auth servisine gider. Ayrı bağlantı yarışları PGlite üzerinde değil, yerel PostgreSQL üzerinde çalıştı. Edge smoke yalnız paketleme ve girişsiz reddetme kanıtıdır; bütün yönetici yollarının Edge üstünde üretim turu yapıldığı iddia edilmez.

## Özdenetim ve kapanan bulgular

1. Mevcut kullanıcıların girişi kapalı kalıyordu. Yerel CLI email ayarı sağlayıcıyı da kapattığından düzeltildi; genel kayıt kapalı kalır. Gerçek signup reddi regresyonu eklendi.
2. SQL test taşıyıcısı raw forbidden hatasını 500'e çeviriyordu. PostgREST ve SQL test yolu ortak databaseError sözleşmesine bağlandı; 403 iki hata biçiminde doğrulandı.
3. Auth hazırlığı başarısızsa test kullanıcısı takip listesine girmeyebiliyordu. Kullanıcı kimliği girişten önce kaydedilir; cleanup takibi korundu.
4. Dönem açarken bir ay atlanması, en eski açık ay kontrolünü eksik bırakabilirdi. Önceki ay kaydı şartı getirildi; regression testi geçti.
5. Job kesilirse kaynak running durumunda kalabiliyordu. Süre aşımı ve eski run'ın yeni job üstüne yazamaması test edildi.

Bağımsız ajan incelemesi yapılmadı; özdenetim, birim/SQL testleri ve gerçek yerel bütünleşme uygulandı.

## Sınırlar ve sonraki adım

- Supabase bulutu değiştirilmedi; MCP, gerçek hesap, secret, gerçek ücret veya Plane anahtarı kullanılmadı. Bulut kurulumunu kullanıcı adım adım yapacak.
- Arayüz Faz 3'tedir. Bu teslimde tarayıcı/mobil/WCAG turu uygulanabilir değildir; sunucu yetki sınırları test edilmiştir.
- Plane gece aktarımı, manuel yenilemenin otomasyona bağlanması ve gerçek Kasım/Aralık veri geçişi Faz 4'tedir. migration_ready başlangıçta false: gerçek geçiş olmadan kapanış engellenir.
- Kasım gerçek arşivi okunup taşınmadı; eski V1 uygulaması ve arşivi değiştirilmedi. Testte yalnız sentetik Kasım fixture'ı kullanıldı.
- Kaynak payload boyutu, aktarım lease süresi ve Free veri hacmi gerçek kaynakla Faz 4'te ölçülecek.
- Fiziksel DB sahibi şemayı değiştirebilir. Kilit, uygulama/otomasyon korumasıdır; platform sahibine karşı kriptografik garanti değildir.
- Yerel proje, test ortamı ve bu çalışmaya ait geçici kayıtların son temizliği kullanıcıyla kararlaştırılan son adımda yapılacak. Karşı bilgisayara devir/eşitleme yapılmadı.

## Commit planı

| Sıra | Başlık | Dosya | Doğrulama |
|---|---|---:|---|
| 1 | feat(veritabani): dönem ve ücret kayıt altyapısı eklendi | 17 | 155 çekirdek/servis + 10 SQL |
| 2 | feat(yetki): ortak giriş ve yönetici servisleri eklendi | 8 | 180 çekirdek/servis + 10 SQL |
| 3 | feat(dogrulama): Supabase bütünleşme testleri eklendi | 13 | 180 çekirdek/servis + 10 SQL; gerçek yerel test akışı |

Paylaşılan repository.ts istemci/hata sözleşmesi ilk gruptadır; sonraki rol servisleri bu temeli kullanır. Son gruptaki bu rapor ve güncel durum metinleri ölçümden sonra eklendi/güncellendi; uygulama kodu değişmedi. Kesin dosyalar:

### Grup 1

- `.gitignore`
- `package.json`
- `package-lock.json`
- `tsconfig.json`
- `src/server/repository.ts`
- `src/server/state.ts`
- `src/server/calculation.ts`
- `tests/fixtures/server-state.ts`
- `tests/server/calculation.test.ts`
- `tests/database/support.ts`
- `tests/database/database.test.ts`
- `supabase/config.toml`
- `supabase/tests/database/access.test.sql`
- `supabase/migrations/20261207000100_core.sql`
- `supabase/migrations/20261207000200_api.sql`
- `supabase/migrations/20261207000300_finalize.sql`
- `supabase/migrations/20261207000400_setting_preview.sql`

### Grup 2

- `.env.example`
- `src/server/api.ts`
- `src/server/commands.ts`
- `src/server/settings.ts`
- `tests/server/api.test.ts`
- `types/edge-runtime.d.ts`
- `supabase/functions/efor-api/deno.json`
- `supabase/functions/efor-api/index.ts`

### Grup 3

- `README.md`
- `docs/FAZ-PLANI.md`
- `docs/FAZ-2-KAPSAM.md`
- `docs/FAZ-2-DOGRULAMA.md`
- `docs/YEREL-SUPABASE.md`
- `docs/SUNUCU-API.md`
- `tests/integration/local.test.ts`
- `scripts/local-continue.sh`
- `scripts/local-edge-smoke.ts`
- `scripts/local-restart.sh`
- `scripts/local-start.sh`
- `scripts/local-verify.sh`
- `docs/FAZ-2-TESLIM.md`
