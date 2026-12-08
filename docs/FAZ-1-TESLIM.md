# Faz 1 teslim raporu

Tarih: 2026-12-07 23:13 Europe/Istanbul. Dal: v2-gelistirme. Başlangıç: d7eb98d. Durum: yerel geliştirme ve doğrulama tamamlandı; kullanıcı incelemesi, commit ve push bekleniyor.

## Sonuç

- Tam kuruş/yüzde bir saat hesabı, S/M/L, sıfır saat istisnası, eksik/fazla efor, KDV ve mutabakat düzeltmeleri uygulandı.
- Sürüm/geçerlilik ayına göre ortak kural, varsayılan ücret, title ataması ve kişisel istisna seçimi kaynaklarıyla döner.
- Tamamlanmış/açık/etiketsiz/eski boy/çakışan boy/üst görev ayrımları ve tek görev kontrol kaydı uygulanır. Etiketsiz çalışan bildirimi yönetici kontrolüne eklenmez.
- Kalıcı görev kimliğiyle tek sayım, tarih önceliği, İstanbul günü ve çoklu açık ayda yalnız ilk uygun aya geç iş atama uygulandı.
- Salt hesap fonksiyonları hazırdır. Bu teslim gerçek arayüz, Supabase şeması, Auth/RLS, kilitli veritabanı kaydı, gece aktarımı veya yayın değildir.

## Doğrulama

| Kontrol | Sonuç |
|---|---|
| npm run check | Biçim ve TypeScript kontrolü başarılı; 153/153 test geçti |
| Onaylı temel ödeme tablosu | 11/11 örnek, 0/3/10/170/179,99/180/200/220/220,01/230/241,8 saat doğrulandı |
| Bağımsız matematik karşılaştırması | Python Decimal + ROUND_HALF_UP; seed 271828, farklı parametrelerle 1000/1000 sonuç aynı |
| Kalıcı bağımsız regresyon | Bağımsız örneklerin ilk 40'ı JSON fixture ve test olarak repoda |
| Saf akış bütünleşme testi | Görev → dönem → kişi parametresi → fatura; ödenmiş iş hariç, geç iş bir kere, görevsiz kişi 0 |
| İlk commit'in izole kopyası | Yalnız grup 1 dosyalarıyla npm run check: 83/83 |
| İkinci commit'in izole kopyası | Grup 1 + grup 2 ile npm run check: 153/153 |
| npm install --ignore-scripts denetimi | Geliştirme bağımlılıkları dahil 0 bilinen açık; üretim bağımlılığı yok |
| V1 tabanı | 84/84 test; gerçek kişi ayarları kullanılmadan, V1 kaynak değişmeden |

İzole ölçümde HEAD başlangıç dosyaları geçici klasöre çıkarılıp gruplar sırayla kopyalandı; mevcut node_modules yalnız test için bağlandı. Commit, stash veya kullanıcı çalışma ağacını değiştiren işlem yapılmadı. İkinci ölçümde henüz yazılmamış bu rapor yerine yalnız kod ve diğer belgeler vardı; son rapor eklendikten sonra dosya/bağlantı denetimi ayrıca yapıldı.

## Özdenetimde bulunan ve giderilenler

1. Görevi olmayan çalışanın kaybolmaması: yönetilen çalışan listesiyle 0 saat satırı desteği eklendi; ters durum önce testte üretildi.
2. Süre dışı üst görevin gereksiz kapanış engeli: üst görev atama uyarısı korunur fakat sırf bundan kapanış bloke edilmez; ters durum önce testte üretildi.
3. KDV dahil tutarda kuruş dönüşümü: örneğin 72.000,03 TL, %20 ile net kaleme yuvarlanınca yeniden hesaplanan brüt 72.000,04 TL olabilir. İstenen brüt ve 1 kuruş fark açıkça döner; `fixed_conversion_rounding` engeliyle sessiz kesinleştirme önlenir. Normal 86.400 → 72.000 örneğinde fark yoktur.
4. Çoklu açık ayda performans/tek sayım: dönem seçimi her görev için yeniden sıralanmaz; dönem haritası bir kez kurulur. Hiyerarşi kontrolü derinlik sınırıyla kesilmez, döngüyü tespit eder.

Bu turda bağımsız ajan incelemesi yapılmadı; özdenetim ve bağımsız Decimal karşılaştırması uygulandı. Matematik karşılaştırması tek başına yetki/veritabanı güvenliği doğrulaması değildir.

## Sınırlar ve sonraki faz

- Gerçek Plane çekimi ve Supabase bağlantısı yok; gerçek görev, kişi veya ücret verisi kullanılmadı.
- Fonksiyonlara tam/doğrulanmış çekim, dönem listesi ve geçmiş ödenmiş görev anahtarlarının sağlanması gerekir. Eksik ağ çekimini durdurmak Faz 4'ün sorumluluğudur.
- 0 saat hizmet bedeli sıfırdır; onaylı geçmiş düzeltmesi varsa ayrı parasal kalem olarak uygulanır.
- KDV dahil girdide dönüşüm farkı engelinin kullanıcıya gösterimi Faz 3 ücret önizlemesine bağlanacak.
- Yeni görev kimliğiyle aynı işi tekrar açmak anlamsal olarak otomatik tespit edilmez; arşiv/veri geçişi incelemesi gerekir.
- Gerçek kesinleştirmede aynı veri/parametre sürümü ve rol kontrolü tek veritabanı işleminde korunacak; bu Faz 2'dir.
- Ekran olmadığı için tarayıcı/mobil/WCAG testi bu teslimde uygulanabilir değildir; Faz 3'te yapılacak.
- V1, Kasım arşivi ve Supabase projesi değiştirilmedi. Commit/push/yayın yapılmadı.

## Commit planı

| Sıra | Başlık | Dosya sayısı | Gerekçe |
|---|---|---:|---|
| 1 | feat(hesap): saat bazlı ücret çekirdeği eklendi | 12 | Kuruş hesabı ve bağımsız testler; tek başına 83 test geçer |
| 2 | feat(gorev): görev ve dönem hesap kuralları eklendi | 15 | Görev/dönem/parametre seçimi, bütünleşme testi ve faz belgeleri; toplam 153 test geçer |

Kesin dosya listeleri aşağıdadır. Mesaj dosyaları ve kullanıcı tarafından çalıştırılacak betikler Git dışında hazırlanır. Her betik yalnız kendi dosyalarını stage eder; beklenmedik staged dosya varsa durur.

### Grup 1

- `package.json`
- `package-lock.json`
- `tsconfig.json`
- `src/domain/validation.ts`
- `src/domain/types.ts`
- `src/domain/money.ts`
- `src/domain/payment.ts`
- `tests/domain/money.test.ts`
- `tests/domain/payment.test.ts`
- `tests/domain/payment-oracle.test.ts`
- `tests/fixtures/payment-cases.ts`
- `tests/fixtures/payment-oracle.json`

### Grup 2

- `src/domain/task-types.ts`
- `src/domain/tasks.ts`
- `src/domain/periods.ts`
- `src/domain/parameters.ts`
- `tests/domain/tasks.test.ts`
- `tests/domain/periods.test.ts`
- `tests/domain/parameters.test.ts`
- `tests/domain/integration.test.ts`
- `tests/fixtures/tasks.ts`
- `README.md`
- `docs/KARARLAR.md`
- `docs/FAZ-PLANI.md`
- `docs/FAZ-1-KAPSAM.md`
- `docs/VERI-SOZLESMESI.md`
- `docs/FAZ-1-TESLIM.md`
