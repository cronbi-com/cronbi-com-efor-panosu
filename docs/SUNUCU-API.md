# Sunucu API sözleşmesi — Faz 2

Durum: Faz 2 yerel Auth, PostgreSQL yarış ve Edge smoke doğrulamaları tamamlandı; kullanıcı commitleriyle gönderildi. Üretim endpoint'i yayınlanmadı. Faz 3 için önerilen bağlantı ekleri FAZ-3-KAPSAM.md içindedir; henüz uygulanmadı.

Giriş noktası `supabase/functions/efor-api/index.ts`. İş kuralları `src/server` ve aynı `src/domain` kaynaklarından gelir; ücret formülünün ayrı SQL/istemci kopyası yoktur. Supabase CLI, functions dizini dışındaki modülleri de paylaşabilir: https://supabase.com/changelog/33613-deploy-edge-functions-from-cli-without-needing-docker-import-files-outside-of-supabase-directory

## HTTP

Tüm uygulama işlemleri POST + application/json kullanır. URL son parçaları aşağıdaki gibidir. Giriş ve iç aktarım dışında Authorization: Bearer erişim tokenı gerekir. JWT'nin alanları doğrudan güvenilir kabul edilmez; Auth user ucu ve güncel app_accounts rolü kontrol edilir. Önceden giriş yapmış ama devre dışı bırakılmış hesap yetkili değildir.

| Yol | Kim | Girdi / çıktı |
|---|---|---|
| login | Giriş denemesi | username/password → access/refresh token, süre ve DB rolü |
| board | Çalışan/yönetici | month → ortak çalışan panosunun açık veya donmuş dökümü |
| admin-state | Yönetici | Sürüm, çalışanlar, title'lar, parametreler ve yönetici girdileri |
| preview-command | Yönetici | revision/command → önce/sonra fatura etkisi ve ayar bilgileri; kalıcı yazma yok |
| command | Yönetici | revision/command → doğrulanmış yeni kayıt ve veri sürümü |
| review | Yönetici | month/revision → sunucunun kaydettiği reviewId ve kontrol dökümü |
| finalize | Yönetici | reviewId/revision/requestKey/meetingConfirmed → tek ve değişmez kesin döküm |
| audit | Yönetici | Son 200 yönetim olay kaydı |
| ingest-begin | Yalnız aktarım | requestKey → runId/durum; ayrı X-Efor-Ingest-Key gerekir |
| ingest-finish | Yalnız aktarım | runId/source veya tanımlı errorCode → aktarım sonucu |

İç aktarım anahtarı yönetici oturumu yerine geçmez. Yenileme butonunun gerçek Plane/Actions tetiklemesi Faz 4'te bağlanacak; bu fazda sahte başarı döndüren yenileme ucu yoktur.

CORS yalnız tanımlı kökene izin verir; CORS yetkilendirme yerine kullanılmaz. Yanıtlar no-store olur. JSON boyutu uygulama isteklerinde 64 KiB, aktarımda 10 MiB ile sınırlıdır. Bu sınır gerçek görev boyutuyla Faz 4'te karşılaştırılacak.

Girişte global ve kullanıcı adı bazlı salt'lı SHA-256 sayaçları veritabanında tutulur. İlk politika her sayaç için 10 dakikada 10 denemedir. Kullanıcı yok/yanlış parola/yanlış rol aynı 401 mesajına döner; sınırda 429 döner. Ham IP, parola, token veya iç Auth hata ayrıntısı loglanmaz. Gerçek kullanıcı adları ve mail eşlemesi yalnız Edge secrets içindedir.

## Yönetici komutları

- `open_period`: month.
- `save_staff`: memberId/displayName/activeFrom/inactiveFrom/excluded.
- `save_title`: isteğe bağlı id ve name.
- `save_parameter`: scope(default/rules/title/personal), scopeRef, effectiveMonth ve values.
- `assign_title`: memberId, titleId veya null, effectiveMonth.
- `save_adjustment`: isteğe bağlı id; memberId/sourceMonth/targetMonth/amountNet/direction/reason/agreed.
- `delete_adjustment`: id.

Bilinmeyen alanlar reddedilir. Ücret/kural doğrulaması kesin ondalık sözleşmesini kullanır; kişisel boş istisna ve sıfır değer birbirine karışmaz. Atanan title'ın geçerliliği denetlenir. Önizleme gerçek DB kısıtlarıyla alt transaction içinde denenip geri alınır; geçici sürüm/audit kaydı kalmaz. Kaydetme, aynı beklenen sürümle tekrar denetlenir.

İlk kurulumda tüm parametreler ve kaynak henüz yoksa ayar bilgisi yine döner; fatura etkisi `unavailable` olur. Kullanılabilir fatura uydurulmaz. Sıfır çalışan bağlı yeni title'ın ayarları preview command içinde görünür.

## Dönem kesinleştirme

- Ortak durum satırı tüm hesap girdisi yazmalarını sıralar. Önizleme kaydı, hesaplanan girdi sürümüyle eşleşmelidir.
- Yönetici yalnız reviewId ve niyetini gönderir; tarayıcının gönderdiği fatura toplamı kullanılmaz.
- Takvim ayı bitmiş, daha eski açık ay kapanmış, aktarım başarılı ve geçmiş kimlik geçişi hazır olmalıdır.
- Negatif toplam, KDV net/brüt dönüşüm farkı, hesap kadrosu dışında kalan kişiye ait düzeltme ve bloklayan görev kontrolleri kapanışı engeller. Tarihi tamamen eksik tamamlanmış süreli yaprak görev ilk açık ayın kontrolüne alınır; tarih veya saat tahmin edilmez.
- Döküm, global paid_tasks, dönem kilidi ve audit tek transaction'dır. Tekrar aynı requestKey/actor/review aynı sonucu döndürür; farklı içerikle anahtar tekrarı reddedilir.
- Kaynak aktarımı veya ayar değişikliği eskimiş önizlemeyi geçersiz kılar. İki yönetici sekmesiyle yarış da sürüm/kilit kontrolünden geçer.
- Ham çekim bulunmasa da kapalı ay kaydedilmiş dökümden okunur. Kasım V1 dökümü yeni çekirdekle hesaplanmaz.
- Kesilen aktarım 30 dakika sonunda sonraki job tarafından interrupted olarak kapatılıp yeni run ile devralınabilir. Eski job yeni run'ın üstüne yazamaz. Süre sınırı gerçek aktarım ölçümüyle Faz 4'te yeniden değerlendirilecek.

## Veri erişimi ve anahtarlar

Uygulama tabloları efor_private şemasında, RLS açık ve tarayıcı rollerine kapalıdır. public RPC'lerde PUBLIC/anon/authenticated EXECUTE kaldırılmıştır; yalnız güvenilir sunucu çağırır. SECURITY DEFINER rutinleri boş search_path ve açık şema adları kullanır. Kesin veri ve kapalı hedef dönemler trigger/kısıtlarla korunur; servis anahtarı RLS'yi aşsa da bu yazma kurallarını atlayamaz.

Service key, ingest secret veya parola repo/yayın paketine girmez. .env.example sadece boş adları içerir. Bu koruma, fiziksel veritabanı sahibinin şemayı değiştirmesine karşı kriptografik garanti değildir.
