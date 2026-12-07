# Faz 3 — Servis iş grubu teslimi

Başlangıç: be20665, v2-gelistirme. Kullanıcı denetim commit'ini GitHub'a gönderdi; çalışma başında dal ve uzak izleme dalı eşleşiyor, çalışma ağacı temizdi. Bu teslim Faz 3'ün ilk iş grubudur; ön yüz teslimi değildir.

## Tamamlananlar

1. Çalışan/yönetici için girişten sonra `session` cevabı: yalnız rol, mevcut ay, erişilebilir dönemler, sürüm ve kaynak durumu/zamanı. Çalışan yönetici verisini çağırmadan panoyu başlatabilir.
2. Görev satırlarında takvim için ayrı tarih, görünen durum ve kesin S/M/L alanları. Etiketsiz görev bildirimi ve üst/alt görev hesap kuralları korunur.
3. Son başarılı çekimin gerçek veritabanı zamanı. Başarısız yeni çekim önceki zamanı değiştirmez; hata durumu ayrıca döner. Kesin döküm zamanı dondurulur.
4. Ay içi anlaşma tutarı, saatlik fark bedeli, KDV oranı ve pozitif fazla efor taslağının net/KDV/brüt açıklaması. Ay içi nihai kesinti veya fatura toplamı açığa çıkarılmaz.
5. `save_title_with_fees`: Title adı, geçerlilik ayı ve ücret sürümü tek işlemde kaydedilir. Kapalı ay ücret hatasında ad değişikliği ve yeni title oluşturma da geri alınır.
6. `assign_titles`: Seçili kişilerin tamamına title atama/kaldırma tek transaction ve tek global sürümle yapılır. Bir kişi hatalıysa önceki kişilerde kayıt kalmaz.

Her iki yeni komut mevcut önizleme, yetki, sürüm, dönem ve audit korumalarını kullanır. Ücret değerleri aynı doğrulayıcıdan geçer; ikinci bir para hesabı yazılmadı. Eski migration'lar değiştirilmedi. `20261208000600_screen_services.sql`, mevcut fonksiyonları erişim izinlerini koruyarak yeniler; yeni tablo veya tarayıcı RPC yetkisi eklemez.

## Doğrulama

| Kontrol | Sonuç |
|---|---|
| npm run check: Prettier + TypeScript | PASS |
| Çekirdek ve servis testleri | 195/195 PASS |
| PGlite SQL testleri | 15/15 PASS |
| npm run test:integration: gerçek yerel Auth/PostgreSQL/PostgREST | 8/8 PASS |
| git diff --check | PASS |

Toplam 218 test geçti. Yeni regresyonlar şu davranışları doğrular:

- Çalışan `session` cevabında ham kaynak, gelecekteki parametreler veya yönetici kayıtları bulunmaz; girişsiz istek reddedilir.
- Birleşik title/ücret ve toplu atama önizlemeleri kalıcı kayıt/sürüm/audit bırakmaz.
- Her başarılı komut global sürümü bir artırır ve tek audit olayı yazar; iki kişiye atama iki ayrı kayıt isteğine dönüşmez.
- Toplu atamada hatalı ikinci kişi ilk kişinin atamasını da geri alır. Boş/tekrarlı/200'den büyük seçim ve fazla alanlar reddedilir.
- Kapalı aya ücret yazma hatası title adını da geri alır. Çalışan hesabı yeni komutları kullanamaz; eski sürüm reddedilir.
- Gerçek Auth oturumuyla API önizleme → title kaydı → toplu atama → çalışan panosundan yeniden okuma tamamlanır. Yeni migration ayrı gerçek PostgreSQL test veritabanına uygulanır.
- Ay içi anlaşma bedeli ve fazla efor taslağının net/KDV/brüt alanları doğrulanır; nihai toplam/kesinti alanları bulunmaz. 234 saat örneğinde 14 × 280 = 3.920 TL net taslak, 784 TL KDV ve 4.704 TL brüt açıklama döner.
- Başarısız çekim sonrası gerçek son başarılı aktarım zamanı aynı kalır.

## Sıradaki iş grubu

Onaylı görsel sistemle gerçek giriş/çalışan panosu, ardından yönetici formları ve kapanış ekranları hazırlanacak. Bu aşamada tarayıcı testi yapılmış veya WCAG uygunluğu ölçülmüş sayılmaz. Taslak HTML ve gerçek kişi/ücret verileri repoya eklenmedi.

Yeni migration yerel ana uygulama veritabanına veya buluta uygulanmadı. Ekranları yerelde bağlama durağında kullanıcıya gerekli migration/serve adımları birlikte verilecek. Bulut Supabase kurulumu yerel Faz 3 kabulünden sonra, gerçek Plane geçişinden önce kalır. Supabase MCP, otomatik commit/push, main birleşimi, yayın veya proje sonu temizliği yapılmadı.
