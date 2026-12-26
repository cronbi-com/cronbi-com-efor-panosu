# Yayın, yedekleme ve geri dönüş

Bu yönerge GitHub Pages ön yüzünü, panelden yayınlanan Supabase Edge fonksiyonunu ve veritabanı kurtarmasını ayrı yönetir. Yayın öncesi gerçek veritabanı yedeği alındı ve ağ erişimi kapalı, ayrı bir yerel PostgreSQL ortamına geri yüklenerek doğrulandı. Pages yayını, kullanıcı tarafından canlı giriş ve ilk GitHub Plane aktarımı doğrulandı. Otomatik veritabanı bakımı ayrıca kurulup ilk çalışması kontrol edilmelidir.

## Yayın ayarları

GitHub Settings → Pages kaynağı **GitHub Actions** olmalıdır. Repository Variables:

| Ad                              | Kullanım                                       |
| ------------------------------- | ---------------------------------------------- |
| `VITE_SUPABASE_URL`             | Üretim projesinin HTTPS adresi                 |
| `VITE_EFOR_API_URL`             | Aynı projenin `/functions/v1/efor-api` adresi  |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Aynı projenin `sb_publishable_` anahtarı       |
| `EFOR_PUBLISH_ENABLED`          | Yayın için tam olarak `true`                   |
| `EFOR_SYNC_ENABLED`             | Canlı kabul bitene kadar `false`; sonra `true` |

Repository Secret `EFOR_INGEST_SECRET`, Supabase Edge secrets içindeki aynı adlı değerle eşleşir. GitHub'dan secret değeri geri okunamaz; ilk başarılı aktarım çalışması bunun kullanımını doğrular. Plane anahtarı ve service key ön yüze veya GitHub'a aktarılmaz.

Supabase `EFOR_ALLOWED_ORIGIN` değeri yayın adresinin yalnız origin kısmıyla eşleşir. Proje Pages adresinin `/repo-adi/` yolu bu değere eklenmez. Edge gateway'in **Verify JWT with legacy secret** seçeneği kapalıdır; uygulama kendi Auth tokenı, güncel hesap rolü ve iç aktarım anahtarı denetimini yapar.

## Yayın sırası

1. `v2-gelistirme` dalındaki commit/push doğrulanır; PR için base `main`, compare `v2-gelistirme` seçilir. CI başarılı olmalı ve üretim ayarları tamamlanmış olmalıdır.
2. Geçerli veritabanı yedeği, manifest ve geri yükleme kontrolü doğrulanır. Dönem geçişi, ücretler ve kaynak bulut karşılaştırmasından geçmiş olmalıdır.
3. Kullanıcı PR'ı inceler ve **Create a merge commit** yöntemiyle birleştirir. Böylece faz commitleri main geçmişinde de ayrı kalır. Birleştirme main push'u üreterek `Pano yayını` workflow'unu başlatır.
4. Actions'ta hem build hem deploy başarılı olmalıdır. `github-pages` ortamındaki yayın adresi açılır. İlk yüklemede HTTPS, JS/CSS/font dosyaları ve giriş ekranı kontrol edilir.
5. Çalışan ve yönetici hesaplarıyla gerçek giriş, rol ayrımı, Kasım kesin arşivi, Aralık görünümü, CSV ve mobil kullanım doğrulanır. Ay içi görünüm nihai fatura olarak sunulmamalıdır. Canlı ayı sırf test için kesinleştirmeyin; kapanış işleminin transaction/yarış/geri alma senaryoları ayrı yerel testlerde doğrulanmıştır.
6. Yönetici yenilemesiyle kaynak durumu ve son başarılı aktarım zamanı kontrol edilir. Eski boy etiketli işler S/M/L kontrolünde kalır; otomatik boy seçilmez.
7. `EFOR_SYNC_ENABLED=true` yapılır. Actions → **Plane gece aktarımı → Run workflow → main** ile ilk çalışma başlatılır; job sonucu, kaynak zamanı ve pano kontrol edilir. Zamanlama `30 21 * * *`, Türkiye saatiyle 00:30'dur; GitHub yoğunluğunda gecikebilir.
8. Son kabulde yayın commit SHA'sı, başarılı Pages/aktarım run bağlantıları ve kullanıcı kabulü git dışında kaydedilir. Son yerel temizlik bu kabulden sonra yapılır.

## Yedek kapsamı ve doğrulama

### GitHub Actions ile yerel bilgisayarsız bakım

`Veritabanı bakımı` workflow'u her gün Türkiye saatiyle 05:17'de takvimi kontrol eder. 8 Aralık 2026 UTC başlangıcına göre beş günde bir yedek, üç günde bir veritabanı sorgusu çalıştırır. `*/5` veya `*/3` ay günü cron'u kullanılmaz; aralık ay/yıl sınırlarında sıfırlanmaz. Manuel çalıştırmada `all`, `backup` veya `ping` seçilir; ilgili etkinleştirme değişkeni yine `true` olmalıdır. İşler yalnız `main` dalında çalışır, PR'larda üretim sırlarına erişilmez.

Repository Variables:

| Ad                       | Değer                                                                                         |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| `EFOR_BACKUP_ENABLED`    | Yedeklemeyi etkinleştirmek için `true`                                                        |
| `EFOR_KEEPALIVE_ENABLED` | Üç günlük sorguyu etkinleştirmek için `true`                                                  |
| `EFOR_DB_HOST`           | Connect → Direct → Session pooler host; mevcut proje `aws-0-eu-central-1.pooler.supabase.com` |
| `EFOR_DB_USER`           | Aynı paneldeki kullanıcı; mevcut proje `postgres.egkfzqzwmpqfiguetoyz`                        |

Repository Secrets:

- `EFOR_DB_PASSWORD`: Supabase **veritabanı parolası**; uygulama giriş şifresi veya API anahtarı değildir.
- `EFOR_BACKUP_PASSPHRASE`: Parola yöneticisinde üretilmiş en az 32 baytlık güçlü, ayrı yedek açma parolası. Satır sonu içermez. GitHub Secret'tan geri okunamadığı için parola yöneticisinde ayrıca saklanır; kaybolursa eski yedekler açılamaz. Rotasyonda eski yedeklerin parolaları saklanır.

İlk kurulumda **Actions → Veritabanı bakımı → Run workflow → main → all** çalıştırılır. `calendar`, `ping`, `backup` ve artifact yüklemesi başarılı olmalıdır. Yalnız `calendar` yeşil olup diğer işler atlandıysa bakım kurulmuş sayılmaz; etkinleştirme değişkenlerini kontrol edin. İlk şifreli artifact indirilip parola yöneticisindeki parola ile açılarak ayrıca doğrulanır; ardından yerel çalışma klasörü kaldırılabilir. Normal işletim için yerel bilgisayar gerekmez.

Veritabanı bağlantısı sürümü/digest'i sabitlenmiş PostgreSQL 17 aracıyla, Session pooler 5432 üzerinden yapılır. Depodaki herkese açık resmi CA sertifikasının SHA-256 değeri doğrulanır; `verify-full` hem sertifika zincirini hem sunucu adını denetler. Bağlantı oturumları salt okunurdur. Ping, `efor_private.runtime_state` üzerinde gerçek sorgudur; boş HTTP isteği değildir. Parolalar komut argümanlarına veya çıktıya yazılmaz, özel pg_dump/psql hata ayrıntıları loglanmaz.

İş, PostgreSQL aracını bağlantıdan önce ayrı bir adımda indirir. İndirme başarısız olursa 15 ve 45 saniye bekleyip yeniden dener. Çıktıdaki hata kodunun anlamı şöyledir:

| Hata kodu | Anlamı |
| --- | --- |
| `image_download_failed` | Araç üç denemede indirilemedi. İş veritabanına ulaşmadı. |
| `container_start_failed` | Araç çalışmaya başlamadı. |
| `database_connection_failed` | Sorgu aracı veritabanına bağlanamadı. |
| `database_tool_failed` | Araç başka bir nedenle hata verdi. `pg_dump` bağlantı hatası da bu kodu verir. |

Yedek `auth`, `public`, `efor_private` şemalarını tek tutarlı `pg_dump` custom snapshot'ında, sahiplik ve ACL'leriyle alır. Rol adları/nitelikleri ve dump SHA-256 içeren manifest pakete eklenir. Dump içindekiler okunarak temel tablolar kontrol edilir. Paket rastgele salt, scrypt (N=32768, r=8, p=1) ve kimlik doğrulamalı Fernet ile şifrelenir; yüklemeden önce açılıp özgün paketle karşılaştırılır. Boyut sınırı 128 MiB'dır; aşılırsa iş başarısız olur. Tam otomatik geri yükleme sınaması yapılmaz; önceki izole geri yükleme kontrolü yeni her yedeğin geri yüklenmiş olduğu anlamına gelmez.

Artifact adı `database-backup-<run_id>-<attempt>`; yalnız `database.tar.gz.enc` ve `SHA256SUMS` yüklenir. Açık dump, manifest, roller veya parolalar artifact'e girmez. Runner geçici açık dosyaları işlem sonunda, şifreli staging dizinini de yüklemeden sonra temizler. Talep edilen saklama süresi **90 gün**; repo/kurum sınırı bunu kısaltabilir. Artifaktlar kalıcı arşiv değildir. Son başarılı yedeğin tarihi düzenli kontrol edilir; çalışma silinirse ilgili artifact de kaybolur. Github schedule gecikebilir/atlanabilir; başarısız işi yeniden çalıştırın veya manuel `backup` başlatın. Public depoda 60 gün repo etkinliği olmazsa GitHub zamanlanmış işleri devre dışı bırakabilir; Actions durumunu kontrol edin.

Şifreli yedeği açmak için geçici bir kurtarma bilgisayarında repoyu indirin, Python sanal ortamında `scripts/backup-requirements.txt` bağımlılığını kurun, artifact ZIP'ini açın ve:

```bash
shasum -a 256 -c SHA256SUMS
python scripts/database-maintenance.py decrypt database.tar.gz.enc database.tar.gz
```

Komut parolayı görünmeden sorar, HMAC doğrulaması geçmezse çıktı üretmez ve mevcut dosyanın üzerine yazmaz. Açılan tar dosyası `application-auth.dump`, `role-names.json`, `manifest.json` içerir. Dump SHA-256 değeri manifestle karşılaştırılır; aşağıdaki uyumlu, ayrı kurtarma hedefi sırası izlenir. Üretime doğrudan restore yapılmaz. Kurtarma bitince açık dosyalar kaldırılır.

Bu otomatik yedek **veritabanı yedeğidir**: Storage nesneleri, Edge secret değerleri ve platform ayarlarını içermez. Edge kaynak kodu repoda bulunur; Edge/Plane özel anahtarlarının ve platform erişimlerinin kurtarma kopyaları parola yöneticisinde tutulmalıdır. Yerel yayın öncesi paket aşağıda açıklanan ek dosyaları içerir; kapsamları aynı değildir.

Üç günlük sorgu, duraklatılmış projeyi otomatik olarak yeniden açmaz ve Free planda duraklatılmamayı garanti etmez. Duraklatılırsa Supabase Dashboard'dan Resume gerekir. Mevcut günlük Plane aktarımı da normal koşullarda veritabanı etkinliği üretir.

Kaynaklar: [Supabase duraklatma davranışı](https://supabase.com/docs/guides/platform/free-project-pausing), [GitHub schedule kısıtları](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule), [artifact saklama sınırları](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository).

### Yayın öncesi bir defalık paket

Free projeler için otomatik günlük yedek varsayılmaz. Yayın öncesi yedek `pg_dump` custom formatıyla `auth`, `public` ve `efor_private` şemalarını kapsar. Bağlantı, paneldeki Session pooler parametreleri ve resmi Supabase CA sertifikasıyla `verify-full` kullanır. Veritabanı şifresi terminalde gizli sorulur; komut geçmişine veya dosyaya yazılmaz. Kaynak işlemleri salt okunurdur.

Yedek paketi git dışında `backups/prepublish-<zaman>/` altında tutulur:

- `application-auth.dump`: Özgün custom archive; Auth kayıtlarını da içerir.
- `source-fingerprints-private.json`: Tablo listesi, satır sayısı/içerik özetleri ve uygulama güvenlik/sequence karşılaştırması.
- `role-names-private.json`: Kurtarma hedefinde gereken rol adları ve ilgili nitelikler; rol parolası içermez.
- `restore-portable-predata.sql`: Yerel motor uyumluluğu için üretilmiş şema ön bölümü.
- `efor-api.js`, özel Edge/Plane yapılandırma kopyaları ve genel bağlantı ayarları: Fonksiyon ve yapılandırma kurtarma girdileri.
- `november-original.json`: Özgün V1 arşivinin baytları.
- `manifest.json`: Git commit'i, dosya boyutları/SHA-256 değerleri ve geri yükleme sonucu.

Bu paket hassas Auth verileri ve özel yapılandırmalar içerir. Dizin izni 0700, dosya izinleri 0600'dür; repo, Actions artifact'i veya sohbet üzerinden paylaşılmaz. Supabase proje ayarları ve platform anahtarları ayrıca panelde yönetilir. Bu yedek Storage API dosyalarını, platformun fiziksel yedeğini veya bir bulut projesinin otomatik klonunu kapsamaz.

Gerçek yedekte tablo içerikleri, uygulama fonksiyonları, RLS, erişim izinleri, trigger ve sequence değerleri geri yüklenen ortamla eşleşti; sahiplikler korundu. Kontrol hedefi yeni ve yalnız bu işe ait bir konteynerdi; ağ erişimi ve yayınlanan portu yoktu. İşlem sonunda konteyner ve diski kaldırıldı. Canlı veritabanına geri yükleme yapılmadı.

## Geri yükleme sırası

1. Manifestteki bütün dosyaların SHA-256 değerlerini doğrulayın. Kaynak commit'i, PostgreSQL sürümünü, şema/rol ihtiyaçlarını ve hedefin kimliğini kaydedin. Önce ayrı, temiz ve uyumlu bir kurtarma hedefi hazırlayın; kullanıcı kabulü olmadan mevcut üretimin üzerine yüklemeyin.
2. Aynı major PostgreSQL sürümünde Supabase rollerini ve gereken extension'ları hazırlayın. `auth` ve uygulama nesnelerinin sahipliklerini koruyabilecek yetki gerekir. Standart yönetilen proje parolasının yerel testteki superuser yetkileriyle aynı olduğunu varsaymayın. Yeni yönetilen hedefte platforma ait Auth şemasıyla çakışmalar önceden çözülmelidir.
3. `pg_restore --list application-auth.dump` ile arşiv içindekileri inceleyin. Hedef motor özgün arşivi destekliyorsa `pg_restore --exit-on-error` kullanılabilir. Hata görmezden gelinerek başarılı sayılmaz.
4. Yerel PostgreSQL, buluta özgü `pg_attver` kolon metaverisini tanımıyorsa özgün arşivi koruyun. Yalnız `pg_restore --section=pre-data --file=-` çıktısındaki tek başına `ALTER TABLE ONLY ... ALTER COLUMN ... SET (pg_attver=<sayı>);` ifadeleri yerel şema türevinden çıkarılır. Fonksiyon gövdeleri, string/comment içerikleri ve diğer kolon seçenekleri korunur. Bütün dump üzerinde genel metin değiştirme uygulanmaz.
5. Bu uyarlamada `restore-portable-predata.sql` önce `psql -X -v ON_ERROR_STOP=1 --file=...` ile yalnız temiz kurtarma hedefine uygulanır. Ardından aynı özgün custom archive'den `pg_restore --section=data --exit-on-error`, sonra `pg_restore --section=post-data --exit-on-error` çalıştırılır. Bağlantı hedefi her adımda açıkça belirtilir. Veri/COPY bölümü yeniden yazılmaz; sahiplik ve ACL komutları korunur.
6. Tablo listesi/içerikleri, geçmiş ödenmiş kimlikler, Kasım arşivi, parametre/atama sürümleri, dönem durumları, audit, sequence değerleri, RLS ve RPC izinleri karşılaştırılır. Fonksiyon/trigger tanımları da kontrol edilir. Eşleşmeyen hedef üretime alınmaz.
7. Edge kodu ve özel ayarlar panelden kurulup iki hesabın giriş/rol ayrımı, arşiv ve güncel hesap yanıtları ayrıca doğrulanır. Yerel dump/restore eşitliği, yeni bir bulut projesindeki Auth/Edge/Pages kabulünün yerine sayılmaz. Yönetilen hedefin sahiplik, Auth sürümü ve platform ayarları ayrıca uyumlu olmalıdır.

`pg_attver` uyarlaması yalnız türetilmiş yerel şemada sınandı; özgün yedeğin SHA-256 değeri değişmedi. Arşiv halen aynı custom formatıyla korunur. Kaynak veri yedekleme sırasında değişirse tutarlı karşılaştırma yeniden yapılmadan yedek başarılı işaretlenmez.

## Ön yüz ve sunucu geri dönüşü

Pages hatasında önce gece işini `EFOR_SYNC_ENABLED=false` ile durdurun. `EFOR_PUBLISH_ENABLED=false` gelecekteki yayınları durdurur; hali hazırda sunulan siteyi kaldırmaz. Önceki başarılı bir Pages çalışması GitHub'ın yeniden çalıştırma süresi içindeyse (ilk çalışmadan itibaren 30 gün), onun commit'i ve mevcut sunucuyla uyumluluğu doğrulanıp **Re-run all jobs** ile aynı sürüm yeniden derlenip yayınlanabilir. Build güncel repository variable'larını kullanır; onların da doğru sürüme ait olduğu doğrulanmalıdır. Alternatif, hatalı ön yüz değişikliğini kullanıcı commit'iyle geri alıp CI sonrası main üzerinden yayınlamaktır. İlk yayında önceki başarılı sürüm yoksa Pages ayarından site geçici olarak yayından kaldırılıp düzeltme hazırlanır.

Edge hatasında bilinen uyumlu Git commit'inden `npm run bundle:dashboard` ile tek dosya yeniden üretilir; mevcut `efor-api` panel kodu bu paketle yayınlanır. Manifest/hash ve secret uyumu doğrulanır. JWT gateway ayarı, login ve iki hesapla rol kontrolü tekrar doğrulanır.

Ön yüz veya Edge geri dönüşü veritabanını eski tarihe almaz. Veri/migration değişikliği içeren sürümde eski kodun uyumu ayrıca incelenir. Şemayı körlemesine geriye çalıştırmayın; önce mevcut durumu yedekleyip ayrı kurtarma hedefinde doğrulayın. Kesinleşmiş dönemleri düzenleyerek geri dönüş yapılmaz.

## Son yerel temizlik

Temizlik envanteri kullanıcıya gösterilir. Yalnız bu projeye ait `.local`, yedek kopyaları, geçici commit yardımcıları, test konteyner/volume'leri, indirilen proje sertifikası ve bu iş için eklenen araç/tarayıcı çıktıları kapsamlandırılır. Yedeklerin saklama/silme kararı ayrıca kayda geçirilir. GitHub reposu, çalışan bulut verisi ve ilgisiz projeler korunur; başka bilgisayara aktarım yapılmaz.

Kaynaklar: [Supabase yedek kapsamı](https://supabase.com/docs/guides/platform/backups), [SSL ile PostgreSQL bağlantısı](https://supabase.com/docs/guides/database/psql), [GitHub Pages özel workflow](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages), [Actions yeniden çalıştırma](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs).
