# Yerel Supabase doğrulaması

Bu adımlar yalnız bu bilgisayardaki sentetik test ortamı içindir. Supabase bulutuna bağlanmaz; MCP kullanılmaz. Komutları kullanıcı çalıştırır. Gerçek Plane anahtarı, şirket çalışanı, ücret veya bulut veritabanı parolası gerekmez.

## 1. OrbStack'i aç

```bash
open -a OrbStack
```

OrbStack Docker'ın hazır olduğunu gösterdiğinde devam edin. Global Supabase CLI için doğrulanan sürüm 2.98.2'dir; bu görev başka projeleri etkilemek üzere global sürümü yükseltmez. Yerel ortamın proje adı cronbi-efor-v2-local, API/DB portları 58321/58322'dir.

## 2. Yalnız yerel ortamı başlat

```bash
bash /Users/ali/Desktop/cronbi-com-efor-panosu/scripts/local-start.sh
```

İlk seferde Docker imajları indirilebilir. Betik başlangıç çıktısını .local/supabase-start.log'a, yerel bağlantı bilgilerini .local/supabase-status.json'a yazar. Bu dizin Git dışında ve yalnız kullanıcı erişimindedir. Bağlantı/anahtar dosyalarının içeriğini sohbete veya repoya kopyalamayın; başarı mesajını paylaşmak yeterlidir.

Bir hata varsa sonraki adıma geçilmez. Betik yalnız .local günlük dosyasının yolunu verir; mesajı paylaşarak birlikte kontrol edebiliriz.

## 3. Test veritabanını yeniden kur ve doğrula

Bu adım bu projeye ait yerel test verilerini sıfırlayıp migration'ları uygular. Bulut veya başka projenin veritabanını sıfırlamaz. Şu an ortam yalnız test içindir; gerçek veriler burada tutulmaz.

```bash
bash /Users/ali/Desktop/cronbi-com-efor-panosu/scripts/local-verify.sh
```

Sıra:

1. `supabase db reset --local --no-seed`: yalnız bu projenin yerel şeması yeniden kurulur.
2. `npm run check`: biçim, tip, çekirdek/servis testleri ve gömülü PostgreSQL testleri.
3. `supabase test db`: gerçek Supabase veritabanında pgTAP izin/şema kontrolleri; test transaction'ı geri alınır.
4. `npm run test:integration`: yerel Auth'ta rastgele şifreli sentetik kullanıcılar açılır. Gerçek Auth çağrıları ve gerçek PostgreSQL bağlantılarıyla yetki/yarış testleri yapılır. Para/snapshot testleri geçici efor_test_* veritabanlarındadır; bunlar test sonunda silinir. Geçici DB'lerde Auth kimliği yabancı anahtarını karşılayan dar auth.users fixture'ı vardır; gerçek parola/JWT doğrulaması yerel Auth servisine gider.
5. Yerel Edge worker ayağa kaldırılır, paylaşılan TypeScript kaynakları paketlenir ve girişsiz istek 401 ile reddedilir. Bu kontrol gerçek fonksiyon ortamı içindir; yalnız Node taklidi değildir.

Yerel Auth kullanıcıları ve geçici veritabanları test sonunda temizlenir. PostgREST smoke testi yalnız sentetik bir hesap bağını kısa süreli oluşturup siler; bu işlemlerin gizli bilgi içermeyen yerel audit kayıtları kalabilir. Test yardımcıları yalnız localhost ve bu projenin belirlenen portlarını kabul eder.

## Gömülü motor ile bütünleşme testinin farkı

`npm run check` Docker istemez. Şema ve transaction mantığını gerçek PostgreSQL'in WASM derlemesi PGlite ile sınar; Supabase Auth/HTTP katmanını veya iki ayrı veritabanı bağlantısının gerçek yarışını kanıtlamaz. Bu nedenle 3. adım geçmeden Faz 2 bütünleşme doğrulaması tamamlandı sayılmaz.

## Bulut kurulumu

Bulut projesine migration uygulama, Auth hesapları, rol bağlama, secrets ve Edge Function deploy adımları yerel doğrulama ve inceleme sonrası tek tek verilecek. Bu betiklerde supabase login/link/db push veya uzak reset yoktur. Üretim adı/parolası için yerel sentetik test ayarları kullanılmaz.

## E-posta giriş ayarı düzeltmesi sonrası devam

İlk gerçek Auth turunda CLI 2.98.2'nin `[auth.email] enable_signup=false` alanını `GOTRUE_EXTERNAL_EMAIL_ENABLED=false` olarak uyguladığı görüldü: mevcut kullanıcı girişi de kapandı. Genel kayıt `[auth] enable_signup=false` olarak kalır; e-posta sağlayıcısı `[auth.email] enable_signup=true` ile açık tutulur. Bu ayrım genel Auth yapılandırmasında da açıklanır: https://supabase.com/docs/guides/auth/general-configuration

Ayar yalnız DB reset ile çalışan Auth konteynerine geçmez. Kullanıcı şu sırayla ilerler:

```bash
bash /Users/ali/Desktop/cronbi-com-efor-panosu/scripts/local-restart.sh
bash /Users/ali/Desktop/cronbi-com-efor-panosu/scripts/local-continue.sh
```

İlk betik bu proje servislerini yedekleme davranışını koruyarak durdurup yeni ayarla başlatır; no-backup kullanılmaz. İkinci betik daha önce geçen testleri tekrarlamadan yalnız gerçek Auth/yarış testleri ve Edge worker kontrolünü çalıştırır. Bunlar proje sonu temizlik işlemleri değildir. Test hazırlığında oluşturulan kullanıcı, giriş başarısız olsa bile artık teardown listesine hemen alınır. Önceki başarısız koşumdan kalan yerel sentetik kayıtlar son temizlik envanterine dahildir.
