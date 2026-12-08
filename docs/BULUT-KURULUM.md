# Supabase bulut kurulumu — panel üzerinden yayın

Durum: Kullanıcı SQL Editor üzerinden altı migration'ı sırasıyla çalıştırdı. Toplu salt okunur kontrolde 18/18 OK alındı. İki onaylı Auth hesabı çalışan/yönetici rollerine bağlandı; yedi EFOR ayarı panelde kaydedildi. Sunucu fonksiyonu kullanıcı tarafından panelden yayınlandı; girişsiz session isteği beklenen uygulama JSON’u ve HTTP 401 döndürdü. İki hesapla gerçek bulut giriş/yetki testi de geçti: employee yönetim erişimi 403, admin 200, girişsiz erişim 401. Kontrol oturumları kapatıldı; şifre/token dosyaya yazılmadı. Yerel tek dosya paketi doğrulandı.

## Mevcut kurulum kanıtı

- 14 uygulama tablosu / 14 RLS açık; anon ve authenticated rollerinin doğrudan tablo yetkisi yok.
- Beklenen 12 RPC mevcut; tarayıcı rolleri çalıştıramıyor, service_role çalıştırabiliyor.
- Güncel aktarım tekrarı, bileşik title/toplu atama ve gerçek aktarım zamanı fonksiyonları bulundu.
- İlk kurulumda migration_ready=false ve kaynak idle idi. Faz 4 gerçek geçiş ve bulut karşılaştırması tamamlandıktan sonra kullanıcı migration_ready=true işaretini açtı; kaynak success, Kasım closed, Aralık open. Geçiş sonucu [FAZ-4-TESLIM.md](FAZ-4-TESLIM.md) içindedir.
- İki hesabın rol/aktif/onay durumu kullanıcı sorgu sonucuyla doğrulandı. Gerçek e-posta adresleri, UUID'ler, şifreler ve secret değerleri public repoya yazılmadı.

SQL Editor uygulaması Supabase CLI migration geçmişini otomatik kaydetmez. Gelecekte CLI ile db push kullanılacaksa önce uygulanan dosyalar ve standart migration geçmişi uzlaştırılmalıdır; kurulu dosyalar baştan çalıştırılmaz. Bu kurulum yöntemi CLI login/link veya db push gerektirmez.

## Sunucu paketini üret

```bash
npm ci --ignore-scripts
npm run bundle:dashboard
```

Üretilen `.local/dashboard/efor-api.js` paneldeki index.ts dosyasına yapıştırılabilir; içerik geçerli JavaScript'tir. Kaynaklar src/server, src/domain ve supabase/functions/efor-api/index.ts altında kalır. Ayrı bir ücret/iş kuralı kopyası elle yönetilmez. Paket üretimi yalnız yereldir; kendi başına yayın yapmaz.

Rolldown sürümü lockfile ile sabittir. Tek çıktı, dış/statik/dinamik import ve export olmaması denetlenir; source map üretilmez. Pakette şifre, e-posta eşlemesi veya servis anahtarı değeri yoktur: çalışma anında Supabase secrets okunur. SHA-256 ve boyut `.local/dashboard/manifest.json` dosyasına yazılır. Aynı kaynakların yeniden paketlenmesi aynı sonucu verir. Güncelleme ve geri dönüş için ilgili Git commit'inin kaynaklarından paketi yeniden üretip panelde yayınlayın; panel kendi başına Git sürüm geçmişi değildir.

## Panelde yayın

1. Doğru projede Edge Functions → Functions → Deploy a new function → Via Editor açılır.
2. Fonksiyon adı **efor-api** yapılır. index.ts içindeki örnek kodun tamamı üretilen paketin tamamıyla değiştirilir.
3. Deploy function çalıştırılır. İlk yayın sonrasında fonksiyonun Details / ayarlar bölümünde **Verify JWT / Verify JWT with legacy secret** kapatılıp kaydedilir. Editör bu seçeneği yayın öncesinde sunuyorsa orada kapatılabilir.
4. Bu, uygulama yetkilendirmesini kaldırmaz. Login ucu girişsiz çalışmalı; diğer uygulama uçları Auth tokenı ve güncel DB rolünü kendi içinde doğrular. İç aktarım ayrıca ayrı anahtar ister. Eski gateway JWT denetimi açık kalırsa kullanıcı henüz giriş yapamadan login isteği reddedilir.
5. Fonksiyon URL'si `/functions/v1/efor-api` olur. Üretim ön yüzü bunu kullanır; yerel örnek ortamın adresleri üretim ayarı değildir.

Supabase yeni anahtarları SUPABASE_PUBLISHABLE_KEYS ve SUPABASE_SECRET_KEYS JSON sözlükleriyle sağlayabilir. Runtime önce varsayılan yeni anahtarı (veya tek adlandırılmış anahtarı) okur; koleksiyon yok/boşsa yerel/eski SUPABASE_ANON_KEY ve SUPABASE_SERVICE_ROLE_KEY değerlerini kullanır. Bozuk veya birden fazla varsayılansız anahtar sessiz seçilmez. Bu SUPABASE_ değişkenlerini özel secret olarak elle eklemeyin; platform sağlar.

## Doğrulama sonucu ve sınırı

- 216 çekirdek/servis/gösterim/paket testi + 16 SQL testi PASS.
- Panel paketi ile asıl API; eski ve yeni anahtarlarla 13'er HTTP senaryosunda aynı yanıt/güvenlik başlıklarını verdi: giriş, yanlış şifre, çalışan/yönetici ayrımı, session, board, CORS ve aktarım anahtarı ayrımı.
- Aynı dosya Supabase Edge Runtime v1.73.13 üzerinde sentetik ayarlarla açıldı: girişsiz 401, yanlış origin 403, izinli OPTIONS 204. Test konteyneri sonrasında kaldırıldı; kullanıcının mevcut yerel ortamı korunuyor.
- Bu yerel runtime kontrolü bulut yayını/giriş testi yerine sayılmadı. Bulutta iki gerçek uygulama hesabıyla giriş/oturum başarılıydı; çalışan yönetim erişimi 403, yönetici 200, girişsiz erişim 401 verdi. Kullanıcı parola girişini kendi terminalinde gizli yaptı; oluşturulan iki test oturumu yerel kapsamla kapatıldı. Şifre/token sohbete veya dosyaya yazılmadı.

## Sıradaki işler

1. Tamamlandı: panelde efor-api yayını, JWT ayarı ve bulutta giriş/yetki kontrolü.
2. Ön yüz için yayınlanabilir bağlantı bilgileri ve GitHub Pages yayın iş akışı. Servis anahtarı ön yüze/Actions çıktısına girmez.
3. Tamamlandı: gerçek Plane erişimi, V1 görev kimlikleri/Kasım arşivi, Aralık hesap karşılaştırması ve geçmiş geçiş hazır işareti. Günlük otomasyonun etkinleştirilmesi yayın adımındadır.
4. Veri/akış kabulü, yedek/geri dönüş ve yayın; kullanıcı commit/push/merge işlemlerini yapar.

Proje sonunda `.local` içindeki SQL kopyaları, kurulum ilerleme kaydı, secret dosyası, paket/manifestruntime test dosyaları ve günlükler de yerel temizlik envanterine dahildir. Karşı bilgisayara gönderim yapılmaz.

Kaynaklar: [Dashboard yayını](https://supabase.com/docs/guides/functions/quickstart-dashboard), [secrets](https://supabase.com/docs/guides/functions/secrets), [fonksiyon ayarları](https://supabase.com/docs/guides/functions/function-configuration).
