# Faz 3 — Gerçek çalışan ve yönetici ekranları kapsamı

Durum: Servisler ve gerçek ekranlar yerel Supabase ile doğrulandı. [Ekran teslimi ve denetim sonuçları](FAZ-3-EKRAN-TESLIM.md); [yerel başlatma](FAZ-3-YEREL-EKRANLAR.md). Kullanıcının görsel kabulü ve faz commitleri sonrasında bulut kurulumu adım adım ilerleyecek. Bulut Supabase ayarı değiştirilmedi.

## Amaç ve başlangıç

Onaylı görsel sistemle gerçek çalışan ve yönetici akışlarını yerel Supabase servislerine bağlamak. Taslak HTML, inceleme sekmeleri veya gerçek çalışan verileri repoya eklenmez. Mevcut V1 uygulaması ve Kasım arşivi korunur.

Plan incelemesinin başlangıç commit'i fe24a2c; uygulama başlangıcı be20665. İlk incelemede v2-gelistirme dalı uzak dalıyla eşleşiyor, inceleme başında çalışma ağacı temiz. Faz 2 kullanıcı commitleri: 8c12020, ec1edb9, fe24a2c. Doğrulama tabanı: 180 çekirdek/servis + 10 PGlite + 8 pgTAP + 6 gerçek bütünleşme ve Edge smoke PASS. Bu plan turunda kod değişmediği için testler tekrarlanmadı.

Referans olarak yalnız çalışma alanındaki onaylı HTML'nin ürün ekranları ve V1 görsel kaynakları incelendi. HTML dosyasının kendisi kopyalanmayacak. Taslağın sonradan alınmış kararlarla eski kalan sıfır saat bekleme davranışı ürüne taşınmayacak: 0 saat = 0 TL ve çalışana etiketsiz görev bildirimi güncel karardır.

## Görsel sistem ve teknik yapı

- V1/taslak tipografi, renkler, çizgili kâğıt zemini, takvim, kişi dökümü, fatura hiyerarşisi, açık/koyu tema ve onaylı boşluk ölçeği korunur. Yeni bir tasarım veya bileşen kütüphanesi önerilmiyor.
- TypeScript + Vite ile statik ön yüz; mevcut sade DOM yaklaşımını sürdüren modüller. React/Vue geçişi gerekmiyor. Derlenmiş çıktı ileride GitHub Pages'a uygun olur.
- Oturum açma, yenileme ve çıkış Supabase'in tarayıcı istemcisiyle yönetilir. Kullanıcı adı gerçek login ucuna gider; parola uygulama depolamasına yazılmaz. Tarayıcıdaki rol güvenilir kabul edilmez; sunucu her işlemi tekrar denetler.
- Tek HTML giriş noktası ve hash yönlendirmesi kullanılır; Pages'ta derin URL yenilemesi sunucu rewrite gerektirmez. Giriş / pano / yönetici sekmesi tarayıcı geri-ileri akışına uyar.
- Archivo, Source Sans 3 ve IBM Plex Mono mevcut yerel WOFF2 varlıklarından alınır; SIL OFL lisanslarıyla dağıtılır. Harici font CDN'si kullanılmaz.
- Ön yüzde yalnız yayınlanabilir Supabase anahtarı ve uygulama adresleri bulunur. Service key, ingest secret, gerçek parola veya toplu veri pakete girmez.

Önerilen dosyalar: index.html, vite.config.ts, src/web/main.ts, src/web/{api,auth,router,store,format}.ts, src/web/views/, src/web/components/, src/web/styles/, public/fonts/ ve lisansları; ayrıca ilgili testler ve kurulum komutları. Kesin bağımlılık sürümleri uygulamada sabitlenir.

## Ekran ve kullanıcı akışları

| Alan | İş yapılabilmesi için gereken davranış |
|---|---|
| Giriş | Kullanıcı adı/parola ile gerçek Auth oturumu; genel yanlış giriş mesajı, deneme sınırı, yükleniyor durumu, oturum yenileme ve çıkış |
| Ortak çalışan panosu | Mevcut dönemlerden ay seçme, tüm ekipte saat/hedef/ilerleme, durum rengiyle birlikte metin, gerçek son aktarım zamanı |
| Kişi dökümü | Görev/takvim, S/M/L ve süreler, açık/geç/üst görev ayrımı, eski boy uyarıları, sadece çalışan dökümünde açılabilir etiketsiz görev bildirimi |
| Fatura açıklaması | Ay sürerken anlaşma ve ilerleme; fazla efor taslağı varsa açık etiket. Ay sonunda eksik/fazla tutar + KDV; kesin dönemde donmuş rakamlar ve hesap açıklaması |
| Ücret ayarları | Tek kapsam alanı: title atanmayanlar için varsayılan, Title dropdown ve Kişi dropdown. Title adı/bedeller aynı formda; kişisel alan bazlı istisna ve kaynak bilgisi |
| Çalışanlar | Çalışan bilgileri, title atama/kaldırma ve seçili kişilere tek işlemde toplu atama; etkiler kayıttan önce görülebilir |
| Hesap kuralları | Dönemsel hedef, alt/üst tolerans ve türeyen sınırlar; kapalı dönem salt okunur |
| Kontrol ve kesinleştirme | Kaynak/etiket/atama kontrolleri, kişi satırından parasal düzeltme, sunucu review kaydı, mutabakat onayı ve aynı sürümü kesinleştirme |
| Değişiklik geçmişi | Sunucudaki gerçek yönetim kayıtlarını okunabilir açıklama/tarih ile gösterme |

Taslağın Nasıl çalışır / Açık kararlar / Durumlar / Ödeme senaryoları / taslağı sıfırla / mobil simülasyon üst çubuğu ürüne taşınmaz. Yönetici beş ürün alt sekmesiyle çalışır: Ücret ayarları, Çalışanlar, Hesap kuralları, Kontrol ve kesinleştirme, Değişiklik geçmişi. Düzeltme için ayrı sekme eklenmez.

CSV dışa aktarımı o anki gerçek görünümden üretilir: açık ayda saklanan nihai kesinti/fatura alanları dışa aktarılmaz; inceleme ve kesin döküm aşaması belirtilir. Kullanıcı kaynaklı metinlerde CSV formül ve HTML enjeksiyonu engellenir.

## İncelemede bulunan servis bağlantı eksikleri

Bunlar mevcut hesaplama kuralını değiştirmez; onaylı ekranların eksiksiz çalışması için küçük sunucu/SQL uyarlamalarıdır. Bu altı ek ilk iş grubunda uygulandı; yeni migration ve testler hazır. Supabase kurulum adımlarını kullanıcı uygulamaya devam eder.

1. Oturum/dönem açılışı: Çalışan admin-state çağıramaz. Rolü, erişilebilir dönemleri, sunucunun güncel ayını ve kaynak durumunu dar bir session/başlangıç cevabıyla alacak. Ham ayar veya ileride geçerli ücret listesi döndürülmez.
2. Pano satırları: Mevcut TaskLine tarih, görünen durum ve kesin S/M/L bilgisini taşımıyor. Takvim/görev görünümü için izinli alanlar sunucuda zenginleştirilir; ham çekim tarayıcıya verilmez.
3. Güncellik bilgisi: Son başarılı aktarım zamanı source_runs kaydından alınır. Ekranın açıldığı saat aktarım saati gibi gösterilmez.
4. Ay içi açıklama: Ongoing cevabına gerekli anlaşma KDV oranı/saatlik fark bedeli ve fatura olmayan açıklama değerleri eklenir. Kesin kesinti veya nihai fatura toplamı yine gösterilmez.
5. Tek title formu: Title adı ve fiyatlarını iki bağımsız kayıtla kaydetmek kısmi sonuç bırakabilir. Aynı transaction'da ad + geçerlilik ayı + ücret sürümü kaydeden bileşik komut hazırlanır; yeni title oluşturma da buna uyar.
6. Toplu atama: Mevcut tek kişilik assign_title komutunu tarayıcıda döngüyle çağırmak yerine, seçili kişilerin tamamını tek sürüm/kilit/transaction altında atayan komut hazırlanır. Herhangi biri hatalıysa bütün işlem geri alınır.

Bu eklerin preview-command, yetki kontrolü, eski sürüm reddi ve audit kayıtları da aynı davranışı taşıyacak. Başarısız kayıt sonrasında kaydedildi mesajı gösterilmeyecek. Kesinleştirme tarayıcıda yeniden hesaplanmayacak.

## Form ve durum kuralları

- Para girişinde 1250,50 / 1250.50 / 1.250,50 açıklaması; doğrulamada mevcut kesin para çözücüsü kullanılır. Alan bazlı hata ve net/KDV dahil karşılık görünür. Kuruş dönüşüm farkı sessizce kabul edilmez.
- Ücret değişiminde varsayılan sonraki ay, açık mevcut ay seçilebilir. Kapanmış aylar ve eski kesin döküm düzenlenmez. Sıfır bağlı çalışanlı title/varsayılan için de önce/sonra ayarlar görünür.
- Kaydedilmemiş formda gezinme/ay değiştirme/çıkışta kal veya bırak seçimi; hatada girdiler kaybolmaz. İncelemeden düzenlemeye dön tüm form değerlerini korur.
- Kayıt sırasında yinelenen tıklama engellenir. Veri sürümü değişmişse form ezilmez; güncel veriyle tekrar inceleme istenir.
- Yükleniyor, kaynak hatası, veri yok, görev yok, kurulum/geçiş henüz hazır değil ve yetki yok ayrı anlam taşır. Kaynak yokken sahte 0 saat/ücret üretilmez.
- Ortak hesap tüm çalışan dökümlerini görür; kişisel gizlilik varmış gibi davranılmaz. Yönetici yolunu URL'den açan çalışan yönetici içeriği görmez.
- API'nin teknik hata kodları kullanıcıya anlaşılır Türkçe mesajlarla çevrilir; SQL adı, token veya iç stack görünmez.
- Pano yenileme mevcut kaydı yeniden okur. Plane'den yeni veri çekildiği iddia edilmez; gerçek kaynak yenileme Faz 4'te bağlanır.

## Yerel uçtan uca test düzeni

Yerel Supabase ve gerçek Edge/API/Auth kullanılır. Ön yüz mock veriyle başarılı gösterilmez. Test verisi yalnız test yardımcılarıyla yerel DB'ye yüklenir; gerçek şirket kişi/ücret/Plane verisi kullanılmaz. Üretim paketine fixture import edilmez.

- Ayrılmış portlar ve proje kimliğiyle yerel UI başlatılır. Gerekli Supabase hazırlık/serve komutları kullanıcıya sırayla verilir; MCP veya bulut işlemi yapılmaz.
- Tekrar kurulabilir yerel fixture: ortak çalışan ve admin kimlikleri; S/M/L ile farklı eforlu kişiler; görevsiz kişi; eski/çakışan/etiketsiz/atamasız ve üst-alt görevler.
- Ay içi, ay sonu ve kesin durumlarını test edebilmek için kontrollü test takvimi yalnız yerel test DB yardımcısında sağlanır. Üretimde API/istemciyle tarih veya hazır işareti değiştirme yolu eklenmez.
- Test parolaları/anahtarları git dışı .local altında tutulur. Çıktıya veya repoya yazılmaz. Araçların oluşturduğu bu dosyalar son temizlik envanterine dahildir.
- S/M/L gerçek toplamları üç saatin katlarıdır. Ekran akışı bunlarla sınanır; 241,8 gibi ondalık hesap örnekleri çekirdek/format testinde bağımsız beklenenlerle doğrulanır. Sırf görüntü için görev toplamına sahte saat eklenmez.

## Kabul ve görsel doğrulama

- Çalışan giriş → ay seç → kişi aç → görev/takvim/ücret açıklaması → CSV → çıkış yapabilir.
- Yönetici title oluşturur; ad ve bedelleri birlikte değiştirir; kişi/toplu atama ve kişisel istisnayı önizleyip kaydeder; yenileyince gerçek kaydı görür.
- Yönetici hedef/tolerans ve geçerlilik ayını değiştirir; etkilenenler doğru görünür. Kapanmış dönem aynı kalır.
- Yönetici düzeltmeyi ekler/düzenler/siler; mutabakat olmadan kayıt olmaz. Saat/yüzde değişmez.
- Yönetici review üzerinden kapanışı yapar; eşzamanlı değişiklikte eski onay reddedilir; kesinleşmiş döküm yeniden açıldığında aynı kalır.
- 0 saat, normal aralık, eksik/fazla, farklı fiyat/KDV, kuruş, negatif ve engelli kapanış akışları; kötü ağ, oturum süresi ve stale yanıt senaryoları sınanır.
- 1440 px masaüstü, 1024 px tablet, 390 ve 320 px dar görünüm; açık/koyu tema. Genel sayfa taşması olmaz, yalnız takvim/tablo gerekli yerde kendi içinde kayar. Form kutuları/aksiyonlar aynı ölçek, yeterli clear space ve okunabilir etiketlerle hizalanır.
- WCAG 2.2 AA hedefi: metin/kontrol kontrastı, klavye, görünür ve örtülmeyen odak, etiket/hata bağları, renk dışı durum açıklaması, dialog odak dönüşü, reflow ve %200 metin büyütme kontrol edilir. Kontrollerde en az 44 px rahat hedef alanı tasarım tercihi olarak korunur; AA'nın tüm tıklama alanlarında 44 px zorunlu olduğu iddia edilmez.
- Playwright becerisiyle gerçek tarayıcı akışları/screenshot incelenir; Chromium yanında WebKit de kullanılır. Otomatik axe kontrolü ve manuel klavye/görsel tur ayrı raporlanır. Otomatik temiz sonuç tek başına uygunluk sertifikası olarak sunulmaz.
- Mevcut hesap, servis, SQL, bütünleşme ve Edge doğrulamaları ilgili değişikliklerle korunur; yeni API/SQL/arayüz regresyonları eklenir. Yazma akışları ekrandaki sonuç ve sunucudan yeniden okumayla doğrulanır.

## Faz 3 sonu — bulut Supabase kurulum durağı

Kullanıcının kabul ettiği güncel sıra: yerel ekranlar ve testler → yerel teslim/commit → bulut Supabase kurulumu → gerçek Plane/veri geçişi → son kontroller ve Pages yayını.

Bulut adımlarını kullanıcı yapacak; tek seferde kontrolsüz komut zinciri verilmez. Her adımın sonucu doğrulanır:

1. Doğru CronBI organizasyonu/projesi ve Free planı kontrolü; mevcut verinin durumu ve geri dönüş hazırlığı.
2. Gözden geçirilen migration SQL'lerinin uygulanması, migration geçmişi ve RLS/RPC izinlerinin doğrulanması. Yerel reset komutları buluta önerilmez.
3. Email provider açık; genel yeni kullanıcı kaydı ve anonim giriş kapalı. Ortak çalışan/admin Auth kimlikleri ve özel rol bağları kurulur.
4. Kullanıcı adı eşlemeleri, salt, ayrı aktarım anahtarı ve izinli köken gibi sunucu secrets ayarlanır; gerçek değerler repo/sohbete taşınmaz.
5. Edge Function yayınlanır, frontend'in yalnız yayınlanabilir bağlantı ayarları hazırlanır; boş/gerçek verisiz ortamda giriş/rol/erişim smoke kontrolü yapılır.

Gerçek geçmiş görev kimlikleri ve veri geçişi Faz 4'te doğrulanana kadar migration_ready açılmaz ve gerçek dönem kesinleştirilmez. Pages yayını ve V1 geçiş kararı son kontrolden sonra Faz 5'te kalır. Gerekli Plane anahtarı da Faz 4'te yetkisiyle doğrulanır; mevcut anahtarın otomatik kullanılacağı varsayılmaz.

## Teslim ve commit düzeni

Önerilen iş grupları: (1) pano/bootstrap ve atomik title/toplu atama servis ekleri, (2) ön yüz temeli/giriş/çalışan panosu, (3) yönetici formları ve kapanış, (4) yerel uçtan uca/görsel doğrulama ve belgeler. Kesin gruplar uygulama dosyaları görülünce netleşir; her ara commit tek başına kontrol edilebilir olur. Kullanıcı commit/push yapar; main ile birleştirme veya yayın bu fazda kendiliğinden yapılmaz.

Kullanıcının talebiyle proje sonunda yerel klasör/test ortamı/geçici kayıt temizliği ayrıca yapılacak. Karşı bilgisayara devir/eşitleme yoktur.

## Araştırma kaynakları

- Vite geliştirme ve statik build yaklaşımı: https://vite.dev/guide/
- Supabase oturum modeli: https://supabase.com/docs/guides/auth/sessions
- WCAG 2.2 ölçütleri: https://www.w3.org/WAI/WCAG22/quickref/
