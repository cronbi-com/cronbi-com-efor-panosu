# Faz 4 — Aktarım ve dönem geçişi teslimi

Durum: Gerçek Plane çekimi ve Kasım V1 arşiv geçişi bulutta tamamlandı. Kullanıcı, salt okunur karşılaştırmaların ardından geçmiş geçiş hazır işaretini açtı. Kaynak başarılı, Kasım kapalı, Aralık açıktır. Hiçbir V2 dönemi kesinleştirilmedi. Pages yayını ve gece işinin etkinleştirilmesi henüz yapılmadı.

## Sonuç

- Sunucu Plane'nin tam görev listesini sayfalayarak alır; bozuk/eksik kaynak son başarılı kaydı değiştiremez. Yönetici elle, gece işi ayrı aktarım anahtarıyla aynı sunucu yolunu tetikler.
- Kasım'ın özgün gün değerleri korunur. Dönem yeni ücret çekirdeğiyle hesaplanmaz; arşivde sayılmış işler kalıcı proje/görev kimlikleriyle tekrar ödemeden korunur.
- V1 arşiv görünümü ve CSV birimi eski gün değeridir. Aralık V2 görünümü saat/ücret kurallarını kullanır. Kaynak yenileme ve yalnız görünümü yenileme ayrı düğmelerdir.
- Kadro/dışlama ve onaylı başlangıç ücretleri taşındı. Eski boy etiketleri otomatik çevrilmedi; ilgili görevler boylandırma kontrolünde kalır.
- CI, Pages ve gece işi dosyaları hazırlandı. Yayın ile günlük çekim main dalında ayrı etkinleştirme değişkenleri ister; geliştirme dalı push'u üretim yayını değildir.

## Doğrulama

- 247 uygulama/servis/gösterim/paket/aktarım/geçiş testi ve 18 PostgreSQL motoru testi geçti; biçim, tip ve üretim derlemesi başarılı.
- Tek dosya panel paketi eski/yeni Supabase anahtarlarıyla asıl API ile aynı yanıtları verdi. Yeni yönetici ve gece yenileme yolları da paket testine dahil edildi. Paket dış import ve sır içermez.
- Gerçek arşiv ve kaynak ayrı yerel veritabanında çalıştırıldı: özgün arşiv eşitliği, etkisiz tekrar, transaction geri alma ve ödenmiş kimlikler doğrulandı. Ödenmiş görevler S etiketli Aralık işlerine dönüştürüldüğünde yeniden sayılmadı; eklenen sentetik ödenmemiş S işi pozitif kontrol olarak sayıldı. Bu değişiklikler yalnız izole test veritabanındaydı.
- Bulutta SQL sonrası 17 salt okunur karşılaştırmanın tamamı OK verdi. Güncel Edge paketi ve gerçek Plane çekimi kullanıcı tarafından uygulandı. Yönetici API yanıtındaki Kasım arşivi ve geçmiş kimlikler özgün kayıtla, Aralık yanıtı aynı güncel durum üzerinde yerel hesap çekirdeğiyle birebir karşılaştırıldı. Hesaplar, ücretler ve dönemler doğruydu. Kontrol oturumu kapatıldı; parola/token dosyaya yazılmadı.
- Hazır işareti SQL'i doğrulanan kaynak kimliği ve revizyona bağlandı. Eski sürüm reddi, tekrarın tek audit üretmesi ve Aralık'ın açık kalması yerelde doğrulandı. Kullanıcının bulut sonucu da hazır=true / kaynak=success / Kasım=closed / Aralık=open oldu.
- Yeni arşiv/yenileme ekranı Chromium, Firefox ve WebKit'te 1280/390/320 px genişlikte sentetik kayıtlarla kontrol edildi. Açılır detay, özgün ondalıklar ve kaynak yenileme geçti; sayfa yatay taşmadı, görünür native select bulunmadı. Bu ölçüm bütün fiziksel işletim sistemi/cihaz testleri veya erişilebilirlik sertifikası değildir.

Gerçek arşivler, kişi adları, görev içerikleri, kimlikler, SQL kopyaları, kaynak yanıtları ve ayrıntılı karşılaştırma raporları git dışındadır. Yerel doğrulama genel temizlikte kaldırılacak özel dosyalar üretmiştir; uzaktaki uygulama verisiyle yerel temizlik birbirine karıştırılmaz.

## Commit planı

1. `feat(aktarim)`: sunucu Plane adaptörü, yenileme yetkileri, gece tetikleyicisi ve ilgili testler. Ortak API dosyasındaki V1 wrapper uyumluluğu da bu commit'tedir; arşiv ekranı sonraki gruptadır.
2. `feat(arsiv)`: V1 sözleşmesi, kalıcı kimlik eşleme/atomik geçiş üreticisi, arşiv ekranı/CSV, test komutu ve geçiş belgeleri. Ortak ekran dosyasındaki yönetici yenileme düğmesi de bu commit'tedir.
3. `feat(yayin)`: CI/Pages workflow'ları, genel bağlantı doğrulaması ve otomasyon testleri.

Her grubun dosya listesi özel commit planında sabitlenir. Ara gruplar geçici, detached worktree üzerinde ayrı derlenir; kullanıcı çalışma dizini ve indeksi bu ölçümde değiştirilmez. Commit ve push işlemlerini kullanıcı yapar.

## Yayına kalan adımlar

1. Bu üç commit'in kullanıcı tarafından uygulanması ve v2-gelistirme dalına gönderilmesi.
2. GitHub genel bağlantı değişkenleri, aktarım secret'ı ve Pages kaynağının kurulması. Hassas değerler sohbet üzerinden alınmaz.
3. Kullanıcı kabulüyle main birleştirmesi ve Pages yayını; yayın adresinde giriş, rol ve gerçek ekran kontrolü. Ardından gece işini etkinleştirme ve ilk job sonucunu doğrulama.
4. Tamamlanmış eski etiketli görevlerin S/M/L boylarının ekip/yönetici tarafından belirlenmesi; kapanış öncesinde bütün ilgili kontrollerin çözülmesi. Görev boyunu uygulama kendiliğinden seçmez.
5. Yedek/geri dönüş adımlarının ve proje özel yerel temizlik envanterinin son kabulü.

Aktarım ve geçiş sözleşmesi: [VERI-GECISI.md](VERI-GECISI.md).
