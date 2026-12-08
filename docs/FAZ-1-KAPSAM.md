# Faz 1 — Hesap ve görev kuralları kapsamı

Durum: Kullanıcı bu kapsamı ve etiket/dönem davranışlarını onayladı. Yerel uygulama ve doğrulama tamamlandı; teslim incelemesi ve kullanıcı commit/push işlemleri bekleniyor. Supabase ve yayın bu faza dahil değildir.

## Amaç ve sınır

Doğru görevlerden doğru aya, doğru kişiye, kuruşu kuruşuna hesap üretmek. Bu faz saf hesaplama modülleri ve sentetik veriyle testleri içerir. Ekran, Supabase tabloları, giriş hesapları, gerçek Plane çekimi, canlı veri taşıma veya yayın içermez. HTML taslağı repoya eklenmez.

## Ölçülen başlangıç

- Yeni repo v2-gelistirme dalında; başlangıç commit'i d7eb98d. İnceleme başında çalışma ağacı temiz.
- V1 yerel kaynak commit'i af1b32d. Yerel origin/main referansı 8468953; fark yalnız eski T5 toplantı etiketinin eklenmesi. Checkout/pull yapılmadı, eski kaynak değiştirilmedi.
- V1'in pano/hesap.py, pano/ayarlar.py, pano/arsiv.py, pano/plane.py ve tests/test_hesap.py dosyaları incelendi.
- V1 test komutu: PANO_KISILER='{"haric":{},"ad":{}}' .venv/bin/python -m unittest discover -s tests -t . → 84 test, OK. Gerçek kişi ayarları yerine boş test ayarı verildi; ağ çekimi yapılmadı. Bu sonuç V2 testi değildir.
- Yerelde Node v26.13.0 ve npm 11.20.0 mevcut. Deno kurulu değil; bu faz onu veya bir sunucuyu gerektirmeyecek.

## Teknik öneri ve dosyalar

Saf hesaplama çekirdeği TypeScript olacak. Aynı kaynak ileride arayüz önizlemesinde ve Supabase Edge Functions içinde kullanılabilecek. Resmî Supabase belgeleri Edge Functions'ın TypeScript desteğini açıklar: https://supabase.com/docs/guides/functions

Kesinleşecek tutarı tarayıcı belirlemez. Sunucudaki işlem, güvenilir görev ve parametrelerden aynı çekirdekle yeniden hesaplar. Faz 2'de veritabanı işlemine veri sürümü koşulu ve yetki kontrolü eklenir. Ayrı istemci/sunucu formülleri yazılmaz.

Önerilen yapı:

- package.json, package-lock.json, tsconfig.json: sabitlenmiş geliştirme bağımlılıkları, test ve tip kontrolü.
- src/domain/types.ts: görev, dönem, parametre, hesap sonucu ve uyarı sözleşmeleri.
- src/domain/money.ts: ondalık girdilerin kesin çözümlenmesi, kuruş işlemleri ve yuvarlama.
- src/domain/payment.ts: sıfır saat istisnası, tolerans, sabit bedel, fark, düzeltme ve KDV dökümü.
- src/domain/tasks.ts: süre etiketi sınıflama, görev hiyerarşisi ve kişi bazlı sayım.
- src/domain/periods.ts: İstanbul tarihleri, açık/kapalı dönem ve tek ödeme için dönem seçimi.
- tests/domain/*.test.ts ve tests/fixtures/: sentetik girdiler ve bağımsız beklenen sonuçlar.
- Bu belge, README ve gerekirse KARARLAR: kullanım komutları ve kullanıcı onaylı son kararlar.

Para ve süre ondalıkları JavaScript kayan nokta aritmetiğiyle hesaplanmaz. Para içeride tam kuruş, süre yüzde bir saat, yüzdeler yüzde bir yüzde birimiyle tutulur; çarpma/bölme BigInt ile yapılır. Yarım kuruşlar sıfırdan uzağa yuvarlanır; negatif düzeltmelerde de simetriktir. Gösterim yuvarlaması sonraki hesaba aktarılmaz. Dış veri sözleşmesinde kesin ondalık/tamsayı dizgeleri kullanılır; JSON'a BigInt doğrudan yazılmaz.

Hedef/toleranstan türetilen saat sınırları yüzde bir saate yuvarlanır; fark bedeli kuruşa, toplam KDV de toplam KDV hariç bedel üzerinden bir kez kuruşa yuvarlanır. Bu hassasiyet sınırı açıkça test edilir. Negatif/NaN/sonsuz, hatalı tarih, desteklenmeyen hassasiyet ve eksik zorunlu veri açık hata üretir. Saat ve ücret sıfır değerleri yok sayılıp varsayılana dönüştürülmez.

## Korunacak V1 davranışları

| Koşul | V2 davranışı |
|---|---|
| Durum grubu completed | Tarih ve etiket kuralları uygunsa sayılır; görünen durum adına bağımlılık yok |
| target_date var | Tamamlanmış işin ayını bu tarih belirler |
| target_date yok | completed_at, Europe/Istanbul takvim gününe çevrilir |
| Sadece start_date var | Tamamlanmış işin ayı buradan çıkarılmaz; ilgili kontrol üretilir |
| Çoklu atanan | Her uygun kişiye tam süre; eşit bölüştürme yok |
| Dışlanan hesap | Kimliğe göre dışlama korunur; görünen isim değişikliği sonucu değiştirmez |
| Aktif alt görev var | Üst görevin kendi süresi sayılmaz; alt görevin tamamlanması beklenmez |
| Yalnız cancelled/backlog alt görevler var | V1 gibi üst görev süresi korunur; Sprint Backlog alt görevi de bu grup istisnasına dahildir |
| Üst ve alt farklı kişide | Üst yine sayılmaz; süre etiketli ilgili üst görev için kontrol uyarısı korunur |
| Önceden kesinleşmiş dökümde süreyle sayılmış görev | Tarih, etiket veya atanan değişse de başka aya/kişiye yeniden sayılmaz |
| Önceden yalnız süresiz görünmüş görev sonradan boylandırıldı | Ödenmiş kabul edilmez; uygun açık döneme bir kez girebilir |
| started/unstarted veya Sprint Backlog | V1'in açık görev görünürlük tarihleri korunur; tamamlanmadan saat toplamaz |
| cancelled veya görünmez backlog işi | Görünmez ve sayılmaz |
| Bilinmeyen durum/çözülemeyen etiket kimliği | Etiketsiz varsayılmaz; çekim hatası olarak reddedilir |

V1'in takvim ve hafta sonu işaretleri korunabilir; hafta içi gün sayısı ücret hedefi olarak kullanılmaz. V1'in ay başında otomatik kesinleştirmesi V2'ye taşınmaz.

## Süre etiketi matrisi — onaya sunulan netleştirme

Etiket adları baş/son boşlukları ve büyük/küçük harf farkından arındırılır; yinelenen aynı S etiketi iki ayrı boy sayılmaz. Konu/kişi/toplantı etiketleri tek başına süre değildir.

| Süre etiketi durumu | Saat hesabı | Görünürlük / kontrol |
|---|---|---|
| Tek S, M veya L | 3, 6 veya 9 saat | Tamamlanmış ve diğer koşulları uygun görev sayılır |
| Tek yeni boy + eski süre etiketi | Yeni boy kullanılır | Eski etiket sonucu değiştirmez; tek başına kesinleştirme engeli yaratmaz |
| Birden fazla farklı yeni boy: S + M vb. | Sayılmaz; ilkini rastgele seçme yok | İlgili görev için boy çakışması kontrolü; tamamlanmış sayılabilir görevse kesinleştirme engeli |
| Yalnız eski XS/SM/MD/LG/XL/T1–T5 | Sayılmaz | Yeni boylandırma uyarısı; tamamlanmış sayılabilir görevse kontrol çözülmeden kesinleştirme yok |
| Eski XXL | Sayılmaz | V1 bunu tanıdığı fakat süre vermediği için yeni boylandırma uyarısı önerilir |
| Hiç tanınan süre etiketi yok, atanan var | Sayılmaz | Yalnız çalışan dökümünde açılabilir bildirim; yönetici kontrol listesine ve kapanış engeline eklenmez |
| Hiç tanınan süre etiketi yok, atanan yok | Sayılmaz | Görünmez |
| Tanınan süre etiketi var, atanan yok | Sayılmaz | Tamamlanmış ilgili görev için atama kontrolü |

Üst görevin süre dışı bırakılması etiketsizlik değildir: alt görevler nedeniyle zaten sayılmayan üst için yeni boy istemeyiz. Çalışana etiketsiz bildirim de iptal/backlog veya arşivde ödenmiş işi geri getirmez. Birden çok nedene sahip görev tek kontrol kaydında nedenleriyle gösterilebilir; yönetici panelini şişiren yinelenmiş satırlar üretilmez.

## Birden fazla açık ayda geç iş — onaya sunulan uygulama

V1 ayları otomatik kapattığı için normal akışta bir açık ay kalıyordu. V2 manuel kesinleştirmeyle birden fazla açık ay bırakabilir. Aynı geç iş her açık ayın dökümüne bağımsız eklenmemelidir.

- Görevin ait olduğu ay açıksa orada kalır.
- Görevin ait olduğu ay kesinleşmişse ve görev henüz ödenmediyse, kaynak aydan sonraki kronolojik ilk açık aya yalnız bir kez yerleştirilir.
- Örnek: Kasım kesin; Aralık ve Ocak açık. Kasım'a ait, henüz sayılmamış yeni S görevi yalnız Aralık'a 3 saat ekler; Ocak'a ayrıca eklemez.
- Uygun açık dönem yoksa iş kaybolmaz; dönem açılana kadar bekleyen kayıt olarak kalır. Gelecek ay kendiliğinden açılıp ücret oluşturulmaz.
- Dönem kapanışı/yenileme yarışının kalıcı kayıt kontrolü Faz 2'dedir. Bu faz yalnız saf seçim sonucunu doğrular.
- V2 hesaplaması yalnız Aralık 2026 ve sonrasına uygulanır. Kasım V1 kaydı yeni kuralla hesaplanmaz; Kasım'dan devreden yeni ödenmemiş iş kaydı ayrıca tanınır.

## Kabul senaryoları

### Ücret ve hassasiyet

Örnek parametreler: sabit 72.000 TL, fark bedeli 280 TL, hedef 200 saat, tolerans iki yönde %10, KDV %20.

| Çalışılan saat | KDV hariç hizmet toplamı | KDV dahil toplam |
|---:|---:|---:|
| 0 | 0,00 TL | 0,00 TL |
| 3 | 22.440,00 TL | 26.928,00 TL |
| 10 | 24.400,00 TL | 29.280,00 TL |
| 170 | 69.200,00 TL | 83.040,00 TL |
| 179,99 | 71.997,20 TL | 86.396,64 TL |
| 180 | 72.000,00 TL | 86.400,00 TL |
| 200 | 72.000,00 TL | 86.400,00 TL |
| 220 | 72.000,00 TL | 86.400,00 TL |
| 220,01 | 72.002,80 TL | 86.403,36 TL |
| 230 | 74.800,00 TL | 89.760,00 TL |
| 241,8 | 78.104,00 TL | 93.724,80 TL |

- Birim bedel, sabit tutar, hedef, tolerans ve KDV değişince hesap yeni değerlerle çalışmalı; 280/180/220 sabit kod varsayımı olmamalı.
- Dönemin geçerli parametresi seçilmeli; kişisel alan bazlı istisna → title → varsayılan önceliği, sıfır değer ve aynı ayda geçerli sürüm test edilmeli.
- KDV dahil sabit girişinden KDV hariç karşılık kuruşla türetilmeli; tekrar tekrar çevirmeyle tutar kaymamalı.
- Pozitif/negatif parasal düzeltme saati veya yüzdeyi değiştirmemeli; hedef ay KDV'si toplam üzerinden hesaplanmalı. Düzeltmesiz sıfır saat kesin 0; onaylı geçmiş dönem düzeltmesi varsa ayrı parasal kalem olarak görünür.
- Negatif nihai tutar açık engel üretmeli; otomatik sıfırlama yapılmamalı.
- Yuvarlama sınırlarında pozitif/negatif yarım kuruş, ondalık birim bedel ve yüksek ama desteklenen değerler bağımsız beklenenlerle sınanmalı.

### Görev ve dönem

- Etiket matrisinin her satırı; boşluk/harf farkları; tekrar eden etiket; ID olarak gelen etiket; bilinmeyen ID ve yanlış veri biçimi.
- Üst/alt görev aynı ve farklı kişide; henüz tamamlanmamış çocuk; yalnız iptal/backlog çocuk; çok seviyeli hiyerarşi; döngülü/eksik hiyerarşide sessiz yanlış toplam yerine veri hatası.
- Çoklu atanan ve dışlanan hesap; tanınmayan üye kaybolmadan kontrol; atamasız görevin görünürlüğü.
- Ay/yıl sınırı, İstanbul günü, tamamlanmamış işin sayılmaması, target_date önceliği ve başlangıcın ayı değiştirmemesi.
- İki açık ayda yalnız bir kez geç sayım; kaynak ay açıkken taşımama; arşivde sayılmış işte tarih/kişi/boy değişince yeniden saymama.
- Tekrarlanan veri girdisinin aynı görev kimliğiyle çift sayılmaması; görev kimliği olarak proje + kalıcı Plane ID kullanımı. Görünen görev kodu/adı yalnız gösterimdir.
- Süre dışı bırakılan üst görev ve etiketsiz çalışan bildiriminin yönetici kontrol sayısını şişirmemesi.

## Teslim ve commit planı

Test komutu, tip kontrolü, veri sözleşmesi ve sınırlar FAZ-1-TESLIM.md içinde raporlanır. Bu sonuç yalnız hesap çekirdeğine aittir; gerçek servis bağlantısı, ekran veya veri geçişi testi değildir.

Önerilen iş grupları:

1. Temel hesaplama, kesin para işlemleri ve bunların testleri.
2. Görev sınıflama, dönem/tek sayım, parametre seçimi ve bunların testleri.

Ortak tipler/dosyalar bağımlılığa göre ilk gruba alınır; her ara commit tek başına test edilebilir olmalı. Kesin dosya listeleri ve commit mesajları faz sonunda hazırlanır. Commit/push kullanıcı tarafından yapılır. Bu kapsam belgesi de ilgili faz commit'ine dahil edilir; sırf plan için ayrıca gönderim gerekmez.
