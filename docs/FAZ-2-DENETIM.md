# Faz 2 kapsamlı son denetim — 8 Aralık 2026

Başlangıç: fe24a2c, v2-gelistirme. Kullanıcının isteği üzerine hesap, görev seçimi, parametre mirası, API doğrulaması, yetki, SQL kilitleri, kesinleştirme ve Faz 3 ekran bağlantıları birlikte incelendi. Bu belge mevcut altyapı denetimidir; henüz yazılmamış ekranların veya bağlanmamış gerçek Plane verisinin teslim raporu değildir.

## Bulunan ve düzeltilen kusurlar

| Bulgu | Önceki sonuç | Düzeltme ve kanıt |
|---|---|---|
| Enum alanlarında örtük metin dönüşümü | Tek elemanlı dizi, fixedFeeMode/direction/errorCode alanında geçerli metin gibi doğrulanabiliyordu. Bazı istekler ancak daha alt katmanda hata veriyordu. | Yalnız gerçek dizge değerler kabul edilir. Ücret, düzeltme ve aktarım yolları ayrı karşı örneklerle sınandı. |
| JSON medya türünde önek kontrolü | application/jsonx da JSON olarak kabul ediliyordu. | Medya türü tam eşleşir; application/json; charset=utf-8 geçerlidir. |
| Tamamlanmış görevde bütün tarihler eksik | Başlangıç tarihi de yoksa missing_completion_date kontrolü üretilmiyordu. | Tarihi belirsiz tamamlanmış görev yalnız kronolojik ilk açık ayın kontrolüne alınır. Süreli yaprak görev kapanışı engeller; tarih/ay/saat uydurulmaz. Etiketsiz görev yine yalnız çalışan bildirimi, atamasız etiketsiz görev görünmez. |
| Aktif hesap kadrosu dışında kalan kişinin düzeltmesi | Düzeltme kayıtlı kalırken kişi hesapta yoksa tutar atlanıp kapanış mümkün olabiliyordu. | adjustment_member_not_active engeli üretilir. Yönetici kadro durumunu veya açık düzeltmeyi çözmeden kapanamaz. Sıfır saatli aktif çalışan bu durumdan farklıdır; onun düzeltmesi ayrı kalem olarak hesaba girer. |
| Başarılı aktarımı NULL gövdeyle tekrar çağırma | SQL üç değerli mantığında <> karşılaştırması NULL verdiğinden istek başarı sayılabiliyordu; saklanan kaynak değişmiyordu. | Yeni migration IS DISTINCT FROM kullanır. Boş/farklı gövde reddedilir, aynı gövde tekrarında sürüm değişmez. |

Kusurlar fe24a2c tabanında mevcuttu. Önce başarısız regresyon testleriyle üretildi, ardından düzeltildi. Ortak doğrulama biçimleri, kardeş enum alanları, SQL karşılaştırmaları ve hata yakalama yolları da arandı. Eski migration geçmişi değiştirilmedi; çalışan fonksiyonu yenileyen 20261208000500_import_replay_guard.sql eklendi. Fonksiyonun mevcut erişim izinleri korunur.

## Denetlenen korumalar

- Tek para hesaplama kaynağı, BigInt kuruş/saat aritmetiği, bağımsız Decimal beklenenleri, 0 saat istisnası, 180/220 sınırları, değişken ücret/KDV ve parasal düzeltmeler mevcut testlerle doğrulandı. Formül değiştirilmedi.
- Tamamlanma ayı, İstanbul tarihi, üst/alt görev, eski/çakışan/etiketsiz etiketler, aynı kimlikte çift sayım, ödenmiş görev ve geç görev seçimleri gözden geçirildi. Başlangıç tarihi hesap ayının yerine geçirilmedi.
- Çalışan/yönetici ayrımı Auth metadata alanlarından alınmaz. Güncel izin kaydı tekrar okunur; tarayıcı rolleri özel tablolara ve servis RPC'lerine erişemez.
- Ayar yazma, aktarım ve kesinleştirmede ortak sürüm/kilit yaklaşımı; değişmez kesin döküm, tek görev ödeme kaydı, tekrar istek ve transaction geri alma denetlendi.
- JSON boyut sınırı, CORS, genel hata cevapları, sunucu secrets sınırı, yerel dosya ignore kuralları ve shell sözdizimi kontrol edildi.

## Çalıştırılan doğrulamalar

| Komut / kapsam | Sonuç |
|---|---|
| npm run check: Prettier + TypeScript | PASS |
| Aynı komutta çekirdek/servis testleri | 186/186 PASS |
| Aynı komutta PGlite SQL testleri | 12/12 PASS |
| npm run test:integration: gerçek yerel Auth/PostgreSQL/PostgREST | 7/7 PASS |
| npm audit --json | Bildirilen güvenlik açığı 0 |
| git diff --check; scripts/*.sh için bash -n | PASS |

Bu turda toplam 205 test geçti. Gerçek PostgreSQL testi yeni migration'ı geçici, ayrı test veritabanına da uyguladı; NULL aktarım tekrarı ve kadro dışı düzeltmeyle kapanışın 409 reddi doğrulandı. Eşzamanlı iki kapanış, aktarım/kapanış yarışı ve herkese açık kayıt yasağı da geçti. Testlerin kendi oluşturduğu veritabanları ve Auth kimlikleri kendi temizleme akışından geçti; kullanıcının proje sonuna bıraktığı genel temizlik yapılmadı.

Önceki 8 pgTAP ve Edge worker smoke sonucu bu turda yeniden çalıştırılmış gibi sayılmadı. Yeni migration yerel ana uygulama veritabanına veya buluta uygulanmadı; sonraki doğal kurulum durağında diğer migration'larla birlikte kullanıcı uygulayacak. Bu test için yeniden reset/komut çalıştırması kullanıcıdan istenmiyor.

## Sonraki fazın açık işleri

Mevcut denetimde açık bırakılmış doğrulanmış kusur yoktur. Sıfır hata veya tüm sistemin canlıya hazır olduğu garantisi verilmez. Şu işler henüz uygulanmadığı için test edilmiş sayılmaz:

1. Faz 3: Güvenli başlangıç/dönem cevabı, takvim için görev alanları, gerçek aktarım zamanı, ay içi ücret açıklaması, atomik title-ad/bedel kaydı ve toplu atama; ardından gerçek çalışan/yönetici ekranları ve tarayıcı doğrulamaları. Ayrıntı: [FAZ-3-KAPSAM.md](FAZ-3-KAPSAM.md).
2. Yerel Faz 3 tesliminden sonra kullanıcıyla bulut Supabase SQL/Auth/rol/secrets/Edge kurulumu ve yayın ortamında erişim kontrolü.
3. Faz 4: Gerçek Plane sözleşmesi/sayfalama/anahtar yetkisi, gerçek veri boyutu, V1 Kasım arşivi ve ödenmiş görev kimlikleri, Aralık geçişi, günlük aktarım. Geçiş doğrulanmadan migration_ready açılmaz.
4. Faz 5: Canlıya hazırlık, Pages yayını, kullanıcı kabulü ve en son yerel temizlik.

Gerçek verinin hiç eksik çekilmediği ve yeni ekranların görsel/erişilebilirlik ölçütlerini karşıladığı ancak ilgili fazlarda ölçülebilir; mevcut altyapı testleri bunların yerine geçmez.

## Kontrol edilen resmi kaynaklar

- PostgreSQL NULL karşılaştırmaları ve IS DISTINCT FROM: https://www.postgresql.org/docs/current/functions-comparison.html
- Supabase Edge yetkilendirmesi: https://supabase.com/docs/guides/functions/auth
- Supabase RLS ve servis anahtarının yetkileri: https://supabase.com/docs/guides/database/postgres/row-level-security
