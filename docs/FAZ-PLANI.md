# V2 geliştirme fazları

Durum: Kullanıcı faz sırasını ve Faz 0 başlangıcını onayladı. Her geliştirme fazının ayrıntılı kapsamı başlangıcında ayrıca açıklanacak. Faz 0 commit/push tamamlandı. Faz 1 kullanıcı tarafından 4851178 ve 6d6c1f9 ile commit edilip v2-gelistirme dalına gönderildi ve doğrulandı. Faz 2 yerel olarak doğrulandı; kullanıcı 8c12020, ec1edb9 ve fe24a2c commitlerini v2-gelistirme dalına gönderdi ve eşleşme doğrulandı. Faz 3 kapsamı hazır. Kullanıcının istediği ek denetim ve düzeltmeler tamamlandı; sonuçlar docs/FAZ-2-DENETIM.md içindedir. Faz 3 servis ekleri uygulandı ve 218 test geçti; teslim docs/FAZ-3-SERVIS-TESLIM.md içindedir. Gerçek ekranlar ve kapsamlı yerel kabul testleri tamamlandı; sonuçlar docs/FAZ-3-EKRAN-TESLIM.md içindedir. Kullanıcı görsel kabulü ve faz commitlerini tamamladı. Bulutta SQL/Auth/secrets ve CLI gerektirmeyen panel yayını tamamlandı; iki hesapla gerçek giriş/yetki kontrolü geçti. Güncel adımlar docs/BULUT-KURULUM.md içindedir. Supabase MCP kullanılmıyor; bulut kurulumunu kullanıcı yapacak. Bulut SQL adımlarını kullanıcı uyguladı; Edge yayını kullanıcı tarafından yapıldı; Gerçek Plane/V1 geçişi ve bulut hesap karşılaştırması tamamlandı; geçmiş geçiş hazır işareti kullanıcı tarafından açıldı. Pages yayını ve gece otomasyonunun etkinleştirilmesi sıradadır.

## Faz 0 — Başlangıç kaydı

README, güncel kararlar, bu plan ve .gitignore kontrol edilir. Gerçek veri veya taslak eklenmeden kullanıcı ilk commit ve push işlemini main üzerinde yapar. Ardından v2-gelistirme dalına geçilir.

Kabul: Repoda yalnız gerekli başlangıç belgeleri vardır; uzak bağlantı doğrudur; gizli dosyalar dışlanır.

## Faz 1 — Hesap ve görev kuralları

Uygulamanın temel yapısı ve test düzeni kurulur. S/M/L, dönem atama, üst/alt görev, çoklu atanan, eski etiket ve etiketsiz görev davranışları açık koşul matrisiyle uygulanır. Para hesabı ve KDV tek yetkili hesaplama yolundan yürütülür; arayüzün gönderdiği toplamlar güvenilir kabul edilmez. Kesin teknik dosya/modül yapısı faz başlangıcında açıklanır.

Kabul: 0 saat istisnası, 10 saat, 180/220 sınırları, fazla/eksik efor, zamlı parametreler ve kuruş hesapları bağımsız beklenen sonuçlarla test edilir. Çift sayım ve V1 dönem kuralları doğrulanır. Çelişen etiket davranışı koddan önce netleştirilir.

## Faz 2 — Supabase veri ve erişim altyapısı

Sürümlü veritabanı migration dosyaları; ortak çalışan ve yönetici rolleri; title, kişisel istisna, dönem parametreleri, görev kayıtları, değişiklik geçmişi ve parasal düzeltmeler hazırlanır. Kesinleştirme, incelenen sürümü tek işlemde dondurur. Sunucu hesabı yetkileri ve RLS birlikte sınanır.

Kabul: Çalışan yönetici işlemi yapamaz; girişsiz kişi verilere erişemez; kesinleşmiş veri hiçbir uygulama yazma yoluyla değişmez; eşzamanlı aktarım ve onay yanlış sürümü kesinleştiremez. Migration ve erişim testleri önce yerel/test ortamında çalışır; uzak projeye uygulanacak değişiklikler önceden açıklanır.

## Faz 3 — Gerçek çalışan ve yönetici ekranları

Onaylı görsel sistem korunarak gerçek arayüz geliştirilir. Ücret formları, değişiklik önizlemesi, hesap açıklamaları, çalışanın etiketsiz görev bildirimi, düzeltmeler ve kontrol/kesinleştirme gerçek veri akışına bağlanır. HTML taslağı repoya kopyalanmaz.

Kabul: Çalışan dökümü inceler; yönetici ayarı değiştirir, etkisini görür ve kaydeder. Yükleniyor/hata/boş durumları, kaydedilmemiş form koruması, klavye kullanımı, mobil yerleşim ve WCAG 2.2 AA kapsamındaki ilgili kontroller sınanır. Otomatik denetim tek başına uygunluk sertifikası olarak sunulmaz.

## Faz 3 sonu — Bulut Supabase kurulumu

Yerel ekranlar ve testler kabul edilip faz commitleri tamamlandıktan sonra, gerçek veri aktarımından önce yapılır. Kullanıcı migration SQL'leri, Auth ayarları/hesapları, rol bağları, secrets ve Edge deploy adımlarını tek tek uygular. MCP kullanılmaz. Boş ortam giriş/yetki kontrolü yapılır; gerçek veri geçişi tamamlanana kadar dönem kesinleştirme hazır işareti kapalı kalır.

## Faz 4 — Plane aktarımı ve dönem geçişi

Tamamlandı: tam Plane okuması, özgün Kasım arşivi, ödenmiş görev kimlikleri, kadro ve ücretler gerçek bulutta doğrulandı. Aralık sunucu hesabı yerel çekirdekle birebir eşleşti. Kullanıcı geçmiş geçiş hazır işaretini açtı; Kasım kapalı ve Aralık açık kaldı. Teslim: [FAZ-4-TESLIM.md](FAZ-4-TESLIM.md). Uygulama yolu [VERI-GECISI.md](VERI-GECISI.md) içindedir. Canlı geçiş tamamlandı; Pages ve gece otomasyonunun etkinleştirilmesi sonraki fazdadır.

Gece aktarımı ve gerektiğinde elle yenileme hazırlanır. Kaynak veri hatası veya yarım kalan aktarım mevcut doğru dökümü bozmaz. V1'in güncel kaynağı ve Kasım arşivi doğrulanır; yeniden sayımı engelleyen geçmiş görev kaydı korunur. Aralık geçişi gerçek görevlerle karşılaştırılır.

Kabul: Tekrar aktarım çift kayıt üretmez; silinen/değişen görevler açık dönemlerde doğru ele alınır; Kasım tutarları değişmez; geç tamamlanan görev doğru açık aya gider. Gerçek veri ve arşiv public repoya veya Actions loglarına girmez.

## Faz 5 — Uçtan uca doğrulama ve yayın

Devam ediyor: GitHub Pages kaynağı, genel bağlantı değişkenleri ve aktarım secret kaydı hazırlandı. Yayın etkin, gece işi ilk canlı kabulüne kadar kapalı. Gerçek veritabanı yedeği alındı; ayrı yerel PostgreSQL ortamında özgün veri, sahiplik ve uygulama güvenlik eşitliği doğrulandı. Yönerge: [YAYIN-GERI-DONUS.md](YAYIN-GERI-DONUS.md). Kullanıcının PR/main birleştirmesi, ilk Pages yayını ve canlı/otomasyon kabulü bekleniyor.

Girişten kesinleştirmeye tam akış; yetki atlatma, eşzamanlılık, kuruş hesabı, mobil ve erişilebilirlik kontrol edilir. Yedekleme/geri yükleme ve yayın geri alma adımları belgelenir. GitHub Pages yayını ve son üretim adres/köken ayarları kullanıcıyla ilerletilir. Supabase temel kurulumu Faz 3 sonunda, aktarım secrets/otomasyonu Faz 4 içinde yapılmış olur.

Kabul: Test raporu ve veri karşılaştırması incelenir. Kullanıcı onayından sonra PR main ile birleştirilir ve yayın yapılır. V1, yeni sistemin doğrulanması tamamlanana kadar korunur.

## Her fazın teslim ve commit düzeni

1. Faz başlangıcında kapsam, değişecek dosyalar ve kabul ölçütleri açıklanır; kullanıcı onayıyla geliştirilir.
2. Fazın gerekli testleri ve incelemesi tamamlanır; sonuçlar, kalanlar ve varsa sınırlamalar raporlanır.
3. Commit planı iş bazında hazırlanır. Bir fazda bağımsız işler varsa ayrı commit yapılır; henüz yayınlanmamış aynı işe ait düzeltmeler yapay ayrı fix commit'ine bölünmez.
4. Türkçe feat/fix/refactor başlıkları ve mesaj dosyaları hazırlanır; kullanıcıya tam dosya listeleri ve kısa komutlar verilir. Commit ve push işlemlerini kullanıcı çalıştırır.
5. Kullanıcının commit'i sonrası içerik doğrulanır; sonraki faza onayıyla geçilir. Yayın geliştirme push'undan ayrı tutulur.

Faz 0 tek başlangıç işi olarak gruplanabilir. Diğer fazların kesin commit sayısı, biten iş ve dosyalar görülmeden sabitlenmez.
