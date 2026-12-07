# CronBI Efor Panosu

Plane görevlerinden saat bazlı efor hesaplama, ücret farkı ve KDV dökümü ile yönetici kontrollü dönem kesinleştirme uygulaması.

## Durum

V2 hesaplama çekirdeği ve sentetik verili testleri yerel olarak hazırlandı. Web arayüzü, veritabanı şeması, gerçek servis bağlantıları ve yayın iş akışları henüz eklenmedi. HTML taslağı ve taslak inceleme kayıtları bu repoya dahil değildir.

- GitHub reposu: `cronbi-com/cronbi-com-efor-panosu`
- Supabase: CronBI organizasyonunda aynı adlı proje oluşturuldu; uygulama bağlantısı henüz kurulmadı.
- Planlanan yapı: GitHub Pages üzerinde arayüz, Supabase Auth ve PostgreSQL ile giriş ve kalıcı kayıt, GitHub Actions ile periyodik Plane aktarımı.
- Faz sırası onaylandı; her geliştirme fazının ayrıntılı kapsamı başlangıcında açıklanacak. Mevcut V1 uygulaması ve Kasım 2026 arşivi korunacak.

## Belgeler

- [Güncel proje kararları](docs/KARARLAR.md)
- [Geliştirme fazları](docs/FAZ-PLANI.md)
- [Faz 1 kapsamı ve kabul senaryoları](docs/FAZ-1-KAPSAM.md)
- [Hesap çekirdeği veri sözleşmesi](docs/VERI-SOZLESMESI.md)
- [Faz 1 teslim raporu](docs/FAZ-1-TESLIM.md)

## Çalışma yöntemi

İlk temel kayıt `main` dalında hazırlanır; uygulama geliştirmesi `v2-gelistirme` dalında yürütülür. Test ve incelemeden sonra değişiklikler PR ile `main` dalına alınır. Her faz sonunda doğrulama ve teslim raporu hazırlanır; commit’ler iş bazında gruplanır. Bir fazda bağımsız işler varsa ayrı commit yapılır. Commit ve push işlemlerini kullanıcı yapar; yayın ayrıca kararlaştırılır.

## Yerel doğrulama

Node.js 24.12 veya üzeri gerekir. Node'un yerleşik TypeScript çalıştırması ve test runner'ı kullanılır; tip kontrolü ayrıca yapılır. Üretim bağımlılığı yoktur; geliştirme araçları lockfile ile sabitlenmiştir.

```bash
npm ci --ignore-scripts
npm run check
```

`check`: biçim kontrolü → TypeScript tip kontrolü → testler. Ayrı çalıştırmak için `npm run format:check`, `npm run typecheck` veya `npm test` kullanılabilir. Testler Plane/Supabase bağlantısı, parola veya gerçek kişi verisi istemez.

Bu aşamada tarayıcıda açılan gerçek uygulama veya `dev` sunucusu yoktur. Hesap fonksiyonları `src/domain/`, sentetik senaryolar `tests/` altındadır.

## Veri ve erişim

Bu repo herkese açıktır. Gerçek çalışan listeleri, ücretler, Plane verileri, dönem dökümleri, veritabanı parolası ve gizli anahtarlar kaynak koda veya yayın paketine eklenmez. Gerçek veriler Supabase erişim kurallarıyla korunur; otomasyon sırları GitHub Actions Secrets içinde tutulur.

Yerel gizli yapılandırma `.env` dosyalarında tutulur. Gerekli değişken adları belirlendiğinde, yalnız boş örnek değerler içeren `.env.example` eklenir. `.gitignore` tek başına güvenlik sınırı değildir; her gönderimde dosyalar kontrol edilir.
