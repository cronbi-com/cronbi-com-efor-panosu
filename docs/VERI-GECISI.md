# Plane aktarımı ve Kasım geçişi

Gerçek şirket verisi yalnız git dışında işlenir. Eski panonun kesin Kasım kaydı yeni ücret formülüyle hesaplanmaz. SQL/Auth kurulumu ve aşağıdaki geçişin gerçek bulut verileriyle kabulü tamamlanmıştır. Geçmiş geçiş hazır işareti kullanıcı tarafından açılmıştır. Pages yayını ayrı adımdır; sonuçlar [FAZ-4-TESLIM.md](FAZ-4-TESLIM.md) içindedir.

## Kaynak aktarımı

`src/ingest/plane.ts` mevcut Plane v1 API'sinden proje, çalışma alanı üyeleri, durumlar, etiketler ve bütün iş öğelerini salt okunur alır. İmleçler son sayfaya kadar izlenir. Görev sayısının değişmesi, eksik sayfa, tekrarlanan kimlik/imleç, yanlış proje, bozuk tarih veya görev hiyerarşisi çekimi reddeder. Ağ/429/5xx durumlarında en fazla üç deneme yapılır; tüm okuma 90 saniyeyle sınırlandırılır. Sayfa ve toplam veri büyüklüğü de sınırlıdır. Bu, kaynak sistemde transaction snapshot garantisi değildir; çekim sırasında sayısı değişmeden değiştirilen bir görevi Plane API'si ayrıca sürümlemez.

`src/ingest/import.ts` doğrulanmış tam çekimi mevcut begin/finish RPC'leriyle kaydeder. Başarısız okuma önceki başarılı kaynağı korur ve kaynak durumunu başarısız gösterir. Kesinleştirme bu durumda kapalıdır. Başarılı finish yanıtı kaybolursa kaydı başarısıza çevirecek ikinci bir finish gönderilmez. Aynı başarılı istek tekrar kaynak okumaz. Sunucu beklenmedik biçimde durursa mevcut 30 dakikalık run devralma koruması geçerlidir.

Yönetim ekranında **Plane’den güncelle** gerçek çekimi başlatır. **Görünümü yenile** yalnız saklanan durumu tekrar okur. Çalışan hesabı kaynak yenileyemez. Tarayıcı HTTP isteği 120 saniye bekler; bağlantı kesilirse sonuç varsayılmaz, görünümden kaynak durumu kontrol edilir.

Sunucuya dört ek ayar gerekir: `EFOR_PLANE_BASE_URL`, `EFOR_PLANE_WORKSPACE`, `EFOR_PLANE_PROJECT_ID`, `EFOR_PLANE_API_KEY`. Bu ayarlar Supabase Edge secrets içindedir; ön yüze ve GitHub Actions'a Plane anahtarı verilmez. Ayarlar yokken mevcut girişler çalışır, yenileme 503 döner. Panel paketi bu kaynak değişikliklerinden sonra yeniden üretilip kullanıcı tarafından yayınlanmalıdır.

## Kasım arşivi

1. Eski şifreli kesin arşiv git dışında açılır; eski kullanıcı adı/şifre yalnız yerel terminalde sorulur. Özgün çözülmüş baytlar ve SHA-256 korunur. Kimlik bilgileri dosyaya yazılmaz.
2. `validateLegacy` ay, kesin durum, 30 günlük takvim, kişi/satır biçimi ve özgün ondalıkları doğrular. Gün değerleri kuruşa veya V2 saate yuvarlanmaz.
3. `legacyImportPlan` arşiv kodlarını tam Plane çekimindeki kalıcı proje/görev kimliklerine çözer. Eksik veya belirsiz kimlik varsa aktarım durur; görev kodu sahte UUID yerine kullanılmaz.
4. V1'in sayılan/geç listelerinde süre taşıyan görevler global ödenmiş kayıt olur; sıfır da bu kurala dahildir. Süresiz kayıtlar yalnız geçmiş bildirim kaydıdır. Arşivdeki açık görevler ödenmiş kabul edilmez.
5. `bootstrapSql` özgün V1 gövdesini `payload.legacy` altında değişmeden saklar; `seenUnrated` aynı wrapper içinde bulunur. Kasım kapalı V1, Aralık açık V2 olur. Ortak kural ve ücret alanlarının geçerliliği Aralık'tan başlar. Hedef 200 saat, iki tolerans %10'dur. Başlangıç ücretleri kullanıcı tarafından 280 TL/saat, 72.000 TL KDV hariç sabit bedel ve %20 KDV olarak onaylandı.
6. İşlem tek transaction'dır. Mevcut uygulama verisinin üstüne yazmaz; aynı özgün arşiv ve ödenmiş kimliklerle tekrar etkisizdir, farklı arşiv reddedilir. Auth hesapları korunur. `migration_ready` kapalı kalır.
7. Kullanıcı SQL Editor'de özel geçiş dosyasını çalıştırdıktan sonra gerçek Plane çekimi başlatılır. Kasım özgün dökümü, ödenmiş görevler, kadro/dışlamalar ve Aralık sonucu karşılaştırılır. Kabulden sonra hazır işareti ayrıca açılır. Bu aşama tamamlanmadan canlı kapanış yapılmaz.

Kasım ekranı eski iş günü hedefini ve gün toplamlarını aynen gösterir. Detaylar ve CSV dışa aktarımı da V1 birimindedir; 200 saat hedefi veya yeni fatura tutarı üretilmez. Aralık ve sonrasının görünümü mevcut V2 hesap yolunu kullanır.

## Gece işi ve yayın

`.github/workflows/plane-sync.yml` Türkiye saatiyle 00:30 için zamanlanır; GitHub yoğunlukta geciktirebilir. `main` dalı ve repository variable `EFOR_SYNC_ENABLED=true` gerekir. Workflow yalnız `VITE_EFOR_API_URL` variable ve `EFOR_INGEST_SECRET` secret ile `ingest-refresh` çağırır. Manuel tetikleme de vardır. HTTP/uygulama hatası job'u başarısız yapar; görev içeriği yanıt veya log olarak alınmaz. Kayıp yanıtın tekrarında aynı istek UUID'si korunur.

Pages hazırlığı `.github/workflows/pages.yml` içindedir. Kullanıcı veri geçişini ve son doğrulamayı kabul ettikten sonra `main` birleştirmesi ve `EFOR_PUBLISH_ENABLED=true` ile açılır. Önceden GitHub Pages kaynağı GitHub Actions seçilmelidir. Üç genel `VITE_` bağlantı variable'ı kullanılır; gizli sunucu anahtarı kabul edilmez. Build ve deploy ayrı izinlerle çalışır. Yayın artifact'i yalnız `dist` dizinidir; kaynak, `.local`, görevler, şifre veya servis anahtarı bu artifact'e eklenmez.

CI her PR ve iki ana geliştirme dalının push'unda biçim, tip, uygulama testleri, gerçek PostgreSQL motorunda SQL testleri ve build çalıştırır. Native yerel Supabase/Auth entegrasyon testleri Docker gereken ayrı kabul kontrolüdür; CI tarafından çalıştırılmış gibi sunulmaz.

Kaynaklar: [Plane API](https://developers.plane.so/api-reference/introduction), [GitHub Pages özel workflow](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).
