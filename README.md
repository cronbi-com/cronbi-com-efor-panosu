# CronBI Efor Panosu

Plane görevlerinden saat bazlı efor hesaplama, ücret farkı ve KDV dökümü ile yönetici kontrollü dönem kesinleştirme uygulaması.

## Durum

Bu repo V2 için başlangıç belgelerini içerir. Çalışan uygulama, veritabanı şeması ve yayın iş akışları henüz eklenmedi. HTML taslağı ve taslak inceleme kayıtları bu repoya dahil değildir.

- GitHub reposu: `cronbi-com/cronbi-com-efor-panosu`
- Supabase: CronBI organizasyonunda aynı adlı proje oluşturuldu; uygulama bağlantısı henüz kurulmadı.
- Planlanan yapı: GitHub Pages üzerinde arayüz, Supabase Auth ve PostgreSQL ile giriş ve kalıcı kayıt, GitHub Actions ile periyodik Plane aktarımı.
- Faz sırası onaylandı; her geliştirme fazının ayrıntılı kapsamı başlangıcında açıklanacak. Mevcut V1 uygulaması ve Kasım 2026 arşivi korunacak.

## Belgeler

- [Güncel proje kararları](docs/KARARLAR.md)
- [Geliştirme fazları](docs/FAZ-PLANI.md)

## Çalışma yöntemi

İlk temel kayıt `main` dalında hazırlanır; uygulama geliştirmesi `v2-gelistirme` dalında yürütülür. Test ve incelemeden sonra değişiklikler PR ile `main` dalına alınır. Her faz sonunda doğrulama ve teslim raporu hazırlanır; commit’ler iş bazında gruplanır. Bir fazda bağımsız işler varsa ayrı commit yapılır. Commit ve push işlemlerini kullanıcı yapar; yayın ayrıca kararlaştırılır.

Çalıştırma ve test komutları uygulama altyapısı eklendiğinde burada belgelenecek.

## Veri ve erişim

Bu repo herkese açıktır. Gerçek çalışan listeleri, ücretler, Plane verileri, dönem dökümleri, veritabanı parolası ve gizli anahtarlar kaynak koda veya yayın paketine eklenmez. Gerçek veriler Supabase erişim kurallarıyla korunur; otomasyon sırları GitHub Actions Secrets içinde tutulur.

Yerel gizli yapılandırma `.env` dosyalarında tutulur. Gerekli değişken adları belirlendiğinde, yalnız boş örnek değerler içeren `.env.example` eklenir. `.gitignore` tek başına güvenlik sınırı değildir; her gönderimde dosyalar kontrol edilir.
