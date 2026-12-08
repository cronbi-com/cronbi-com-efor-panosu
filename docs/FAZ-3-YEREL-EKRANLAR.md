# Faz 3 — Yerel ekran kurulum durağı

Durum: Kullanıcı yerel başlatmayı uyguladı. Gerçek Auth/Edge yazma akışları ve Chromium/WebKit/Firefox denetimi tamamlandı; [sonuçlar ve sınırlar](FAZ-3-EKRAN-TESLIM.md). Başlangıç commit’i 4d3db23. Görsel kullanıcı kabulü ve faz commitleri bekleniyor.

## Hazırlanan ekranlar

- Supabase oturumu ile giriş, otomatik token yenileme ve bu tarayıcıdan çıkış. Rol sunucudan okunur. Ortak çalışan hesabı tüm ekip dökümlerini görür.
- Ay seçimi, V1'in belge/takvim görünümü, yerinde açılan kişi dökümleri, saat/hedef ve durum renkleri, dinamik ücret/KDV açıklaması ve gerçek veriden CSV.
- Ücret ayarlarında varsayılan/title/kişi geçişi; title adı ve ücretleri tek form; kişisel alan istisnaları, KDV dahil/hariç giriş ve canlı tutar açıklaması.
- Çalışan tanımı, tek veya toplu title atama/kaldırma; değişken hedef/tolerans; önizleme → kayıt ve yeniden okuma.
- Görev kontrolleri, parasal düzeltme ekleme/düzenleme/silme, toplantı mutabakatı ve değişmez dönem kesinleştirme; gerçek değişiklik geçmişi.
- Hata ve boş durumları, kaydedilmemiş form koruması, eski sürümde girdiyi koruma, istek sürerken tekrar kayıt/gezinme engeli ve klavye odakları.

V1'in Archivo/Source Sans 3/IBM Plex Mono fontları ve üç OFL lisansı yerel varlık olarak alındı. Onaylı belge zemini, tipografi, açık/koyu tema ve yerleşim sürdürüldü. Taslak HTML, demo gezinmesi ve gerçek kişi/ücret verisi repoya eklenmedi.

Kasım arşivinin gerçek özgün verisi henüz bağlanmadı; bu veri geçişi Faz 4'ün işidir. Uygulama arşivi yeni formülle yeniden hesaplamaz. Yerel ekran örneklerinde yalnız V2 dönemleri bulunur.

## Kullanıcının çalıştıracağı adım

```bash
bash /Users/ali/Desktop/cronbi-com-efor-panosu/scripts/local-web-start.sh
```

Betik yalnız bu projenin yerel Supabase ortamını kullanır. CLI 2.98.2, uzak proje bağlantısının olmaması ve yerel portlar denetlenir. OrbStack açık olmalıdır.

1. Yerel ortamın hazır olduğu doğrulanır. Bekleyen migration'lar `migration up --local` ile uygulanır; reset yapılmaz.
2. Yalnız boş yerel uygulama veritabanına örnek çalışan/görevler ve iki yerel Auth hesabı hazırlanır. Önceden farklı veri varsa işlem durur; otomatik silme yapılmaz. Daha önce bu betikle hazırlanmış örnek kayıtlar varsa yeniden yüklenmez, kullanıcı değişiklikleri korunur.
3. Aralık 2026 ay sonu ve Ocak 2027 ay içi akışları için yalnız yerel test takvimi Ocak 2027 yapılır. Bu tarih geçişi üretim migration'ı, istemci özelliği veya HTTP anahtarı değildir. Gerçek ortamın takvimi değiştirilmez.
4. Yerel geçmiş aktarımı hazır işareti yalnız örnek kapanış senaryosu için açılır. Bulut işareti açılmaz; gerçek V1 kimlik geçişi ayrıca doğrulanacak.
5. Edge Function ve Vite başlatılır. Hazır olduğunda `http://127.0.0.1:58300` yazılır; terminal açık kalır.

Yerel hesap adları `cronbi-ekip` ve `cronbi-yonetici`. Rastgele şifreler ve kimlikler yalnız git dışı, özel izinli `.local/web-login.txt` / `web-fixture.json` içinde tutulur; terminale basılmaz. Üretim hesap adları bu betikle karara bağlanmış olmaz.

Örnek Aralık toplamları: A 243, B 198, C 171, D 222, E 0 saat. Ocak'ta ay içi çalışma, eski/çakışan boy ve atamasız görev kontrolleri vardır. Etiketsiz atanan görev kişi dökümünde bildirime gider; etiketsiz atamasız görev görünmez. Gerçek şirket görevi kullanılmaz.

Ctrl+C yalnız betiğin başlattığı ekran/Edge serve süreçlerini durdurur; Supabase konteynerleri ve örnek veriler korunur. Genel temizleme proje sonunda kullanıcıyla yapılacak. Yerel giriş dosyaları, `.env.local`, `.local` günlükleri ve test takvimi de bu envantere dahildir.

## Doğrulama ve yerel örneklerin durumu

Son doğrulama: 209 çekirdek/servis/gösterim, 16 SQL ve 8 gerçek yerel Supabase bütünleşme testi geçti. Üretim derlemesi, bağımlılık taraması ve üç tarayıcı motorunda ekran/klavye kontrolleri tamamlandı. Ayrıntılar teslim raporundadır; otomatik sonuçlar WCAG sertifikası değildir.

Tarayıcı kabulü örnek veriyi gerçek yönetici akışlarıyla değiştirdi: örnek title ve toplu atamalar yapıldı, kuruşlu bir geçmiş dönem düzeltmesi kaydedildi, Aralık kesinleştirildi ve Ocak ücret değişikliğinin kapalı dökümü değiştirmediği doğrulandı. Başlatma betiği bu kayıtları sıfırlamaz. Bu durum yalnız yerel örnek ortamıdır; gerçek şirket/bulut verisi değildir. Ay sonu kontrol ekranının açık hali artık Aralık için gösterilmez; kesin döküm görülür. Ocak devam eden ay olarak incelenebilir.

Tarayıcı denetimi çıktıları `output/playwright/` ve `.playwright-cli/` altında git dışında tutulur. Yerel tarayıcı önbelleğine bu turda eklenen sürümler `.local/qa-added-browsers.json` ile kaydedildi; başka projelerin önceki sürümleri silinmedi. Bunlar proje sonu temizlik envanterindedir.
