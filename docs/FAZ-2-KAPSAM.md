# Faz 2 — Supabase veri ve erişim altyapısı kapsamı

Durum: Kullanıcı kapsamı onayladı. MCP kullanılmayacak; Supabase kurulum komutlarını kullanıcı uygulayacak. Yerel uygulama ve zorunlu testler tamamlandı; teslim incelemesi/commit bekleniyor; bulut projesinde değişiklik yapılmadı.

## Başlangıç ve amaç

Faz 1 kullanıcı tarafından 4851178 ve 6d6c1f9 commitleriyle v2-gelistirme dalına gönderildi. Yerel/uzak dal eşleşmesi ve temiz çalışma ağacı doğrulandı. 153 test önceki fazın kabul tabanıdır; bu plan çalışmasında uygulama değişmediği için testler yeniden çalıştırılmadı.

Bu faz hesap çekirdeğini güvenilir kayıt ve gerçek rol kontrolüne bağlayacak. Ortak çalışan hesabı tüm ekip dökümlerini okuyacak; ayrı yönetici hesabı ücret/kişi/title/düzeltme işlemlerini yapıp dönem kesinleştirecek. Ürün ekranları Faz 3'tedir.

## Yetki sınırı

Önce yerel Supabase/test veritabanında migration, Auth, erişim ve eşzamanlı işlem testleri hazırlanacak. Gerçek hesap/ücret, Plane anahtarı veya bulut veritabanı parolası şu anda gerekmez. Supabase bulutuna migration uygulama, gerçek hesap açma, Edge Function yayınlama, GitHub Secrets değiştirme veya Pages yayını ayrı kurulum adımında açıklanacak; bu kapsamın onayı bunları sessizce uygulama yetkisi değildir.

## Giriş hesapları

- Panonun girişleri Supabase Auth üzerinde iki ayrı kimlik olacak. Ortak çalışan hesabı ve yönetici hesabı aynı parolayı veya aynı Auth kimliğini paylaşmayacak.
- Önerilen görünen adlar cronbi-ekip ve cronbi-yonetici; üretim adları ve şifreleri kurulumda belirlenecek, kodda sabit gerçek parola bulunmayacak.
- Supabase Auth parola girişi e-posta/telefon temellidir. Kullanıcı adı ekranını korumak için yalnız tanımlanmış iki kullanıcı adını Auth kimliğine eşleyen sunucu giriş işlemi hazırlanacak. Eşleme özel ayardır; tarayıcı yeni kullanıcı veya rol üretemez.
- Parola Supabase Auth'a iletilir; uygulama tablolarında kopyası saklanmaz. Girişte deneme sınırlaması ve genel hata mesajı olur; hesap var/yok bilgisi ayırt edilmez. Parola/token loglanmaz.
- Uygulamada herkese açık kayıt ekranı yoktur. Uygulama allowlist'inde olmayan bir Auth kullanıcısı, geçerli JWT taşısa bile verilere erişemez. Bulut kurulumunda genel kayıt da kapatılacak.
- Rol ve etkinlik, kullanıcının düzenleyebileceği user_metadata alanından alınmaz; özel uygulama hesap tablosundan denetlenir. Devre dışı hesabın eski oturumu yönetici işlemine yetmez.
- Paylaşılan hesapların geçmiş kayıtları hesap kimliğini belirtir; işlemi fiziksel olarak hangi çalışanın yaptığını kanıtladığı iddia edilmez.

## Veri modeli

Tabloların amacı aşağıdadır; bunlar yeni yönetici sekmeleri değildir. Şema, foreign key/check/unique kısıtlarıyla hazırlanacak.

| Veri | Amaç |
|---|---|
| app_accounts | Auth kimliği, employee/admin rolü ve etkinlik; uygulamadan rol yükseltme yolu yok |
| staff ve titles | Plane üye kimliğiyle çalışanlar ve yöneticinin adlandırdığı ücret title'ları |
| parameter_versions | Varsayılan/title/kişisel ücret ve ortak hesap kuralının ay/revizyon sürümleri |
| assignment_versions | Kişinin title atamasının dönemsel geçmişi; atama kaldırma dahil |
| periods | YYYY-MM dönem, açık/kesin durumu; Kasım V1 biçimi ayrı işaretli |
| source_runs | Aktarım durumu, son başarılı tam görev çekimi, önceki başarılı çekim ve kaynak özeti |
| adjustments | Kaynak/ hedef dönem, kişi, net tutar, yön, gerekçe ve mutabakat; hedef açıkken düzenleme/silme |
| review_snapshots | Sunucunun hesapladığı, yöneticiye gösterilecek sonuç ve dayandığı veri sürümü |
| final_snapshots | Dönem başına tek, görev/kişi/ücret/parametre/düzeltme dahil değişmez döküm |
| paid_tasks | Proje + kalıcı görev kimliğiyle global tek sayım; kişi başına tekrar anahtarı yok |
| audit_events | Ayar, atama, düzeltme, aktarım ve kesinleştirme olaylarının yönetici geçmişi |
| runtime_state | Veri sürüm sayacı ve eşzamanlı yazmaları sıralayan tek durum kilidi |

İç operasyon/ham çekim tabloları özel şemada tutulacak. API'ye açılan veri yüzeyinde açık GRANT ve RLS olacak; yeni tablo/fonksiyonlara otomatik genel erişim verilmez. Paralar veritabanında kesin numeric veya dizge sözleşmesiyle taşınır; JSON sayısına çevrilerek hassasiyet kaybedilmez. Kuruş hesabı yalnız Faz 1 TypeScript çekirdeğinde yapılır; SQL'de ikinci ücret formülü yazılmaz.

## Yetki matrisi

| İşlem | Girişsiz | Ortak çalışan | Yönetici | Aktarım otomasyonu |
|---|---|---|---|---|
| Kullanıcı adı/parola ile giriş denemesi | Sınırlı giriş ucu | Uygulanabilir | Uygulanabilir | Yok |
| Tüm ekibin pano ve kesin fatura dökümünü okuma | Yok | Var | Var | Yok |
| Çalışan görünümünde etiketsiz görev bildirimini okuma | Yok | Var | Ortak panoda var; yöneticiye ayrı liste yok | Yok |
| Title/kişi/ücret/kural yönetimi | Yok | Yok | Var | Yok |
| Parasal düzeltme ve değişiklik geçmişi | Yok | Yok | Var | Yok |
| Kontrol önizlemesi ve kesinleştirme | Yok | Yok | Var | Yok |
| Doğrulanmış görev çekimini kaydetme | Yok | Yok | Yenileme talebi; çekimi kendisi göndermez | Sadece bu amaçla ayrılmış işlem |
| Rol verme veya kendini yönetici yapma | Yok | Yok | Pano üzerinden yok | Yok |
| Kesin dökümü değiştirme/silme | Yok | Yok | Yok | Yok |

Ücret kaydetmek, yönetici oturumundan gelen rakamları nihai fatura olarak kabul etmek değildir. Sunucu alanları doğrular; dönem değişikliği önizlemesi ve ücret dökümü Faz 1 çekirdeğiyle hesaplanır.

## İşlem ve eşzamanlılık modeli

Ekip ölçeğinde anlaşılır bir başlangıç için hesap girdisini etkileyen yazmalar tek bir veritabanı durum satırında sıralanacak. Görev aktarımı, ücret/atama/kural değişikliği, düzeltme ve kapanış bu kilide uyacak; her başarılı değişiklik sürümü artıracak. Böylece farklı ekranlardan veya otomasyondan gelen işlemler aynı anda yanlış sürümü kaydedemez.

1. Yönetici kontrol ekranını açar. Sunucu kimliği ve admin rolünü doğrular.
2. Veritabanından görevler, çalışan listesi, geçmiş ödenmiş kimlikler, dönemler, parametreler, düzeltmeler ve veri sürümü tutarlı tek girdi olarak alınır.
3. Sunucu bu girdiden Faz 1 çekirdeğiyle hesaplar; bloklayan kontrolleri ve tutarları üretir. Önizleme kayıt edilirken sürüm tekrar karşılaştırılır; arada değiştiyse önizleme yayımlanmaz.
4. Yöneticiye bir review_id ile aynı sonuç gösterilir. Tarayıcı toplam tutarı değiştirerek bu kaydı yazamaz.
5. Yönetici toplantı/mutabakat kontrolünü onaylayıp kesinleştirmeyi ister; istek review_id, beklenen sürüm ve tekrar denemeye dayanıklı işlem anahtarı taşır. Son onay sessizce Plane'den yeni veri çekmez.
6. Veritabanı kilidi altında rol, dönem, kaynak durumu, sürüm, önizleme sahibi/içeriği ve engeller yeniden kontrol edilir. Aynı isteğin tekrarı ikinci ödeme üretmez.
7. Döküm, sayılan global görev kimlikleri, düzeltme kilidi, kesin dönem durumu ve geçmiş kaydı aynı transaction içinde yazılır. Bir adım hata verirse tamamı geri alınır.
8. Sonraki zam/aktarım bu dökümü değiştirmez. Tarayıcı kesin ayı yeniden hesaplamak yerine kaydedilmiş dökümü okur.

Kullanıcı onaylı karar: Kesinleştirme takvim ayı bittikten sonra ve en eski açık dönemden başlayarak yapılacak. Örnek: Aralık açıkken Ocak önce kesinleşmeyecek; önce Aralık kapanacak. Bu öneri kullanıcı kapsam onayına dahildir. Kaynak verisi çekilememiş, aktarım devam ediyor veya son aktarım denemesi başarısızsa kesinleştirme yapılamaz; önceki doğru pano korunur. İlk aktarım/geçmiş kimlik geçişi doğrulanana kadar gerçek dönem kapatılamaz; bu hazır işareti Faz 4'te sağlanır.

Veri sürümü ilk uygulamada tüm hesap girdileri için ortaktır. Başka açık aya ilişkin değişiklik de eski önizlemeyi geçersiz kılabilir; doğruluğu korumak için kabul edilen basit yaklaşımdır. İleride gerekirse dönem bazında daraltılır.

## Sunucu ve veritabanı korumaları

- Auth doğrulaması olmadan JWT içeriğindeki user/role iddiasına güvenilmez. Yönetici yetkisi her yazma işleminde güncel veritabanı kaydıyla kontrol edilir.
- Önizleme/nihai hesap tarayıcı payload'ından kopyalanmaz. Ayrıcalıklı kayıt RPC'leri yalnız güvenilir sunucu yoluna açık olur; public/anon/authenticated için varsayılan EXECUTE ayrıcalığı kaldırılır.
- Ayrıcalıklı servis anahtarları RLS'yi aşabildiğinden yalnız RLS'ye güvenilmez. Kesin döküm ve kapalı dönemin hedef kayıtları için veritabanı kısıtları/trigger'lar da yazma ve silmeyi reddeder.
- SECURITY DEFINER gereken rutinlerde search_path sabitlenir; şema adları açık yazılır. Yetki kontrolü ve dar EXECUTE izinleri birlikte test edilir.
- Yönetici bütün kayıtları doğrudan REST ile güncelleyemez; kullanıcıya açık mutasyonlar rol denetimli sunucu işlemlerinden geçer. Aktarım yetkisi ücret veya kesinleştirme yetkisi sağlamaz.
- Fiziksel veritabanı sahibi şemayı değiştirebileceğinden bu kilit, platform sahibi müdahalesine karşı kriptografik garanti değildir; uygulama ve otomasyon yollarında korunur.

## Ücretsiz proje için kayıt hacmi

Her gece tüm ham veriyi sonsuza kadar çoğaltma yapılmayacak. Mevcut ve önceki başarılı çekim korunur; son başarısızlık bilgisi ayrıca tutulur. Kesin döküm, hesabını yeniden açıklamak için gerekli veriyi kendi değişmez içeriğinde taşır. Süresi geçmiş, kullanılmayan önizlemeler ve referanssız geçici çekimler temizlenebilir; kesin dökümler, ödenmiş görev kimlikleri ve gerekli geçmiş kayıtları otomatik silinmez. Gerçek veri boyutu Faz 4'te ölçülür; Free kapasitesine koşulsuz yeterlilik sözü verilmez.

## Yerel çalışma ve dosyalar

Önerilen eklemeler:

- supabase/config.toml ve sürümlü supabase/migrations/*.sql.
- supabase/tests/database/*.sql: gerçek Postgres rol/kısıt/transaction testleri.
- supabase/functions/: giriş, pano okuma, yönetici komutları ve iç aktarım kayıt uçları.
- src/server/: kimlik/rol doğrulama, girdi toplama ve Faz 1 çekirdeğiyle hesaplayan servisler.
- tests/server/ ve yerel bütünleşme senaryoları; gerekli test komutları ve sabit geliştirme bağımlılıkları.
- .env.example: sadece değişken adları/boş örnekler. Gerçek anahtar veya parola yok.
- Veri sözleşmesi, kurulum ve Faz 2 teslim belgeleri.

Makinede Supabase CLI 2.98.2 ve OrbStack uygulaması mevcut. Kapsam hazırlanırken Docker sunucusu kapalıydı; kullanıcı daha sonra ortamı başlattı ve yerel testler tamamlandı. Uygulama onayından sonra yerel test altyapısı kurulacak; global CLI'yi başka projeleri etkileyecek şekilde kendiliğinden güncelleme yapılmayacak. Projede kullanılan CLI sürümü sabitlenecek. Yerel project_id ve portlar mevcut projelerle çakışmayacak şekilde seçilecek. Gerçek bulut projesine link/push/db reset yapılmayacak.

## Kabul ve kırma senaryoları

- Migration'lar boş yerel veritabanında uygulanır; yeniden kurulum aynı şemayı üretir. Şema denetimi/lint ve Faz 1 test tabanı geçer.
- Girişsiz, allowlist dışı, çalışan ve yönetici kimlikleri gerçek yerel Auth/DB akışında denenir. Çalışan doğrudan tablo, RPC veya HTTP çağrısıyla ayar/fatura değiştiremez; metadata ile rol yükseltemez.
- Dönemin kaynak/sabit/kişisel parametreleri ve düzeltmeleri kaydolup yeniden okunur; boş istisna kaldırma ve sıfır ücret korunur. Hatalı/eksik alanlar reddedilir.
- Yeni ayar/aktarım/düzeltme eski önizlemeyi geçersiz kılar. İki yönetici sekmesi, iki kesinleştirme isteği ve kesinleştirmeyle yarışan aktarım gerçek ayrı bağlantılarla denenir.
- Kapanışın ortasında kontrollü hata, kısmi döküm veya yarım ödenmiş görev listesi bırakmaz. Aynı işlem anahtarıyla tekrar istek aynı sonuca döner.
- Kapalı döneme doğrudan UPDATE/DELETE, farklı mutasyon veya ayrıcalıklı otomasyon denemesi reddedilir. Yeni ücretlerin eski dökümü değiştirmediği doğrulanır.
- Negatif tutar, KDV dönüşüm kuruş farkı, boy/atama engeli, başarısız aktarım ve takvim ayı bitmemesi kapanışı engeller.
- Birden çok atanana aynı görev aynı kapanışta tam sayılabilir; aynı global kimlik başka dönemde ikinci defa ödenemez.
- Kasım temsili V1 kaydı yeni formülle hesaplanmaz. Gerçek Kasım verisi henüz içeri alınmaz.
- Girişte bilinmeyen kullanıcı/genel hata, deneme sınırı, bozuk/eskimiş token ve devre dışı hesap denenir; test çıktısı gizli bilgi taşımaz.

## Teslim ve commit düzeni

Önerilen iş grupları: (1) veri modeli/RLS ve DB testleri, (2) giriş ve rol denetimli kayıt/okuma servisleri, (3) önizleme/atomik kesinleştirme ve yarış testleri. Bağımlılıklara göre dosya grupları faz sonunda netleştirilecek; her ara commit kendi testleriyle çalışmalı. Kullanıcı commit ve push yapacak. Uzak kurulum komutları, yerel test teslimi kabul edildikten sonra ayrıca hazırlanacak.

## Araştırma kaynakları

- Supabase Auth parola giriş modeli: https://supabase.com/docs/guides/auth/passwords
- RLS, servis anahtarı ve view sınırları: https://supabase.com/docs/guides/database/postgres/row-level-security
- Veritabanı fonksiyonlarının search_path ve EXECUTE izinleri: https://supabase.com/docs/guides/database/functions
- Edge Function kimlik doğrulaması: https://supabase.com/docs/guides/functions/auth
- Yerel CLI ve test ortamı: https://supabase.com/docs/guides/local-development/cli/getting-started
