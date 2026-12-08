# V2 proje kararları

Bu belge 7 Aralık 2026 tarihine kadar kullanıcıyla netleştirilen kararları derler. İş kuralları onaylıdır; hesap çekirdeği Faz 1 kapsamında yerel olarak uygulandı. Veritabanı ve gerçek arayüz geliştirmesi henüz başlamadı. Buradaki bedeller kural örnekleridir; gerçek çalışan ücretleri değildir.

## Süre ve ücret hesabı

- S = 3 saat, M = 6 saat, L = 9 saat; 1 gün = 9 saat.
- Toplantılar da S/M/L ile boylandırılır. Büyük işler gerektiğinde alt görevlere bölünür.
- Başlangıç aylık hedefi 200 saat, alt ve üst tolerans %10: 180–220 saat sınırlar dahil sabit hizmet bedeli.
- 0 saat çalışmada efor hesabından doğan hizmet bedeli 0 TL olur. Bu özel istisnadır.
- 0'dan büyük ve alt sınırdan küçük saatlerde: sabit bedel − (alt sınır − çalışılan saat) × saatlik fark bedeli.
- Üst sınırın üzerinde: sabit bedel + (çalışılan saat − üst sınır) × saatlik fark bedeli.
- Saatlik fark bedeli başlangıçta KDV hariç 280 TL'dir; yönetici doğrudan girer. Sabit bedelden veya maaştan türetilmez.
- Örnek: sabit bedel 72.000 TL, saatlik fark bedeli 280 TL iken 10 saat = 24.400 TL, 170 saat = 69.200 TL, 230 saat = 74.800 TL, 241,8 saat = 78.104 TL KDV hariç.
- Sabit hizmet bedeli ve KDV oranı ayrı parametrelerdir. Sabit bedel KDV hariç/dahil girilebilir; diğer tutar hesaplanır. Efor farkı ve fatura toplamının KDV etkisi gösterilir.
- Para hesabı kuruş duyarlılığında yapılır; gösterim yuvarlaması sonraki hesaplara girdi yapılmaz. Negatif nihai tutar sessizce sıfırlanmaz; kesinleştirme engellenir.

## Parametreler ve yetkiler

- Yönetici adlarını kendisi belirleyerek title oluşturur ve çalışan atar. Kişi başına bir ücret title'ı ve alan bazlı kişisel istisnalar kullanılır.
- Değer önceliği: kişisel istisna → atanmış title → title atanmayanlar için varsayılan. Varsayılanı değiştirmek title bedellerini değiştirmez.
- Hedef ve iki tolerans tüm çalışanlara ortak, geçerlilik ayıyla düzenlenebilir. Bu değişiklik S/M/L sürelerini veya doğrudan girilen ücretleri değiştirmez.
- Ücret değişikliklerinde varsayılan geçerlilik sonraki aydır; açık mevcut ay da seçilebilir. Kesinleşmiş ay değişmez.
- Ortak çalışan hesabı tüm ekibin dökümlerini görür. Ayrı yönetici hesabı ayarları ve kesinleştirmeyi yönetir. Yetkiler veritabanında uygulanır.

## Görevlerin sayılması ve dönem

- Mevcut V1 görev sayılma ve aya atama kuralları korunur: tamamlanmış görev, varsa target_date ayına; yoksa completed_at tarihinin İstanbul gününe göre atanır. Başlangıç tarihi ayı belirlemez.
- Birden çok kişiye atanan görevde süre her atanana tam sayılır. Üst/alt görevlerde V1'in çift sayımı engelleyen kuralları korunur.
- Yeni S/M/L etiketleriyle hesap yapılır. Eski XS/SM/MD/LG/XL ve T1–T5 süre etiketleri yeni boylandırma uyarısıyla ele alınır.
- Süre etiketi olmayan atanmış görevler toplama girmez; yalnız ilgili çalışanın dökümünde açılabilir bildirimde görünür. Yöneticiye ayrı liste eklenmez.
- Atananı da süre etiketi de olmayan görev görünmez. Süre etiketi olan atamasız görev için kontrol uyarısı korunur. Efor Hariç etiketi eklenmez.
- Eski işler gerektiğinde Plane'de S/M/L görevlerine veya alt görevlere bölünür. Aynı iş hem eski üst görev hem yeni parçalardan çift sayılmaz.
- Önceden kesinleşmiş dökümde sayılmış görev yeniden sayılmaz. Kesinleşmiş aya ait geç tamamlanan ve daha önce sayılmamış görev sonraki açık aya girer.
- Kasım 2026 V1 arşivi değişmeden korunur. V2 geçiş dönemi Aralık 2026'dır; gerçek veri geçişi ayrıca doğrulanır.

## Görünüm ve kesinleştirme

- Mevcut görsel tasarım korunur; yeni ekranlar aynı görsel sisteme uyar. Taslak inceleme sekmeleri ürünün parçası değildir.
- Ay sürerken ilerleme ve anlaşma bedeli gösterilir; eksik efor kesintisi veya kesin fatura gösterilmez. Üst sınır üzerindeki ek tutar taslaktır.
- Ay sonu toplantısında dökümler birlikte kontrol edilir. Yönetici incelediği veri sürümünü manuel kesinleştirir; son onayda habersiz yeni veri çekilmez.
- Gece aktarımı, mevcut ay ve kesinleşmemiş geçmiş dönemler için devam eder. İncelenen veri değişirse kontrol yenilenir.
- Kesinleştirme görevleri, geçerli parametreleri, tutarları ve düzeltmeleri birlikte dondurur. Kesinleşmiş dönem yeniden açılmaz veya sonraki zamla hesaplanmaz.
- Geçmiş döneme ait mutabakatla kabul edilen parasal fark, açık hedef dönemde kişi satırından düzeltme olarak kaydedilebilir. Kaynak ay, ek ödeme/indirim, KDV hariç tutar, gerekçe ve mutabakat alınır. Saat ve yüzde değişmez; hedef dönemin KDV oranı kullanılır. Açıkken düzenlenir/silinir, kesinleştirilince kilitlenir.

## Uygulamada tamamlanacaklar

- Ayrıntılı faz planı, veri modeli, API sözleşmeleri ve eşzamanlı kesinleştirme kontrolleri uygulama öncesinde onaya sunulacak.
- Süre etiketlerinin öncelik/engelleme matrisi Faz 1 kapsamında onaylandı ve uygulandı; ayrıntı FAZ-1-KAPSAM.md içindedir.
- Eski arşiv ve Aralık görev geçişi gerçek kaynakla doğrulanacak; örnek veriler canlı veri yerine kullanılmayacak.
- Bulutta SQL/erişim politikaları ve iki onaylı giriş hesabının rol bağları kullanıcı tarafından kuruldu. Kullanıcı tercihiyle Edge yayını CLI yerine panelden yapıldı; paket Git kaynaklarından üretilir. İki hesapla bulut giriş/yetki kontrolü geçti. Gerçek veri aktarımı ve yayın öncesi yedek/yerel geri yükleme doğrulaması tamamlandı; Pages yayını bekleniyor.

## Faz 1 kapsam onayı ve uygulama ayrıntıları

- Tek S/M/L yanında eski etiket varsa yeni boy kullanılır. Birden fazla farklı S/M/L sayılmaz; düzeltme kontrolü üretilir. Eski XXL de yeni boylandırma listesine dahildir.
- Kaynak dönem kapalıysa, henüz ödenmemiş geç iş yalnız sonraki kronolojik ilk açık döneme yerleşir. Kaynak dönem açıksa orada kalır. Uygun dönem yoksa kayıt bekler; kendiliğinden gelecek dönem açılmaz.
- Tam kuruş ve yüzde bir saat aritmetiği kullanılır. Hedef/tolerans sınırı yüzde bir saate, fark tutarı kuruşa, KDV toplam net üzerinden kuruşa yuvarlanır. Yarım değerler iki yönde sıfırdan uzağa yuvarlanır.
- Her parametre sürümü, kendi kapsamının tam alan haritasıdır. Boş kişisel harita istisnayı kaldırır; sıfır tutar istisnayı kaldırmaz. Sabit ücretin giriş biçimi tutarın kendi kaynağından gelir.
- Sıfır saat hizmet bedeli sıfırdır; geçmiş mutabakat düzeltmeleri ayrı para kalemidir ve saat üretmez.
- Son inceleme: hiç görevi olmayan çalışanlar, yönetilen çalışan listesi sağlandığında 0 saat sonuçta yer alır. Süre dışı üst görev için boylandırma istenmez; atama uyarısı tek başına kapanışı engellemez.
- Son denetim: tüm tarihleri eksik tamamlanmış görev ilk açık ayda kontrol edilir; hesap ayı veya saati uydurulmaz. Süreli yaprak görevde eksik tarih kapanışı engeller. Etiketsiz görevlerin çalışan bildirimi kuralı değişmez.
- Son denetim: hedef ayda hesap kadrosuna girmeyen kişiye ait parasal düzeltme sessizce atlanamaz; kadro/düzeltme çözülene kadar kapanış engellenir.
- Son inceleme: KDV dahil girilen bazı tutarlar nete çevrilip net üzerinden KDV hesaplandığında bir kuruş fark üretebilir. İstenen brüt tutar ve dönüşüm farkı sonuçta ayrı döner; fark sıfır değilse otomatik kesinleştirme engeli vardır. Faz 3'te ücret önizlemesi bu durumu açıkça gösterecek; sessiz tutar değişikliği yapılmayacak.

## Gerçek veri geçişi ve yayın ayarları

- Aralık başlangıç varsayılanları kullanıcı tarafından 280 TL/saat, 72.000 TL KDV hariç sabit hizmet bedeli ve %20 KDV olarak onaylandı. Ortak hedef 200 saat, alt/üst tolerans %10'dur; kişisel/title önceliği değişmedi.
- Plane anahtarı yalnız Supabase Edge secrets içinde kullanılır. GitHub gece işi yalnız aktarım anahtarıyla sunucuyu tetikler; görev verisi Actions artifact veya loglarına girmez.
- Kasım özgün V1 gün değerleri ve geçmişte sayılan görevler kalıcı kimlikle korunur. Eski etiketler otomatik S/M/L'ye çevrilmez; görev boyu ekip/yönetici kontrolüyle belirlenir.
- Geçmiş geçiş hazır işareti, gerçek bulut karşılaştırması geçtikten sonra açılır. Bu işaret dönem kesinleştirme değildir; takvim, görev kontrolleri ve mutabakat şartları ayrıca uygulanır.
- Pages yayını ve gece işi yalnız main üzerinde, ayrı açık etkinleştirme ayarlarıyla başlar. Geliştirme push'u kendiliğinden üretim yayını yapmaz.

- Yayın öncesi mantıksal yedek Auth, public ve uygulama şemasını kapsar. Özgün arşiv korunur; yerel motorun tanımadığı pg_attver metaverisi yalnız şema türevinden çıkarılabilir. Veri ve uygulama güvenliği eşitliği geçmeden kurtarma başarılı sayılmaz. Ön yüz geri dönüşü veritabanını geri almaz. Ayrıntılar [yayın ve geri dönüş yönergesinde](YAYIN-GERI-DONUS.md) tanımlıdır.
