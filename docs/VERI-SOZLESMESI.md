# Hesap çekirdeği veri sözleşmesi

## Ortak ilkeler

`src/domain/` ağ, dosya, kullanıcı oturumu ve veritabanı yazması içermez. Zaman seçimi sistem saatine bırakılmaz; dönemler açıkça girdi verilir. Hatalı girdi `DomainError` veya çalışma zamanı tür hatası ile reddedilir; hata sonucundan fatura üretilmez. DomainError kodları ham görev/kişi/anahtar içermediğinden çağıran katman bu kodları kullanıcı mesajına çevirebilir. Testler sentetiktir.

API çağrılarının doğrulanması ve yetkilendirilmesi Faz 2'nin, Plane sayfalama/tam çekim denetimi Faz 4'ün sorumluluğudur. Bu fonksiyonları tarayıcıda çalıştırmak güvenlik sağlamaz.

## Para hesabı

`calculatePayment(hours, parameters, options?)`:

- `hours`, `targetHours`, `hourlyRate`, `fixedFee`, `lowerTolerancePercent`, `upperTolerancePercent`, `vatPercent`: noktalı, en çok iki ondalıklı, negatif olmayan dizge. Örnek `241.8`, `280`, `72000.00`. Hedef sıfır olamaz; alt tolerans %100'ü geçemez. Her girdi en çok 24 basamaklık alt birime karşılık gelir.
- `fixedFeeMode`: `net` veya `gross`.
- `options.month`: `YYYY-MM`. Düzeltme varsa zorunlu.
- `options.adjustments`: benzersiz `id`, geçmiş `sourceMonth`, hesaplanan ayla aynı `targetMonth`, pozitif `amountNet`, `credit/debit` yönü, boş olmayan `reason` ve `agreed: true` içerir.
- Sonuçtaki para alanları tam kuruş dizgesi; saatler yüzde bir saat dizgesidir. `completionBasisPoints` için 10000 = %100. JSON'a BigInt yazılmaz.
- `contractedFixedNetCents` anlaşma bedeli; `appliedFixedNetCents` sıfır saat istisnasından sonraki sabit tutar; `effortDifferenceCents` eksik/fazla farkı; `serviceNetCents` bunların toplamıdır.
- `adjustmentNetCents` geçmiş mutabakat toplamıdır. Nihai net = hizmet + düzeltme. Hedef ayın KDV'si nihai net üzerinden bir kez yuvarlanır.
- `negative_total`: nihai net negatif, tutar sıfıra kırpılmaz ve kesinleştirilemez.
- `requestedFixedGrossCents` KDV dahil girilen orijinal tutarı; `fixedConversionRoundingCents` nete dönüşümün yeniden hesaplanan brütle farkını taşır. Fark sıfır değilse `fixed_conversion_rounding` engeli döner. Gösterim, yöneticinin girdiği brüt tutarın korunduğunu yanlış iddia etmemelidir; parametre önizlemesinde kuruş uyumsuzluğu çözülür.

`parseMoneyInput` yalnız UI içindir: `1250.50`, `1250,50`, `1.250,50` kabul edilir; `1.250` bin iki yüz ellidir. `1,250.50` reddedilir. İç fonksiyonlar yerelleştirilmiş para girişi almaz.

## Parametre seçimi

`resolveParameters(configuration, memberId, month)` geçerli değerleri ve her alanın kaynağını döndürür.

- `defaults`: varsayılan ücret sürümleri.
- `rules`: hedef ve iki toleransın ortak sürümleri.
- `titles`: `titleId` ve ücret sürümleri.
- `assignments`: `memberId` ve title atama sürümleri; `titleId: null` atamayı kaldırır.
- `personal`: `memberId` ve kişisel istisna sürümleri.
- Sürüm: benzersiz `id`, `effectiveMonth`, pozitif tam `revision`. Aynı kapsamda aynı ay/revizyon belirsizliği reddedilir. Ay içinde en yüksek revizyon, aylar arasında en yakın geçmiş geçerlilik seçilir.
- Her sürüm kendi kapsamının TAM haritasıdır; önceki sürüme alan bazında yama değildir. Kişisel boş harita eski istisnaları kaldırır.
- Öncelik kişisel → title → varsayılan; kurallar daima ortaktır. Sabit tutar ve net/gross biçimi aynı kapsamdan seçilir. Biçimsiz yeni sabit tutar net kabul edilir; tutar olmadan biçim değiştirmek reddedilir.
- Geçerli parametresi olmayan veya bilinmeyen title sessizce varsayılana çevrilmez. Kesinleşmiş döküm parametre seçiciden yeniden hesaplanmaz; Faz 2'de dondurulmuş kayıt okunur.

## Görev çekimi

`buildMonthlyLedger(input, month, context)` yalnız açık V2 ayı için sonuç üretir. Kasım 2026'yı V2 ile hesaplamak veya kapalı ayı yeniden hesaplamak reddedilir.

`input` tek projeye ait tam çekimdir:

- `projectId`, `codePrefix`: boş olmayan dizgeler.
- `states`: durum kimliği → `{name, group}`. Gruplar `completed/started/unstarted/backlog/cancelled`.
- `labels`: etiket kimliği → adı.
- `members`: tanınan üye kimlikleri listesi.
- `items`: Plane iş öğelerinin `id`, `sequence_id`, `name`, `state`, `assignees`, `labels`, `start_date`, `target_date`, `completed_at`, `parent` alanlarını taşır. Etiketler inline `{name}` veya haritada çözülebilen kimlik olabilir. Tarihler boşsa null/yok; assignees/labels boş olsa da dizi olmalıdır. Varsayılan boş diziyle hatalı çekim gizlenmez.
- `completed_at` açık saat dilimi taşımalıdır. Tamamlanmış gün Europe/Istanbul ile bulunur. `target_date` önceliklidir.
- Aynı görev kimliğinin aynı normalize kaydı tekilleştirilir; çelişen tekrar reddedilir. Eksik ebeveyn ve döngü çekim hatasıdır. Kalıcı anahtar `taskKey(projectId,id)` ile üretilir; görünen kod kimlik değildir.

`context`:

- `periods`: benzersiz ay ve `open/closed` durumları; kaynak aylar dahil ilgili tüm dönemler sağlanır.
- `paidTaskKeys`: herhangi bir kesinleşmiş dökümde süreyle sayılmış görevlerin GLOBAL anahtar listesi. Kişi başına liste değildir. Kasım anahtarları da bu biçime dönüştürülür.
- `excludedMemberIds`: kimliğe göre dışlanan hesaplar.
- `staffMemberIds`: yönetilen çalışan listesi. Sağlandığında görevi olmayanlar da sıfır saatle listelenir. Plane çalışma alanındaki bütün üyeler otomatik olarak çalışan kabul edilmez.
- `seenUnrated`: geçmiş kesin dökümde süresiz görünmüş görev/üye/ay kayıtları; sırf aynı etiketsiz bildirimi tekrar üretmemek içindir. Sonradan süre gelince işi ödenmiş saymaz.

Sonuç:

- `people`: kişi kimliği, toplam `hoursUnits`, `counted`, `open`, `missingSize`, `needsSizing`, `parents` listeleri.
- `missingSize`: yalnız çalışan dökümünde bildirimdir. Yönetici kontrol sayısına/kapanış engeline eklenmez. Yönetici rolünün de erişebildiği ortak çalışan panosu ayrı bir görünüm meselesidir; kişiye özel gizlilik iddiası yoktur.
- `controls`: görev başına tek kayıt, birden fazla `reasons` ve `blocking` alanı. Süre dışı üst görevin kontrolü bloklamaz; tamamlanmamış görevler kapanış engeli değildir.
- `pendingTaskKeys`: kaynak ayı bilinmeyen veya uygun dönemi henüz bulunmayan tamamlanmış kayıtlar. Bunlar yeni fatura oluşturmaz; adaptör kayıtları kaybetmemelidir.

Fonksiyonlar girdi nesnesini değiştirmez. Bu modül yeni kimlikle açılmış iki ayrı görevin gerçekte aynı işi anlattığını tespit edemez; geçmiş ödenmiş işlerin yeni görevlerle tekrar açılmaması veri geçişinde kontrol edilir.
