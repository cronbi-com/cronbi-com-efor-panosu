# Faz 3 — Ekran teslimi ve kapsamlı denetim

Durum: Yerel uygulama ve aşağıdaki kabul kontrolleri tamamlandı. Başlangıç commit'i `4d3db23`; geliştirme dalı `v2-gelistirme`. Kullanıcının görsel incelemesi ve faz commitleri bekleniyor. Bulut Supabase, gerçek Plane verileri, V1 arşivi veya Pages yayını değiştirilmedi.

## Düzeltilen bulgular

| Bulgu | Son davranış ve doğrulama |
|---|---|
| İşletim sisteminin select/tarih listeleri; ok ve alan hizası | Görünen select ve ay alanları özel combobox/listbox/ay seçici oldu. Checkbox çizimi de uygulamaya ait. Semantik HTML form kaynakları gizli tutulur; işletim sisteminin menüsü açılmaz. Üç motorda görünür native select/month sayısı 0; ok merkezleri ve alan ölçüleri eşit. |
| Dar görünümde farklı kutu/aksiyon boyları ve boşluklar | Ortak kontrol yüksekliği, alan/yardım satırı ızgarası, tutarlı boşluk ve mobil araç çubuğu uygulandı. Kapanış tablosunda tutar ile düzeltme aksiyonu arasında ayrı sütun boşluğu var; tablo kendi bölgesinde kayar. |
| %200 metinde kesilme/taşma | Kontrol yüksekliği rem ile büyür; başlık, mühür, saat özeti ve fatura etiketleri gerektiğinde satır kırar. 320 px, %200 metinde ücret ekranı ve açık kişi dökümü üç motorda genel sayfa taşması olmadan sınandı. |
| Tema geçişinde açık satırın zemini eski renkte kalıyordu | Satırın zemin geçişi kaldırıldı. Uyarı/normal durum metin renkleri açık temada güçlendirildi. Durum metinleri ve işaretleri renge ek açıklama taşır. |
| Klavye ve hata bağları | Oklar/Home/End/yazarak seçim, ay ızgarası, yıl girişi, Tab/Escape, seçim sonrası odak ve alan hata ilişkileri uygulandı. Native doğrulama balonu yerine Türkçe form içi hata kullanılır. |
| Modal kapanışında odak body üzerinde kalabiliyordu | Form yenilendikten sonra açılan modal, kapandığında yeniden oluşturulmuş açma düğmesine döner. İç ay seçicide Escape yalnız seçiciyi kapatır; sonraki Escape ana modalı kapatır. |
| Başarılı düzeltme yanıtı bağlantıda kaybolunca tekrar kayıt çoğalıyordu | Gerçek UI + SQL ile kusur üretildi (iki düzeltme). Yeni title/düzeltme formu aynı UUID'yi tekrar denemede korur. Düzeltmeden sonra aynı senaryo tek kayıt verdi; SQL regresyon testi eklendi. |
| Çalışan hesap dışına alınırken önizlemede kişi kayboluyordu | Önce/sonra kişi birleşimi gösterilir; çıkan satırda “Hesap dışı” yazar. Çalışan tanımı tüm açık aylar için ayrı karşılaştırılır. |
| Düzeltme silmede önizleme güncel ayı seçiyordu | Kaydın gerçek hedef ayı kullanılır. Ay değiştiren düzeltmede eski ve yeni açık hedef birlikte gösterilir. |
| Alan erişilebilir adı yardım metnini tekrarlıyordu; favicon eksikti | Etiket ve yardım ilişkileri ayrıldı; yerel SVG favicon eklendi. |

Görsel dil değişmedi: onaylı belge/takvim yerleşimi, fontlar, çizgili zemin ve açık/koyu tema korundu. Taslak HTML ve demo gezinme ekranları repoya alınmadı.

## Gerçek ekran akışları

Tüm yazma kontrolleri yerel Supabase Auth → Edge Function → PostgreSQL üzerinden yürütüldü; frontend API'si sahte yanıtla değiştirilmedi. Bağlantı kaybı testinde gerçek sunucu yanıtı alındıktan sonra yalnız tarayıcıya giden yanıt kesildi.

- Çalışan girişi, ay seçimi, yerinde kişi/görev/fatura açıklaması, CSV indirme ve çıkış tamamlandı. Çalışanın yönetici URL'sine gitmesi engellendi; aynı token ile gerçek yönetici API isteği 403 verdi.
- Devam eden ayda anlaşma/ilerleme ve varsa fazla efor taslağı gösterildi; kesin eksik ücret veya nihai fatura gösterilmedi. 0 saat durumu açıkça ayrıldı. Etiketsiz atanmış iş kişi dökümünde açılabilir; yönetici kontrollerine taşınmadı.
- Title oluşturma, alan bazlı kişisel istisna (0 dahil), istisna kaldırma, iki kişiye toplu atama, çalışan ekleme/dışlama ve yeniden okuma tamamlandı.
- Hedef/tolerans değişimi ve geçersiz yüzde reddi sınandı; 210 saat / %5 / %15 için 199,5–241,5 sınırları doğrulandı. Yerel kural tekrar 200 / %10 / %10 yapıldı.
- `1250.50`, `1.250,50` ve kuruşlu düzenleme gerçek formda denendi. Geçmiş dönem düzeltmesi ekleme, düzenleme, mutabakat zorunluluğu ve silme sınandı. Negatif toplam kapanışı engelledi; deneme kaydı daha sonra UI üzerinden silindi.
- Kaydedilmemiş değişiklikte kal/bırak ve önizlemeden düzenlemeye dön davranışları sınandı. Girdiler onaydan önce korunur; kayıt sırasında ikinci işlem engellenir.
- Firefox'ta depolanan oturumun süresi test amacıyla eskiltildi: gerçek Auth refresh 200, yeni erişim tokenı ve giriş korunması doğrulandı. Token çıktıya yazılmadı. Geri/ileri gezinme ve çevrimdışı hata → bağlantı sonrası “Tekrar dene” başarılıydı; sahte 0 hesap üretilmedi.
- Toplantı onayı olmadan kesinleştirme reddedildi. Gerçek kesinleştirme tamamlanıp yanıt kesildikten sonra aynı istek anahtarıyla tekrar deneme `replayed: true` verdi; ikinci döküm oluşmadı.
- Yerel Aralık kesinleştikten sonra Ocak title saatlik/sabit bedeli değiştirildi. Aralık `board` yanıtı önce/sonra birebir aynı kaldı; kapalı ay formu kilitliydi.

Kapanış testinde farklı title ve kuruşlu düzeltme kullanıldığından yerel örnek Aralık KDV dahil sonuçları sırasıyla 104.280,00 / 96.000,00 / 84.876,61 / 87.072,00 / 0,00 TL olarak doğrulandı. Bunlar gerçek şirket tutarı veya varsayılan ücret değişikliği değildir. Yönetici örneğindeki 241,8 saat / 6.104,00 TL ek / 93.724,80 TL toplam ayrıca çekirdeğin bağımsız beklenen değer testlerindedir; S/M/L görev toplamına sahte ondalık saat eklenmedi.

## Tarayıcı ve erişilebilirlik kanıtı

| Ortam | Denetim |
|---|---|
| Chrome / Chromium 158.0.8127.108 | Ücret formu + açık kişi dökümü; 4 genişlik × 2 tema, toplam 16 durum; klavye/seçici/checkbox |
| WebKit 27.2 | Aynı 16 durum ve klavye/seçici/checkbox |
| Firefox 159.0 | Aynı 16 durum ve klavye/seçici/checkbox; oturum/ağ/gezinme |
| Chromium yönetici sekmeleri | Çalışanlar, kurallar, kesinleştirme, geçmiş; 320/1440 px × açık/koyu = 16 durum; yeni title modalı ve iç ay seçici |

Toplam 64 ekran durumu ve iki modal durumu axe WCAG 2 A/AA, 2.1 AA, 2.2 AA etiketleriyle tarandı: bildirilen ihlal 0. Ücret/pano 48 durumunda genel taşma, görünür native select/month, eşit alan ve ok hizası ölçümleri geçti. Altı ekran/motor birleşiminde ayrıca 320 px / %200 metin kontrolü geçti. Ekran görüntüleri görsel olarak incelendi; fiziksel telefon kullanılmış gibi raporlanmadı.

Izgara zemin nedeniyle axe bazı kontrastları `incomplete` bıraktı. Bunlar temiz test sayılmadı: zeminlerin kendisi ve iki ızgara çizgisinin kesişimiyle daha olumsuz renk bileşimi ayrıca hesaplandı. Ana metin renkleri için en düşük oran açık temada 4,71:1, koyu temada 5,17:1; kontrol sınırı/zemin oranı sırasıyla 4,42:1 / 4,55:1. Klavye odağı, popup içi gezinme, hata metinleri ve ekran büyütme ayrıca incelendi.

Bu sonuçlar WCAG sertifikası veya bütün işletim sistemlerinde fiziksel cihaz testi değildir. Testler macOS üzerinde üç tarayıcı motorunda yapıldı; Windows/Android/iOS ve ekran okuyucu ile ayrıca fiziksel kabul yapılmadı. Özel çizim ve yerel fontlar platform farklarını azaltır; desteklenen güncel tarayıcılar ES2022, dialog ve modern CSS özelliklerini gerektirir.

## Otomatik kontroller

- `npm run check`: Prettier/TypeScript; 209 çekirdek, servis ve gösterim testi + 16 SQL testi PASS.
- `npm run test:integration`: gerçek yerel Auth/PostgreSQL/PostgREST, rol ve eşzamanlılık 8/8 PASS. Uygulama veri tabanı sıfırlanmadı; testlerin kendi geçici kimlik/verileri temizlendi.
- `npm run build`: PASS; gerçek Supabase SDK dahil paket yaklaşık 79,38 kB gzip JavaScript. Bu ağ performans ölçümü değildir.
- `npm audit`: bildirilen açık 0; shell sözdizimi, diff boşlukları ve paket/gizli değer kontrolü geçti.
- Ara commit denetimi: önizleme sunucu iş grubu ayrı temiz kaynak kopyasında doğrulandı; UI grubu tamamıyla mevcut hesap/servis testlerini korur.

Bu turdaki toplam otomatik uygulama testi 233'tür; tarayıcı ölçümleri bu sayıya eklenmedi. Önceki pgTAP/Edge smoke sonuçları tekrar çalıştırılmış gibi bu toplama dahil edilmedi.

Tarayıcı senaryoları, ölçümler ve görüntüler git dışı `output/playwright/` altında; yerel CLI kayıtları `.playwright-cli/`, otomatik kontrol günlükleri `.local/` altındadır. Gerçek şifre/token veya test oturum dosyası repoya eklenmez.

## Commit ve sonraki durak

Kullanıcı commit/push yapar. `4d3db23` sonrası üç bağımsız iş grubu:

1. `08-onizleme.sh`: sunucu önizlemesi, iki ay/dışlanan kişi karşılaştırması ve kayıt kimliği SQL regresyonu; 3 dosya.
2. `09-arayuz.sh`: uygulama, özel kontroller, tema/yerleşim, fontlar, derleme/bağımlılıklar ve gösterim testleri.
3. `10-yerel-kabul.sh`: güvenli yerel başlatma/örnek hazırlama ve güncel kurulum/API/teslim belgeleri.

Mesajlar ve açık dosya listeli betikler git dışında `/tmp/cronbi-efor-commit-mesajlari/` altındadır. Betikler dalı, başlangıç/sırayı ve boş index'i denetler; push veya yayın yapmaz. Onaylı tek UI işinin geliştirme sırasındaki düzeltmeleri yapay fix commitlerine bölünmedi.

Sonraki işler:

1. Kullanıcının bu ekranları incelemesi ve faz commit/push işlemleri.
2. Bulut Supabase: SQL migration'ları, Auth ayarları/iki hesap/rol bağları, secrets, Edge yayını ve boş ortam erişim kontrolü. Her adımı kullanıcı uygular; MCP yok.
3. Faz 4: gerçek Plane erişimi, gece aktarımı/manuel kaynak yenileme, V1 görev kimlikleri ve Kasım arşivi, Aralık geçişinin gerçek veri karşılaştırması. Geçmiş doğrulanana kadar bulutta kesinleştirme hazır işareti kapalı kalır.
4. Faz 5: üretim veri/akış kontrolü, yedek/geri dönüş ve kullanıcı onayıyla Pages yayını.
5. Proje sonunda bu projeye ait yerel örnek DB/konteynerler, hesaplar, özel dosyalar, test çıktıları ve eklenen tarayıcı önbellekleri envanterle temizlenir. Başka projeler veya bulut/GitHub kopyası silinmez; karşı bilgisayara devir yok.

Yerel Aralık bu kabul testi sırasında kesinleşti; Ocak açık kaldı. Başlatma betiği kayıtları sıfırlamaz. İnceleme adresi `http://127.0.0.1:58300`; kullanıcının başlatma terminali açık kalmalıdır.
