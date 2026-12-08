# CronBI Efor Panosu

Plane görevlerinden saat bazlı efor hesaplama, ücret farkı ve KDV dökümü ile yönetici kontrollü dönem kesinleştirme uygulaması.

## Durum

V2 hesaplama çekirdeği ve sentetik verili testleri yerel olarak hazırlandı. Faz 2 veritabanı şeması ve sunucu servisleri hazırlandı; gerçek yerel Auth, eşzamanlı işlem ve Edge runtime kontrolleri geçti. Gerçek çalışan/yönetici arayüzü yerel Supabase ile doğrulandı. Bulutta SQL/Auth/secrets, panelden sunucu yayını ve iki hesapla giriş/yetki kontrolleri tamamlandı. Gerçek Plane/V1 veri geçişi tamamlandı: Kasım arşivi ve ödenmiş görev kimlikleri korundu; gerçek sunucu hesabı yerel çekirdekle karşılaştırıldı. Yayın öncesi yedek ve ayrı yerel geri yükleme doğrulaması da tamamlandı. Pages yayını ve gece işinin etkinleştirilmesi sıradadır. HTML taslağı ve taslak inceleme kayıtları bu repoya dahil değildir.

- GitHub reposu: `cronbi-com/cronbi-com-efor-panosu`
- Supabase: CronBI organizasyonunda aynı adlı bulut projesi oluşturuldu; SQL/Auth/secrets ve sunucu yayını tamamlandı; giriş/yetki ayrımı doğrulandı. Gerçek veri aktarımı doğrulandı; ön yüz yayını bekleniyor. Yerel entegrasyon doğrulandı.
- Planlanan yapı: GitHub Pages üzerinde arayüz, Supabase Auth ve PostgreSQL ile giriş ve kalıcı kayıt, GitHub Actions ile periyodik Plane aktarımı.
- Faz sırası onaylandı; her geliştirme fazının ayrıntılı kapsamı başlangıcında açıklanacak. Mevcut V1 uygulaması ve Kasım 2026 arşivi korunacak.

## Belgeler

- [Yayın, yedekleme ve geri dönüş yönergesi](docs/YAYIN-GERI-DONUS.md)
- [Faz 4 aktarım ve geçiş teslimi](docs/FAZ-4-TESLIM.md)
- [CLI gerektirmeyen bulut kurulumu ve panel paketi](docs/BULUT-KURULUM.md)
- [Güncel proje kararları](docs/KARARLAR.md)
- [Geliştirme fazları](docs/FAZ-PLANI.md)
- [Faz 1 kapsamı ve kabul senaryoları](docs/FAZ-1-KAPSAM.md)
- [Hesap çekirdeği veri sözleşmesi](docs/VERI-SOZLESMESI.md)
- [Faz 1 teslim raporu](docs/FAZ-1-TESLIM.md)
- [Faz 2 kapsamı](docs/FAZ-2-KAPSAM.md)
- [Yerel Supabase doğrulama adımları](docs/YEREL-SUPABASE.md)
- [Sunucu API sözleşmesi](docs/SUNUCU-API.md)
- [Faz 2 doğrulama sonucu](docs/FAZ-2-DOGRULAMA.md)
- [Faz 2 teslim raporu](docs/FAZ-2-TESLIM.md)
- [Faz 3 kapsam önerisi](docs/FAZ-3-KAPSAM.md)
- [Faz 3 servis iş grubu teslimi](docs/FAZ-3-SERVIS-TESLIM.md)
- [Yerel ekran kurulumu](docs/FAZ-3-YEREL-EKRANLAR.md)
- [Faz 3 ekran teslimi ve kapsamlı tarayıcı denetimi](docs/FAZ-3-EKRAN-TESLIM.md)
- [Altyapı son denetimi ve düzeltmeler](docs/FAZ-2-DENETIM.md)

## Çalışma yöntemi

İlk temel kayıt `main` dalında hazırlanır; uygulama geliştirmesi `v2-gelistirme` dalında yürütülür. Test ve incelemeden sonra değişiklikler PR ile `main` dalına alınır. Her faz sonunda doğrulama ve teslim raporu hazırlanır; commit’ler iş bazında gruplanır. Bir fazda bağımsız işler varsa ayrı commit yapılır. Commit ve push işlemlerini kullanıcı yapar; yayın ayrıca kararlaştırılır.

## Yerel doğrulama

Node.js 24.12 veya üzeri gerekir. Node'un yerleşik TypeScript çalıştırması ve test runner'ı kullanılır; tip kontrolü ayrıca yapılır. Tarayıcı oturumu için Supabase istemcisi kullanılır; bağımlılıklar lockfile ile sabitlenmiştir.

```bash
npm ci --ignore-scripts
npm run check
```

`check`: biçim kontrolü → TypeScript tip kontrolü → çekirdek/servis/gösterim testleri → gömülü PostgreSQL şema/işlem testleri. Gerçek Supabase Auth/Edge ve ayrı bağlantı yarış testleri için YEREL-SUPABASE.md adımları ayrıca uygulanır. Ayrı çalıştırmak için `npm run format:check`, `npm run typecheck` veya `npm test` kullanılabilir. `npm run check` gerçek servis bağlantısı veya kişi verisi istemez. Ayrı bütünleşme testleri yalnız yerel Supabase ve sentetik kimlikleri kullanır.

Yerel ekranı başlatmak için [yerel ekran kurulumunu](docs/FAZ-3-YEREL-EKRANLAR.md) izleyin. Hazırlanmış ortamda `npm run dev` geliştirme sunucusunu, `npm run build` statik yayın paketini üretir. Hesap fonksiyonları `src/domain/`, arayüz `src/web/`, sentetik senaryolar `tests/` altındadır.

## Veri ve erişim

Bu repo herkese açıktır. Gerçek çalışan listeleri, ücretler, Plane verileri, dönem dökümleri, veritabanı parolası ve gizli anahtarlar kaynak koda veya yayın paketine eklenmez. Gerçek veriler Supabase erişim kurallarıyla korunur; otomasyon sırları GitHub Actions Secrets içinde tutulur.

Yerel gizli yapılandırma `.env` dosyalarında tutulur. Gerekli değişken adları boş değerlerle `.env.example` içinde belgelenmiştir. `.gitignore` tek başına güvenlik sınırı değildir; her gönderimde dosyalar kontrol edilir.

Plane aktarımı, Kasım arşiv geçişi ve yayın hazırlığı: [Veri geçişi](docs/VERI-GECISI.md). Gerçek geçiş kabulü tamamlandı ve `migration_ready` açıldı; dönem kesinleştirme kontrolleri ayrıca uygulanır.
