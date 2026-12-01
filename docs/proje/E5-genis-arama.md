# E5 geniş arama: 2025 öncesinde masraf sonrası kazanç bırakan bir sinyal var mı?

Tarih: 1 Aralık 2026. Holdout (2025-01-01 → 2026-10-31) bir kez koştu ve harcandı; E1–E4'ün hiçbiri geçmedi. Bu
arama o dönemin tek satırını okumadı. Yalnızca 2022–2024 verisi kullanıldı.

## 1. Protokol (sonuçlara bakmadan önce yazıldı)

Bu bölüm, tek bir getiri hesaplanmadan önce yazıldı. Varyant listesi ve karar kuralı
`backend/scripts/e5_search.py` içinde; dosyanın o anki SHA-256 özeti
`91c66981b25c06b99db61e6703992f36ff959773e6942e511ef2ee41ca4379c2` (1 Aralık 2026 21:06 İstanbul). Sonradan yapılan
her değişiklik aşağıda "Protokolden sapmalar" başlığında yazılıdır.

**Veri.** Canlı veritabanından salt okunur `\copy` ile, yalnızca 2025 öncesi satırlar alındı: `published_at <
2025-01-01 00:00+03` bildirimler (2022-01-01'den itibaren), `d < 2025-01-01` İş Yatırım ham fiyatları ve XU100 (Yahoo),
`ex_date < 2025-01-01` kurumsal işlemler, ad değişikliği tablosu. Düzeltilmiş seri, `core.prices_daily_adj` görünümünün
aynı formülüyle ama yalnızca 2025 öncesi kurumsal işlemlerle kuruldu (getiriler bundan etkilenmez; 2025 sonrası bir
faktör 2025 öncesi bütün fiyatları aynı oranda çarpar). Betik, 2025 veya sonrası tarihli bir bildirim, fiyat, endeks
ya da kurumsal işlem satırı görürse durur; bir CAR penceresi 2025'e uzanırsa da durur (tuzak kontrolleri).
`core.holdout_runs` okunmadı, veritabanına hiçbir şey yazılmadı, konteynerlere dokunulmadı.

**Dönemler.** Keşif: 2022-01-01 – 2023-12-31 arasında yayımlanan bildirimler, `as_of = 2024-01-01`; yani keşifte
kullanılan her fiyat ve her CAR penceresi 2023 sonundan önce kapanmış. Doğrulama: 2024'te yayımlananlar,
`as_of = 2025-01-01`. Seçim yalnızca keşif dönemine göre yapılır; 2024 yalnızca bir kez, aynı kuralla ölçülür.

**Ölçü.** Holdout'un kendisi, yeni bir getiri ya da masraf hesabı yok: `kaptan.evidence.study.study`
(`car_model = "beta_only"`, α = 0, β̂ [−250, −30] seans, en az 120 getiri, yoksa β = 1), 10 seanslık şirket
kümelemesi, giriş seansı açılıştan kapanışa, `event_cost` ile `CAR_net = CAR − round_trip_used` (baz %0,05/taraf,
duyarlılık %0,20/taraf, taban %0,30 gidiş-dönüş), Kolari–Pynnönen düzeltmeli BMP t (`mean_pairwise_corr`, tohum 429)
ve `type_report`. Tahmin penceresinden çıkarılan günler holdout'taki gibi: şirketin E1–E4 seansları ile bedelsiz,
bedelli ve bölünme günleri. Taşınan tek şey SQL okumaları (düzeltilmiş seri, ADV20, çıkarılan günler); bunlar
dışa aktarılan satırlar üzerinde SQL'in yaptığının aynısını yapar.

**Varyant aileleri (toplam 348, hepsi sayıldı).** Her varyant = bir olay tanımı × bir ufuk.

| Aile | Tanım | Ufuk | Adet |
|---|---|---|---|
| S konu | Keşif döneminde fiyatı olan şirketlerde ≥ 100 bildirimi olan her KAP konusu (72 konu; `CORR`/`CANC` ve gürültü hariç, devre kesici dahil) | 1, 5, 20 | 216 |
| T tip | Holdout'un E1–E4 tanımı (`EVENT_ROW_SQL`) | 1, 5, 20 | 12 |
| R tepki | E1, E2, E3, E4, genel ÖDA ve bütün bildirimler; giriş seansı t0'ın ham kapanıştan kapanışa getirisi ≥ +%5 ya da ≤ −%5; giriş t0+1 açılışı (tepki kapanışta bilinir) | 5, 20 | 24 |
| Z boyut/likidite | E1–E4 ve genel ÖDA; t0'dan önceki piyasa değeri ya da ADV20 sıralamasında alt/üst üçte bir; R03 vekili içinde/dışında (U2: 20 seans medyan işlem hacmi ≥ 50 milyon TL, U4: halka açık piyasa değeri ≥ 1,5 milyar TL) | tipin birincil ufku (E1/E2 20, diğerleri 5) | 30 |
| C kombinasyon | Aynı şirkette 20 seans içinde E1 + E2 alış (iki yön), tekrar eden E2 alışları, süren geri alım (20 seansta ≥ 2 önceki E1), 120 seansta ilk E1 / ilk E2, E1'den sonra E4, ilk geri alım programı kararı, haber kümesi (5 seansta ≥ 3 ÖDA), tekrar eden E3, E2 net satış, programdan sonra ilk E1 | 5, 20 | 24 |
| P yayın saati | E1–E4 ve genel ÖDA; 09:40 öncesi / seans içi / 18:10 sonrası-tatil | 1, 5 | 30 |
| X metin | E1: son 10 günde geri alınan pay/sermaye ≥ ya da < keşif medyanı (%0,122); E2 alış: sermaye payı artışı ≥ ya da < keşif medyanı (0,0515 puan); E2 alıcının payı ≥ ya da < %10 | 5, 20 | 12 |

Eşikler (%5 tepki, %10 ortak payı, 20/120 seans) baştan sabit; iki medyan yalnızca keşif dönemi bildirimlerinden,
getiriye bakmadan hesaplandı.

**Uzun (alış) kapısı, keşif.** `n ≥ 30` bağımsız olay, baz senaryoda `ortalama CAR_net > 0` ve `BMP–KP t ≥ 2,0`,
duyarlılık senaryosunda `ortalama CAR_net > 0`, ve baz t'nin iki yanlı p'sinin **348 varyantın tamamı** üzerinden
**Benjamini–Hochberg** q değeri `≤ 0,05` (t'si olmayan varyant p = 1 sayılır). BH seçildi, çünkü arkasından ayrı bir
doğrulama yılı var; Holm düzeltmeli p de yanında raporlanır.

**Doğrulama (2024 tek başına, yeniden ayar yok).** Baz `ortalama CAR_net > 0`, `BMP–KP t ≥ 2,0`, `n ≥ 10`.
İki kapıyı da geçen varyant "hayatta kalan" sayılır ve 2026-11-01 sonrası ileri test için dondurulur.

**Kaçınma sinyalleri (yalnızca rapor; kullanıcı açığa satış yapamıyor).** Masrafsız (brüt) CAR ile aynı t: keşifte
`n ≥ 30`, ortalama < 0, `t ≤ −2,0`, brüt p'lerin BH q'su ≤ 0,05; 2024'te ortalama < 0, `t ≤ −2,0`, `n ≥ 10`.

**Yakın kaçanlar.** Uzun kapıyı geçemeyen, keşif ortalaması pozitif varyantlar keşif q'suna göre sıralanır; ilk 10'u
2024 sayılarıyla birlikte, "güvenilir değil" notuyla verilir.

## 2. Protokolden sapmalar

- Koşudan sonra `e5_search.py` yalnızca biçim olarak değişti: CI'daki `ruff check` / `ruff format` için satır
  bölme, bir iç içe `if`'in tek `if` yapılması, kullanılmayan bir import. Varyant listesi, eşikler ve karar kuralı
  aynı. Yeni SHA-256 `ccb3bf4b8ba1ca59bdf8f6fae6c4669bb2cd53b58d740d477d642244a331dbd1`. Bu sürümle arama baştan
  koşuldu; 348 satırın bütün sayıları ilk koşuyla **birebir aynı** çıktı.
- Tabloları üretmek için `backend/scripts/e5_search_report.py` eklendi. Yalnızca `results.json`'u biçimlendirir,
  hesap yapmaz.
- Başka sapma yok. Hiçbir varyant sonradan eklenmedi ya da çıkarılmadı. Hiçbir eşik sonuca göre değişmedi.

## 3. Sonuç

**Hayatta kalan yok.** 348 varyantın hiçbiri keşif kapısını geçmedi. 2024'e bakmak gerekmedi; yine de bütün
sayıları aşağıda veriliyor. İleri test için dondurulacak kural da yok, bu yüzden SHA-256'lı kural tanımı yazılmadı.

- Keşifte `n ≥ 30` olan varyant: 329. Bunlardan 125'inin baz ortalama CAR_net'i pozitif.
- Baz `BMP–KP t ≥ 2,0` ve pozitif ortalamayı birlikte sağlayan varyant **sıfır**. En büyük pozitif t 0,99
  (S59, Sürdürülebilirlik Uyum Raporu, 20 seans).
- En küçük BH q 0,998, en küçük Holm p 1,000. Çoklu test düzeltmesi sonucu değiştirmiyor; düzeltmesiz bile geçen yok.
- Keşifte pozitif net ortalamalı 125 varyantın yalnızca 30'u 2024'te de pozitif. 2024'te `t ≥ 2` olan tek varyant
  yok. 2022–23'teki artıların büyük kısmı dönem etkisi gibi duruyor.
- **Kaçınma sinyali de yok.** En negatif brüt keşif t'si −1,59 (P-E4-in-H1, n = 14). n ≥ 30 olanlarda en negatif
  −0,94 (S28, Hak Kullanımı, 5 seans, brüt −%2,37; 2024'te −%1,27, t −0,61). Hiçbiri kaçınma kapısına yaklaşmadı.

| Aile | Varyant | Keşif n ≥ 30 | Pozitif net (n ≥ 30) | Pozitif net ve t ≥ 2 | Keşif kapısını geçen | Hayatta kalan |
|---|---|---|---|---|---|---|
| S konu | 216 | 216 | 70 | 0 | 0 | 0 |
| T tip | 12 | 12 | 6 | 0 | 0 | 0 |
| R tepki | 24 | 20 | 14 | 0 | 0 | 0 |
| Z boyut/likidite | 30 | 27 | 9 | 0 | 0 | 0 |
| C kombinasyon | 24 | 20 | 15 | 0 | 0 | 0 |
| P yayın saati | 30 | 24 | 3 | 0 | 0 | 0 |
| X metin | 12 | 10 | 8 | 0 | 0 | 0 |
| **Toplam** | **348** | **329** | **125** | **0** | **0** | **0** |

### Yakın kaçanlar (güvenilir değil)

Bu satırlar kapıyı geçmedi; sinyal olarak okunmamalı. Sıralama keşif t'sine göre (q'ların hepsi 0,998).
R-E2-up-H5'te keşif n'i 27, yani en az n şartının da altında. 2024 sütunları yalnızca bilgi için, seçimde
kullanılmadı.

| Varyant | Tanım | H | Keşif n | Keşif brüt % | Keşif net % | Keşif t | BH q | Holm p | 2024 n | 2024 net % | 2024 t |
|---|---|---|---|---|---|---|---|---|---|---|---|
| S59-H20 | Sürdürülebilirlik Uyum Raporu | 20 | 423 | +7,67 | +6,74 | 0,99 | 0,998 | 1,000 | 467 | -3,50 | -0,60 |
| Z-E2-evren-disi | E2, R03 vekili dışında | 20 | 56 | +9,28 | +8,38 | 0,95 | 0,998 | 1,000 | 24 | +4,03 | 0,52 |
| R-E2-up-H5 | E2, t0 getirisi ≥ +%5, giriş t0+1 açılış | 5 | 27 | +9,09 | +8,39 | 0,79 | 0,998 | 1,000 | 5 | -4,13 | -1,78 |
| S19-H20 | Finansal Tablo ve-veya Dipnot Değişikliği | 20 | 140 | +4,71 | +3,64 | 0,77 | 0,998 | 1,000 | 111 | -2,73 | -0,59 |
| C12-H20 | E1 (120 seansta ilk), son 60 seansta program kararı var | 20 | 78 | +3,79 | +2,83 | 0,76 | 0,998 | 1,000 | 27 | -6,42 | -0,76 |
| X3-H20 | E2 alış, sermaye payı artışı ≥ keşif medyanı | 20 | 71 | +12,04 | +11,19 | 0,75 | 0,998 | 1,000 | 36 | +1,67 | 0,31 |
| R-E4-up-H20 | E4, t0 getirisi ≥ +%5, giriş t0+1 açılış | 20 | 584 | +5,62 | +4,64 | 0,75 | 0,998 | 1,000 | 274 | -1,35 | -0,01 |
| C08-H20 | Geri alım programı/kararı (tablo yok), 120 seansta ilk | 20 | 106 | +3,59 | +2,72 | 0,72 | 0,998 | 1,000 | 44 | -3,10 | -0,62 |
| Z-E1-adv-alt3 | E1, ADV20 alt üçte bir | 20 | 132 | +4,67 | +3,60 | 0,69 | 0,998 | 1,000 | 96 | +1,67 | 0,46 |
| X5-H20 | E2 alış, alıcının payı ≥ %10 | 20 | 45 | +9,03 | +8,28 | 0,68 | 0,998 | 1,000 | 20 | +1,87 | 0,37 |

Ortak bir desen var. Neredeyse hepsi 20 seanslık ufukta, 2022–23'te büyük brüt artılar (+%4 ile +%12) taşıyor, ama
t 1'in altında. 2024'te ya eksiye dönüyorlar ya da sıfıra yakın kalıyorlar (t < 0,6). E2 (içeriden alış) ve alt
kümeleri (X3, X5, Z-E2-evren-disi; ayrıca T-E2-H20: keşif +%9,55, t 0,66; 2024 +%1,63, t 0,33) 2024'te de artıda
kalan tek grup, ama n küçük (20–41) ve t 0,3–0,5. Bu, holdout'taki E2 sonucuyla (+%2,49, anlamsız) uyumlu. Kanıt
değil; en fazla "daha çok veri birikince yeniden bakılabilir" düzeyinde.

## 4. t'ler neden bu kadar küçük: ölçü hakkında bir not

Düzeltmesiz kesitsel t ile Kolari–Pynnönen düzeltmeli BMP t arasında büyük fark var. Örneğin S59-H20'de kesitsel t
6,86, BMP–KP t 0,99. Varyantlarda ikili artık korelasyonunun medyanı r̄ ≈ 0,09. n büyüdükçe KP düzeltmesi t'yi
yaklaşık `√((1 − r̄) / (n · r̄))` ile çarpar; r̄ = 0,09 iken etkin örnek ~11 bağımsız olaya iner. Aynı günlere
yığılan olaylarda (sürdürülebilirlik raporları, finansal raporlar, devre kesiciler) yüzlerce olay aynı piyasa
hareketinin tekrarı gibi sayılır. Bu, holdout'un dondurulmuş ölçüsü ve bilerek değiştirilmedi. 2022–23'teki büyük
brüt artılar, büyük olasılıkla o dönemde küçük ve orta payların XU100'ü geçmesinin olay tarihlerine yansıması
(β-yalnız modelin α = 0 kabulü bunu ayıklamaz). Aynı varyantların çoğunun 2024'te eksiye dönmesi de bunu destekliyor.

## 5. Veri kalitesi ve sınırlar

- **R03 evreni yeniden kurulmadı.** Önceki E5 taraması R03'ü kopya bir veritabanında geriye doğru kurmuştu; o kopya
  silindi ve canlı veritabanına yazmak yasak. Burada R03 yerine U2 + U4 vekili kullanıldı (yalnızca Z ailesi).
  Diğer bütün aileler evren kısıtsız.
- **Fiyat kapsamı:** 2025 öncesinde 562 şirketin İş Yatırım serisi var. Fiyatı olmayan şirketlerin bildirimleri
  düştü (çoğunlukla payı işlem görmeyen ihraççılar ve aracı kurum kodları). Maliyet verisi yetmediği için tabana
  (%0,30 gidiş-dönüş) düşen olay oranı %1,5.
- **XU100** Yahoo serisinden (holdout ile aynı kaynak).
- **Keşif sınırı:** keşifte `as_of = 2024-01-01` olduğu için Aralık 2023 sonundaki olayların penceresi açık kaldı ve
  düştü (büyük türlerde ~100 olay). 2024'ün Aralık sonu olayları da aynı nedenle düştü.
- **Metin özellikleri** yalnızca E1/E2'nin deterministik tablo okuyucusundan (`parsed`). Tablosu okunan E2 alışı az
  (2022–24'te 391 ÖDA); X ve C ailelerinin E2 kollarında n bu yüzden düşük.
- **Bağımlılık:** her varyant kendi içinde 10 seanslık şirket kümelemesi yaptı (holdout gibi). Aynı olay birden çok
  varyantta yer alabilir; testler bağımsız değil. BH bu tür pozitif bağımlılıkta geçerli kalır.
- Ad değişikliği zinciri (`core.ticker_history`) yalnızca KOZAL → TRALT; yalnızca hangi kodun 2025 öncesi fiyatının
  okunacağını belirler.

## 6. İleri test için dondurulan kural

Yok. Hayatta kalan varyant olmadığı için 2026-11-01 sonrası ileri teste girecek bir E5 kuralı dondurulmadı. Önceki
taramayla (E5-kesif.md, 62 test) birlikte 410 test yapıldı: 2025 öncesi veride, holdout ölçüsüyle, masraf sonrası
anlamlı bir alış sinyali yok. Bir sonraki adım aynı veride yeni bir tarama olmamalı. Yeni bir bilgi kaynağı (ör.
okuyucunun E2 rolü ya da E3 önemlilik cevabı) gelirse, onun için ayrı ve yine önceden yazılmış bir protokol gerekir.

## 7. Yeniden üretme

```
cd backend
uv run python scripts/e5_search.py export --out <klasör>                        # salt okunur, 2025 öncesi satırlar
uv run python scripts/e5_search.py list   --data <klasör>                       # 348 varyant, getiri hesaplamaz
uv run python scripts/e5_search.py run    --data <klasör> --out <çıktı> --workers 8   # ~3,5 dakika
uv run python scripts/e5_search_report.py <çıktı>/results.json
```

## Ek: 348 varyantın tamamı

"brüt %" ve "net %" ortalama CAR (baz senaryo), t = BMP–KP t, BH q ve Holm p keşif döneminin 348'lik ailesinde.
Kimlikler betikteki `registry()` ile aynı; S numaraları konuların alfabetik sırası (S01 … S72).

| Varyant | Tanım | H | Keşif n | Keşif brüt % | Keşif net % | Keşif t | BH q | Holm p | 2024 n | 2024 net % | 2024 t |
|---|---|---|---|---|---|---|---|---|---|---|---|
| S01-H1 | BISTECH Pay Piyasası Alım Satım Sistemi Duyurusu | 1 | 1063 | -0,06 | -0,97 | -0,53 | 0,998 | 1,000 | 514 | -1,65 | -1,19 |
| S01-H5 | BISTECH Pay Piyasası Alım Satım Sistemi Duyurusu | 5 | 1038 | +0,40 | -0,52 | -0,40 | 0,998 | 1,000 | 493 | -1,36 | -0,59 |
| S01-H20 | BISTECH Pay Piyasası Alım Satım Sistemi Duyurusu | 20 | 998 | +3,16 | +2,24 | 0,12 | 0,998 | 1,000 | 462 | -0,89 | -0,15 |
| S02-H1 | Bağımsız Denetim Kuruluşunun Belirlenmesi | 1 | 1641 | +0,04 | -0,90 | -1,00 | 0,998 | 1,000 | 957 | -1,29 | -1,41 |
| S02-H5 | Bağımsız Denetim Kuruluşunun Belirlenmesi | 5 | 1634 | +0,05 | -0,90 | -0,40 | 0,998 | 1,000 | 952 | -1,57 | -0,77 |
| S02-H20 | Bağımsız Denetim Kuruluşunun Belirlenmesi | 20 | 1628 | +1,08 | +0,14 | 0,07 | 0,998 | 1,000 | 945 | -1,64 | -0,30 |
| S03-H1 | Birleşme İşlemlerine İlişkin Bildirim | 1 | 99 | +0,23 | -0,62 | -0,50 | 0,998 | 1,000 | 64 | -1,06 | -0,96 |
| S03-H5 | Birleşme İşlemlerine İlişkin Bildirim | 5 | 95 | -0,32 | -1,15 | -0,54 | 0,998 | 1,000 | 61 | -1,37 | -0,50 |
| S03-H20 | Birleşme İşlemlerine İlişkin Bildirim | 20 | 90 | +2,62 | +1,80 | 0,50 | 0,998 | 1,000 | 56 | -2,35 | -0,57 |
| S04-H1 | Borsa İstanbul A.Ş. Duyurusu | 1 | 140 | -0,27 | -1,13 | -0,96 | 0,998 | 1,000 | 26 | -1,31 | -1,27 |
| S04-H5 | Borsa İstanbul A.Ş. Duyurusu | 5 | 140 | -0,50 | -1,36 | -0,46 | 0,998 | 1,000 | 25 | +1,00 | 0,16 |
| S04-H20 | Borsa İstanbul A.Ş. Duyurusu | 20 | 136 | +2,96 | +2,09 | 0,30 | 0,998 | 1,000 | 24 | +4,42 | 1,14 |
| S05-H1 | Borsada İşlem Gören Tipe Dönüşüm Duyurusu | 1 | 382 | -0,19 | -1,05 | -1,36 | 0,998 | 1,000 | 195 | -0,58 | -0,79 |
| S05-H5 | Borsada İşlem Gören Tipe Dönüşüm Duyurusu | 5 | 374 | +0,32 | -0,54 | -0,34 | 0,998 | 1,000 | 191 | -0,87 | -0,56 |
| S05-H20 | Borsada İşlem Gören Tipe Dönüşüm Duyurusu | 20 | 363 | +0,52 | -0,34 | -0,15 | 0,998 | 1,000 | 178 | -0,19 | 0,09 |
| S06-H1 | Borçlanma Araçları, Yatırım Fonları ve Varant İtfa/Kupon/Getiri/ Nakdi Uzlaşı Ödeme İşlemleri | 1 | 108 | +0,45 | -0,42 | -0,56 | 0,998 | 1,000 | 48 | -1,58 | -2,12 |
| S06-H5 | Borçlanma Araçları, Yatırım Fonları ve Varant İtfa/Kupon/Getiri/ Nakdi Uzlaşı Ödeme İşlemleri | 5 | 105 | +0,76 | -0,11 | -0,09 | 0,998 | 1,000 | 47 | -2,74 | -1,38 |
| S06-H20 | Borçlanma Araçları, Yatırım Fonları ve Varant İtfa/Kupon/Getiri/ Nakdi Uzlaşı Ödeme İşlemleri | 20 | 103 | +2,61 | +1,75 | 0,28 | 0,998 | 1,000 | 45 | -1,02 | -0,26 |
| S07-H1 | Borçlanma Araçlarının / Kira Sertifikalarının İşlem Görmeye Başlaması | 1 | 112 | +0,24 | -0,72 | -0,85 | 0,998 | 1,000 | 54 | -1,68 | -1,37 |
| S07-H5 | Borçlanma Araçlarının / Kira Sertifikalarının İşlem Görmeye Başlaması | 5 | 110 | +0,70 | -0,26 | -0,34 | 0,998 | 1,000 | 54 | -0,76 | -0,47 |
| S07-H20 | Borçlanma Araçlarının / Kira Sertifikalarının İşlem Görmeye Başlaması | 20 | 108 | +2,05 | +1,09 | 0,11 | 0,998 | 1,000 | 50 | -1,03 | -0,26 |
| S08-H1 | Değerleme Raporu | 1 | 247 | +0,30 | -0,69 | -0,64 | 0,998 | 1,000 | 125 | -0,63 | -0,45 |
| S08-H5 | Değerleme Raporu | 5 | 234 | -0,51 | -1,50 | -0,55 | 0,998 | 1,000 | 113 | +0,67 | 0,14 |
| S08-H20 | Değerleme Raporu | 20 | 226 | +1,01 | +0,03 | 0,01 | 0,998 | 1,000 | 108 | +4,53 | 0,80 |
| S09-H1 | Endeks Şirketlerinde Değişiklik | 1 | 116 | +0,39 | -0,18 | -0,68 | 0,998 | 1,000 | 36 | -0,67 | -0,61 |
| S09-H5 | Endeks Şirketlerinde Değişiklik | 5 | 116 | +10,26 | +9,69 | -0,54 | 0,998 | 1,000 | 36 | +8,88 | -0,48 |
| S09-H20 | Endeks Şirketlerinde Değişiklik | 20 | 112 | +18,43 | +17,86 | 0,17 | 0,998 | 1,000 | 34 | +7,09 | -0,03 |
| S10-H1 | Esas Sözleşme | 1 | 507 | +0,20 | -0,72 | -0,81 | 0,998 | 1,000 | 310 | -1,32 | -1,22 |
| S10-H5 | Esas Sözleşme | 5 | 500 | +1,12 | +0,21 | -0,35 | 0,998 | 1,000 | 293 | -0,94 | -0,27 |
| S10-H20 | Esas Sözleşme | 20 | 486 | +4,21 | +3,30 | 0,33 | 0,998 | 1,000 | 273 | -1,57 | -0,06 |
| S11-H1 | Esas Sözleşme Tadili | 1 | 471 | +0,15 | -0,77 | -0,83 | 0,998 | 1,000 | 320 | -1,33 | -1,32 |
| S11-H5 | Esas Sözleşme Tadili | 5 | 461 | +0,69 | -0,23 | -0,24 | 0,998 | 1,000 | 311 | -1,32 | -0,59 |
| S11-H20 | Esas Sözleşme Tadili | 20 | 446 | +1,82 | +0,89 | 0,06 | 0,998 | 1,000 | 297 | -2,24 | -0,46 |
| S12-H1 | Faaliyet Raporu (Konsolide Olmayan) | 1 | 1295 | -0,85 | -1,89 | -1,37 | 0,998 | 1,000 | 718 | -1,33 | -1,08 |
| S12-H5 | Faaliyet Raporu (Konsolide Olmayan) | 5 | 1295 | -1,27 | -2,30 | -0,72 | 0,998 | 1,000 | 716 | -2,04 | -0,73 |
| S12-H20 | Faaliyet Raporu (Konsolide Olmayan) | 20 | 1294 | +3,02 | +1,99 | 0,35 | 0,998 | 1,000 | 714 | -3,42 | -0,57 |
| S13-H1 | Faaliyet Raporu (Konsolide) | 1 | 2435 | -0,79 | -1,81 | -1,72 | 0,998 | 1,000 | 1421 | -1,72 | -1,62 |
| S13-H5 | Faaliyet Raporu (Konsolide) | 5 | 2434 | -0,30 | -1,33 | -0,53 | 0,998 | 1,000 | 1420 | -1,99 | -0,83 |
| S13-H20 | Faaliyet Raporu (Konsolide) | 20 | 2431 | +2,41 | +1,38 | 0,31 | 0,998 | 1,000 | 1411 | -1,40 | -0,27 |
| S14-H1 | Faaliyet Raporu Sorumluluk Beyanı | 1 | 183 | -0,30 | -1,27 | -1,97 | 0,998 | 1,000 | 79 | -0,94 | -1,30 |
| S14-H5 | Faaliyet Raporu Sorumluluk Beyanı | 5 | 183 | -0,59 | -1,57 | -1,00 | 0,998 | 1,000 | 79 | -0,66 | -0,10 |
| S14-H20 | Faaliyet Raporu Sorumluluk Beyanı | 20 | 183 | +1,67 | +0,70 | 0,42 | 0,998 | 1,000 | 79 | +1,09 | 0,49 |
| S15-H1 | Faaliyetlerin Kısmen veya Tamamen Durdurulması ya da İmkansız Hale Gelmesi | 1 | 95 | +0,15 | -0,63 | -0,47 | 0,998 | 1,000 | 43 | -1,01 | -1,01 |
| S15-H5 | Faaliyetlerin Kısmen veya Tamamen Durdurulması ya da İmkansız Hale Gelmesi | 5 | 93 | +0,99 | +0,20 | 0,12 | 0,998 | 1,000 | 40 | -0,30 | -0,03 |
| S15-H20 | Faaliyetlerin Kısmen veya Tamamen Durdurulması ya da İmkansız Hale Gelmesi | 20 | 89 | +0,76 | -0,03 | 0,03 | 0,998 | 1,000 | 37 | +2,30 | 0,31 |
| S16-H1 | Finansal Duran Varlık Edinimi | 1 | 374 | +0,10 | -0,81 | -0,84 | 0,998 | 1,000 | 218 | -0,51 | -0,67 |
| S16-H5 | Finansal Duran Varlık Edinimi | 5 | 367 | +0,30 | -0,61 | -0,24 | 0,998 | 1,000 | 208 | -0,36 | -0,35 |
| S16-H20 | Finansal Duran Varlık Edinimi | 20 | 346 | +1,55 | +0,63 | 0,07 | 0,998 | 1,000 | 192 | -0,72 | -0,36 |
| S17-H1 | Finansal Duran Varlık Satışı | 1 | 114 | +0,37 | -0,66 | -0,45 | 0,998 | 1,000 | 67 | -0,39 | -0,50 |
| S17-H5 | Finansal Duran Varlık Satışı | 5 | 109 | +1,01 | -0,01 | -0,02 | 0,998 | 1,000 | 65 | -1,95 | -0,80 |
| S17-H20 | Finansal Duran Varlık Satışı | 20 | 105 | +1,70 | +0,66 | 0,18 | 0,998 | 1,000 | 60 | -1,13 | -0,20 |
| S18-H1 | Finansal Rapor | 1 | 3753 | -0,78 | -1,80 | -1,57 | 0,998 | 1,000 | 2151 | -1,61 | -1,46 |
| S18-H5 | Finansal Rapor | 5 | 3752 | -0,61 | -1,64 | -0,59 | 0,998 | 1,000 | 2148 | -2,06 | -0,84 |
| S18-H20 | Finansal Rapor | 20 | 3748 | +2,54 | +1,52 | 0,30 | 0,998 | 1,000 | 2137 | -2,12 | -0,39 |
| S19-H1 | Finansal Tablo ve-veya Dipnot Değişikliği | 1 | 140 | -0,53 | -1,60 | -1,19 | 0,998 | 1,000 | 114 | -1,65 | -1,82 |
| S19-H5 | Finansal Tablo ve-veya Dipnot Değişikliği | 5 | 140 | +0,11 | -0,96 | -0,07 | 0,998 | 1,000 | 114 | -3,02 | -1,47 |
| S19-H20 | Finansal Tablo ve-veya Dipnot Değişikliği | 20 | 140 | +4,71 | +3,64 | 0,77 | 0,998 | 1,000 | 111 | -2,73 | -0,59 |
| S20-H1 | Finansal Takvim | 1 | 249 | +0,26 | -0,60 | -1,00 | 0,998 | 1,000 | 158 | -0,75 | -1,53 |
| S20-H5 | Finansal Takvim | 5 | 248 | +0,84 | -0,01 | -0,13 | 0,998 | 1,000 | 158 | -0,16 | -0,21 |
| S20-H20 | Finansal Takvim | 20 | 248 | +2,12 | +1,27 | 0,29 | 0,998 | 1,000 | 158 | -0,10 | 0,03 |
| S21-H1 | Fiyat Tespit Raporuna İlişkin Analist Raporu (Halka Arza Aracılık Eden Kuruluş Dışında Farklı bir Kuruluş Tarafından Hazırlanan) | 1 | 62 | -0,19 | -1,17 | -0,44 | 0,998 | 1,000 | 40 | -0,69 | -0,43 |
| S21-H5 | Fiyat Tespit Raporuna İlişkin Analist Raporu (Halka Arza Aracılık Eden Kuruluş Dışında Farklı bir Kuruluş Tarafından Hazırlanan) | 5 | 62 | +1,46 | +0,48 | 0,13 | 0,998 | 1,000 | 40 | -1,29 | -0,31 |
| S21-H20 | Fiyat Tespit Raporuna İlişkin Analist Raporu (Halka Arza Aracılık Eden Kuruluş Dışında Farklı bir Kuruluş Tarafından Hazırlanan) | 20 | 59 | +4,55 | +3,56 | 0,33 | 0,998 | 1,000 | 37 | -2,87 | -0,35 |
| S22-H1 | Fiyat Tespit Raporuna İlişkin Analist Raporu (Halka Arza Aracılık Eden Kuruluş Tarafından Hazırlanan) | 1 | 76 | -0,87 | -1,83 | -0,80 | 0,998 | 1,000 | 53 | -1,14 | -0,78 |
| S22-H5 | Fiyat Tespit Raporuna İlişkin Analist Raporu (Halka Arza Aracılık Eden Kuruluş Tarafından Hazırlanan) | 5 | 76 | -0,04 | -1,00 | -0,21 | 0,998 | 1,000 | 52 | -0,76 | -0,17 |
| S22-H20 | Fiyat Tespit Raporuna İlişkin Analist Raporu (Halka Arza Aracılık Eden Kuruluş Tarafından Hazırlanan) | 20 | 74 | +1,02 | +0,06 | 0,06 | 0,998 | 1,000 | 48 | -2,19 | -0,19 |
| S23-H1 | Geleceğe Dönük Değerlendirmeler | 1 | 193 | -0,52 | -1,44 | -1,94 | 0,998 | 1,000 | 100 | -1,67 | -2,14 |
| S23-H5 | Geleceğe Dönük Değerlendirmeler | 5 | 191 | -0,01 | -0,94 | -0,54 | 0,998 | 1,000 | 99 | -2,40 | -1,47 |
| S23-H20 | Geleceğe Dönük Değerlendirmeler | 20 | 188 | +2,94 | +2,00 | 0,49 | 0,998 | 1,000 | 96 | -1,65 | -0,39 |
| S24-H1 | Genel Kurul İşlemlerine İlişkin Bildirim | 1 | 2456 | -0,08 | -1,03 | -1,00 | 0,998 | 1,000 | 1519 | -1,10 | -1,17 |
| S24-H5 | Genel Kurul İşlemlerine İlişkin Bildirim | 5 | 2433 | +0,02 | -0,92 | -0,33 | 0,998 | 1,000 | 1492 | -1,37 | -0,68 |
| S24-H20 | Genel Kurul İşlemlerine İlişkin Bildirim | 20 | 2407 | +1,45 | +0,51 | 0,14 | 0,998 | 1,000 | 1459 | -1,23 | -0,25 |
| S25-H1 | Geri Alınan Payların Elden Çıkarılması | 1 | 75 | -0,89 | -1,86 | -1,53 | 0,998 | 1,000 | 39 | -1,86 | -1,65 |
| S25-H5 | Geri Alınan Payların Elden Çıkarılması | 5 | 74 | -0,38 | -1,36 | -0,46 | 0,998 | 1,000 | 38 | -1,91 | -0,39 |
| S25-H20 | Geri Alınan Payların Elden Çıkarılması | 20 | 71 | +3,55 | +2,57 | 0,53 | 0,998 | 1,000 | 36 | +2,40 | 0,33 |
| S26-H1 | Haber ve Söylentilere İlişkin Açıklama | 1 | 119 | -0,30 | -1,21 | -1,24 | 0,998 | 1,000 | 60 | -1,28 | -2,10 |
| S26-H5 | Haber ve Söylentilere İlişkin Açıklama | 5 | 114 | -0,81 | -1,74 | -0,90 | 0,998 | 1,000 | 59 | -0,82 | -0,15 |
| S26-H20 | Haber ve Söylentilere İlişkin Açıklama | 20 | 109 | +1,77 | +0,86 | 0,09 | 0,998 | 1,000 | 56 | -0,40 | 0,06 |
| S27-H1 | Haftalık Rapor | 1 | 316 | -0,14 | -1,48 | -0,72 | 0,998 | 1,000 | 163 | -1,34 | -0,97 |
| S27-H5 | Haftalık Rapor | 5 | 308 | +0,25 | -1,09 | -0,21 | 0,998 | 1,000 | 154 | -2,15 | -0,57 |
| S27-H20 | Haftalık Rapor | 20 | 299 | +3,99 | +2,67 | 0,28 | 0,998 | 1,000 | 145 | -2,08 | -0,28 |
| S28-H1 | Hak Kullanımı | 1 | 271 | -0,55 | -1,52 | -1,33 | 0,998 | 1,000 | 152 | -2,21 | -2,22 |
| S28-H5 | Hak Kullanımı | 5 | 264 | -2,37 | -3,33 | -1,34 | 0,998 | 1,000 | 145 | -2,17 | -1,09 |
| S28-H20 | Hak Kullanımı | 20 | 255 | +0,24 | -0,72 | -0,11 | 0,998 | 1,000 | 132 | -1,88 | -0,53 |
| S29-H1 | Halka Arz Fiyatının Belirlenmesinde Esas Alınan Varsayımlara İlişkin Değerlendirme Raporu | 1 | 674 | +0,04 | -1,01 | -0,82 | 0,998 | 1,000 | 361 | -1,33 | -1,04 |
| S29-H5 | Halka Arz Fiyatının Belirlenmesinde Esas Alınan Varsayımlara İlişkin Değerlendirme Raporu | 5 | 674 | +0,79 | -0,27 | -0,03 | 0,998 | 1,000 | 360 | -1,61 | -0,52 |
| S29-H20 | Halka Arz Fiyatının Belirlenmesinde Esas Alınan Varsayımlara İlişkin Değerlendirme Raporu | 20 | 669 | +2,92 | +1,87 | 0,40 | 0,998 | 1,000 | 358 | -1,40 | -0,16 |
| S30-H1 | Herhangi Bir Otoriteye Mali Tablo Verilmesi | 1 | 638 | -0,14 | -1,08 | -1,01 | 0,998 | 1,000 | 855 | -1,35 | -1,31 |
| S30-H5 | Herhangi Bir Otoriteye Mali Tablo Verilmesi | 5 | 638 | -0,13 | -1,08 | -0,40 | 0,998 | 1,000 | 854 | -2,35 | -1,00 |
| S30-H20 | Herhangi Bir Otoriteye Mali Tablo Verilmesi | 20 | 637 | +1,14 | +0,19 | 0,11 | 0,998 | 1,000 | 852 | -4,07 | -0,84 |
| S31-H1 | Kamuyu Aydınlatma Platformu Duyurusu | 1 | 329 | +0,07 | -0,91 | -0,87 | 0,998 | 1,000 | 169 | -1,29 | -1,31 |
| S31-H5 | Kamuyu Aydınlatma Platformu Duyurusu | 5 | 324 | +1,15 | +0,16 | -0,07 | 0,998 | 1,000 | 163 | -1,04 | -0,52 |
| S31-H20 | Kamuyu Aydınlatma Platformu Duyurusu | 20 | 313 | +2,39 | +1,39 | 0,24 | 0,998 | 1,000 | 150 | -2,04 | -0,42 |
| S32-H1 | Kar Dağıtım Politikası | 1 | 109 | +0,63 | -0,21 | -0,35 | 0,998 | 1,000 | 72 | -1,67 | -1,16 |
| S32-H5 | Kar Dağıtım Politikası | 5 | 109 | +0,85 | +0,01 | -0,36 | 0,998 | 1,000 | 72 | -2,31 | -0,61 |
| S32-H20 | Kar Dağıtım Politikası | 20 | 108 | +2,39 | +1,55 | 0,34 | 0,998 | 1,000 | 71 | -4,67 | -0,88 |
| S33-H1 | Kar Payı Dağıtım İşlemlerine İlişkin Bildirim | 1 | 1912 | -0,20 | -1,15 | -1,09 | 0,998 | 1,000 | 1117 | -1,20 | -1,27 |
| S33-H5 | Kar Payı Dağıtım İşlemlerine İlişkin Bildirim | 5 | 1904 | -0,47 | -1,42 | -0,47 | 0,998 | 1,000 | 1110 | -1,63 | -0,78 |
| S33-H20 | Kar Payı Dağıtım İşlemlerine İlişkin Bildirim | 20 | 1894 | +0,70 | -0,25 | 0,02 | 0,998 | 1,000 | 1096 | -1,54 | -0,28 |
| S34-H1 | Katılım Finansı İlkeleri Bilgi Formu | 1 | 1549 | -0,24 | -1,29 | -1,18 | 0,998 | 1,000 | 1168 | -1,39 | -1,41 |
| S34-H5 | Katılım Finansı İlkeleri Bilgi Formu | 5 | 1548 | +1,01 | -0,05 | -0,01 | 0,998 | 1,000 | 1167 | -2,07 | -0,88 |
| S34-H20 | Katılım Finansı İlkeleri Bilgi Formu | 20 | 1546 | +3,63 | +2,58 | 0,50 | 0,998 | 1,000 | 1166 | -2,07 | -0,36 |
| S35-H1 | Kayıtlı Sermaye Tavanı İşlemlerine İlişkin Bildirim | 1 | 505 | -0,24 | -1,15 | -1,23 | 0,998 | 1,000 | 380 | -1,40 | -1,35 |
| S35-H5 | Kayıtlı Sermaye Tavanı İşlemlerine İlişkin Bildirim | 5 | 499 | -0,04 | -0,95 | -0,37 | 0,998 | 1,000 | 368 | -2,01 | -0,88 |
| S35-H20 | Kayıtlı Sermaye Tavanı İşlemlerine İlişkin Bildirim | 20 | 489 | -0,17 | -1,08 | -0,19 | 0,998 | 1,000 | 355 | -1,18 | -0,16 |
| S36-H1 | Kredi Derecelendirmesi | 1 | 559 | -0,02 | -0,89 | -1,39 | 0,998 | 1,000 | 390 | -0,83 | -1,41 |
| S36-H5 | Kredi Derecelendirmesi | 5 | 537 | +0,07 | -0,81 | -0,48 | 0,998 | 1,000 | 364 | -0,68 | -0,37 |
| S36-H20 | Kredi Derecelendirmesi | 20 | 517 | +2,41 | +1,53 | 0,42 | 0,998 | 1,000 | 343 | -0,79 | -0,08 |
| S37-H1 | Kurumsal Yönetim Bilgi Formu | 1 | 851 | -0,53 | -1,60 | -1,45 | 0,998 | 1,000 | 502 | -2,05 | -1,72 |
| S37-H5 | Kurumsal Yönetim Bilgi Formu | 5 | 851 | -1,16 | -2,23 | -0,89 | 0,998 | 1,000 | 502 | -3,12 | -1,15 |
| S37-H20 | Kurumsal Yönetim Bilgi Formu | 20 | 851 | -0,04 | -1,11 | -0,21 | 0,998 | 1,000 | 502 | -4,09 | -0,74 |
| S38-H1 | Kurumsal Yönetim Bilgi Formu (Güncelleme) - Pay Sahipleri | 1 | 100 | +0,08 | -0,93 | -0,79 | 0,998 | 1,000 | 30 | -1,46 | -1,30 |
| S38-H5 | Kurumsal Yönetim Bilgi Formu (Güncelleme) - Pay Sahipleri | 5 | 100 | -0,05 | -1,05 | -0,42 | 0,998 | 1,000 | 29 | -2,03 | -0,98 |
| S38-H20 | Kurumsal Yönetim Bilgi Formu (Güncelleme) - Pay Sahipleri | 20 | 99 | +4,32 | +3,32 | 0,56 | 0,998 | 1,000 | 29 | -6,36 | -1,64 |
| S39-H1 | Kurumsal Yönetim Bilgi Formu (Güncelleme) - Yönetim Kurulu-1 | 1 | 174 | -0,31 | -1,32 | -1,26 | 0,998 | 1,000 | 98 | -1,63 | -1,47 |
| S39-H5 | Kurumsal Yönetim Bilgi Formu (Güncelleme) - Yönetim Kurulu-1 | 5 | 173 | -0,25 | -1,25 | -0,55 | 0,998 | 1,000 | 95 | -1,77 | -0,79 |
| S39-H20 | Kurumsal Yönetim Bilgi Formu (Güncelleme) - Yönetim Kurulu-1 | 20 | 170 | +3,11 | +2,10 | 0,37 | 0,998 | 1,000 | 88 | -4,53 | -1,23 |
| S40-H1 | Kurumsal Yönetim Bilgi Formu (Güncelleme) - Yönetim Kurulu-2 | 1 | 487 | -0,18 | -1,19 | -1,30 | 0,998 | 1,000 | 374 | -1,43 | -1,61 |
| S40-H5 | Kurumsal Yönetim Bilgi Formu (Güncelleme) - Yönetim Kurulu-2 | 5 | 479 | +0,12 | -0,89 | -0,51 | 0,998 | 1,000 | 366 | -2,00 | -1,02 |
| S40-H20 | Kurumsal Yönetim Bilgi Formu (Güncelleme) - Yönetim Kurulu-2 | 20 | 452 | +2,91 | +1,90 | 0,35 | 0,998 | 1,000 | 352 | -3,34 | -0,87 |
| S41-H1 | Kurumsal Yönetim Uyum Raporu | 1 | 874 | -0,49 | -1,58 | -1,43 | 0,998 | 1,000 | 503 | -2,00 | -1,70 |
| S41-H5 | Kurumsal Yönetim Uyum Raporu | 5 | 874 | -1,05 | -2,14 | -0,85 | 0,998 | 1,000 | 503 | -3,13 | -1,17 |
| S41-H20 | Kurumsal Yönetim Uyum Raporu | 20 | 874 | -0,23 | -1,31 | -0,24 | 0,998 | 1,000 | 503 | -4,13 | -0,76 |
| S42-H1 | Kurumsal Yönetim İlkelerine Uyum Derecelendirmesi | 1 | 230 | -0,13 | -1,00 | -1,36 | 0,998 | 1,000 | 126 | -0,98 | -1,70 |
| S42-H5 | Kurumsal Yönetim İlkelerine Uyum Derecelendirmesi | 5 | 222 | +0,65 | -0,23 | -0,04 | 0,998 | 1,000 | 118 | -0,69 | -0,45 |
| S42-H20 | Kurumsal Yönetim İlkelerine Uyum Derecelendirmesi | 20 | 211 | +1,18 | +0,30 | 0,15 | 0,998 | 1,000 | 107 | +0,02 | 0,04 |
| S43-H1 | Maddi Duran Varlık Alımı | 1 | 167 | -0,19 | -1,12 | -0,81 | 0,998 | 1,000 | 62 | -1,05 | -0,83 |
| S43-H5 | Maddi Duran Varlık Alımı | 5 | 164 | +0,18 | -0,75 | -0,09 | 0,998 | 1,000 | 60 | -1,18 | -0,53 |
| S43-H20 | Maddi Duran Varlık Alımı | 20 | 159 | +3,57 | +2,64 | 0,54 | 0,998 | 1,000 | 56 | -2,16 | -0,42 |
| S44-H1 | Maddi Duran Varlık Satımı | 1 | 96 | +0,15 | -0,88 | -0,79 | 0,998 | 1,000 | 48 | -1,42 | -0,97 |
| S44-H5 | Maddi Duran Varlık Satımı | 5 | 92 | +0,85 | -0,19 | -0,09 | 0,998 | 1,000 | 45 | -1,44 | -0,54 |
| S44-H20 | Maddi Duran Varlık Satımı | 20 | 92 | +1,25 | +0,21 | 0,08 | 0,998 | 1,000 | 45 | +0,50 | 0,21 |
| S45-H1 | Merkezi Kayıt Kuruluşu A.Ş. Duyurusu | 1 | 191 | -0,49 | -1,46 | -1,24 | 0,998 | 1,000 | 107 | -1,39 | -1,36 |
| S45-H5 | Merkezi Kayıt Kuruluşu A.Ş. Duyurusu | 5 | 188 | -0,44 | -1,42 | -0,44 | 0,998 | 1,000 | 103 | -1,02 | -0,48 |
| S45-H20 | Merkezi Kayıt Kuruluşu A.Ş. Duyurusu | 20 | 184 | +1,58 | +0,60 | 0,17 | 0,998 | 1,000 | 90 | +0,43 | 0,24 |
| S46-H1 | Olağan Dışı Fiyat ve Miktar Hareketleri | 1 | 662 | -0,34 | -1,17 | -0,56 | 0,998 | 1,000 | 179 | -0,51 | -0,35 |
| S46-H5 | Olağan Dışı Fiyat ve Miktar Hareketleri | 5 | 654 | +0,76 | -0,08 | 0,02 | 0,998 | 1,000 | 179 | -0,14 | -0,12 |
| S46-H20 | Olağan Dışı Fiyat ve Miktar Hareketleri | 20 | 640 | +3,30 | +2,47 | 0,40 | 0,998 | 1,000 | 163 | +3,15 | 0,32 |
| S47-H1 | Ortaklık Aleyhine Dava Açılması veya Davaya İlişkin Gelişmeler | 1 | 94 | -0,00 | -0,92 | -1,01 | 0,998 | 1,000 | 53 | -0,51 | -0,55 |
| S47-H5 | Ortaklık Aleyhine Dava Açılması veya Davaya İlişkin Gelişmeler | 5 | 92 | -0,33 | -1,24 | -0,52 | 0,998 | 1,000 | 48 | -1,72 | -0,71 |
| S47-H20 | Ortaklık Aleyhine Dava Açılması veya Davaya İlişkin Gelişmeler | 20 | 89 | +0,69 | -0,23 | -0,20 | 0,998 | 1,000 | 43 | +3,61 | 0,50 |
| S48-H1 | Pay Alım Satım Bildirimi | 1 | 1321 | +0,30 | -0,67 | -0,51 | 0,998 | 1,000 | 569 | -0,76 | -0,78 |
| S48-H5 | Pay Alım Satım Bildirimi | 5 | 1283 | +0,69 | -0,29 | -0,13 | 0,998 | 1,000 | 534 | -0,77 | -0,25 |
| S48-H20 | Pay Alım Satım Bildirimi | 20 | 1231 | +3,35 | +2,37 | 0,44 | 0,998 | 1,000 | 493 | +0,09 | 0,12 |
| S49-H1 | Pay Bazında Devre Kesici Bildirimi | 1 | 9967 | -0,14 | -1,15 | -0,99 | 0,998 | 1,000 | 4804 | -1,15 | -1,15 |
| S49-H5 | Pay Bazında Devre Kesici Bildirimi | 5 | 9703 | +0,04 | -0,97 | -0,34 | 0,998 | 1,000 | 4700 | -1,55 | -0,64 |
| S49-H20 | Pay Bazında Devre Kesici Bildirimi | 20 | 9283 | +2,04 | +1,03 | 0,21 | 0,998 | 1,000 | 4524 | -1,31 | -0,23 |
| S50-H1 | Pay Dışında Sermaye Piyasası Aracı İşlemlerine İlişkin Bildirim (Faiz İçeren) | 1 | 956 | +0,15 | -0,73 | -0,90 | 0,998 | 1,000 | 575 | -0,83 | -1,40 |
| S50-H5 | Pay Dışında Sermaye Piyasası Aracı İşlemlerine İlişkin Bildirim (Faiz İçeren) | 5 | 944 | +0,85 | -0,03 | -0,06 | 0,998 | 1,000 | 560 | -0,93 | -0,55 |
| S50-H20 | Pay Dışında Sermaye Piyasası Aracı İşlemlerine İlişkin Bildirim (Faiz İçeren) | 20 | 917 | +2,43 | +1,55 | 0,31 | 0,998 | 1,000 | 521 | -1,13 | -0,36 |
| S51-H1 | Pay Mali Hak Kullanım İşlemi - Nakit Ödeme | 1 | 212 | -0,31 | -1,27 | -1,59 | 0,998 | 1,000 | 114 | -0,69 | -1,06 |
| S51-H5 | Pay Mali Hak Kullanım İşlemi - Nakit Ödeme | 5 | 208 | +0,62 | -0,33 | -0,14 | 0,998 | 1,000 | 108 | +0,03 | 0,03 |
| S51-H20 | Pay Mali Hak Kullanım İşlemi - Nakit Ödeme | 20 | 202 | +3,40 | +2,46 | 0,56 | 0,998 | 1,000 | 101 | -0,35 | -0,11 |
| S52-H1 | Payların Geri Alınmasına İlişkin Bildirim | 1 | 761 | +0,21 | -0,69 | -0,80 | 0,998 | 1,000 | 398 | -0,55 | -0,73 |
| S52-H5 | Payların Geri Alınmasına İlişkin Bildirim | 5 | 739 | +0,75 | -0,16 | -0,04 | 0,998 | 1,000 | 390 | -0,28 | -0,19 |
| S52-H20 | Payların Geri Alınmasına İlişkin Bildirim | 20 | 712 | +3,03 | +2,12 | 0,62 | 0,998 | 1,000 | 357 | +0,02 | 0,05 |
| S53-H1 | Piyasa Yapıcılığı Kapsamında Gerçekleştirilen İşlemler Bildirimi | 1 | 31 | -0,00 | -1,07 | -0,30 | 0,998 | 1,000 | 11 | -0,58 | -0,00 |
| S53-H5 | Piyasa Yapıcılığı Kapsamında Gerçekleştirilen İşlemler Bildirimi | 5 | 31 | -0,23 | -1,30 | -0,23 | 0,998 | 1,000 | 10 | -0,53 | -0,00 |
| S53-H20 | Piyasa Yapıcılığı Kapsamında Gerçekleştirilen İşlemler Bildirimi | 20 | 31 | -0,39 | -1,46 | -0,10 | 0,998 | 1,000 | 9 | +2,84 | 0,01 |
| S54-H1 | Sermaye Artırımı - Azaltımı İşlemlerine İlişkin Bildirim | 1 | 708 | -0,52 | -1,49 | -1,11 | 0,998 | 1,000 | 522 | -1,62 | -1,43 |
| S54-H5 | Sermaye Artırımı - Azaltımı İşlemlerine İlişkin Bildirim | 5 | 694 | -1,18 | -2,14 | -0,66 | 0,998 | 1,000 | 500 | -2,12 | -0,83 |
| S54-H20 | Sermaye Artırımı - Azaltımı İşlemlerine İlişkin Bildirim | 20 | 677 | +0,07 | -0,89 | -0,10 | 0,998 | 1,000 | 461 | -2,03 | -0,38 |
| S55-H1 | Sermaye Artırımından Elde Edilecek - Edilen Fonun Kullanımına İlişkin Rapor | 1 | 502 | -0,34 | -1,42 | -1,20 | 0,998 | 1,000 | 286 | -1,11 | -0,94 |
| S55-H5 | Sermaye Artırımından Elde Edilecek - Edilen Fonun Kullanımına İlişkin Rapor | 5 | 500 | -0,39 | -1,48 | -0,48 | 0,998 | 1,000 | 279 | -1,30 | -0,50 |
| S55-H20 | Sermaye Artırımından Elde Edilecek - Edilen Fonun Kullanımına İlişkin Rapor | 20 | 491 | +0,70 | -0,39 | 0,01 | 0,998 | 1,000 | 267 | -0,13 | 0,06 |
| S56-H1 | Sorumluluk Beyanı (Konsolide Olmayan) | 1 | 1350 | -0,82 | -1,84 | -1,39 | 0,998 | 1,000 | 745 | -1,34 | -1,16 |
| S56-H5 | Sorumluluk Beyanı (Konsolide Olmayan) | 5 | 1350 | -1,21 | -2,23 | -0,74 | 0,998 | 1,000 | 744 | -1,92 | -0,71 |
| S56-H20 | Sorumluluk Beyanı (Konsolide Olmayan) | 20 | 1349 | +2,91 | +1,89 | 0,32 | 0,998 | 1,000 | 742 | -3,10 | -0,52 |
| S57-H1 | Sorumluluk Beyanı (Konsolide) | 1 | 2463 | -0,74 | -1,76 | -1,68 | 0,998 | 1,000 | 1430 | -1,72 | -1,63 |
| S57-H5 | Sorumluluk Beyanı (Konsolide) | 5 | 2462 | -0,33 | -1,35 | -0,54 | 0,998 | 1,000 | 1429 | -2,06 | -0,89 |
| S57-H20 | Sorumluluk Beyanı (Konsolide) | 20 | 2459 | +2,33 | +1,31 | 0,28 | 0,998 | 1,000 | 1420 | -1,41 | -0,29 |
| S58-H1 | Sürdürülebilirlik Raporu | 1 | 476 | -0,64 | -1,73 | -1,56 | 0,998 | 1,000 | 94 | -1,49 | -1,49 |
| S58-H5 | Sürdürülebilirlik Raporu | 5 | 472 | -1,18 | -2,27 | -0,99 | 0,998 | 1,000 | 82 | -1,47 | -0,61 |
| S58-H20 | Sürdürülebilirlik Raporu | 20 | 471 | -1,07 | -2,16 | -0,50 | 0,998 | 1,000 | 76 | -2,16 | -0,53 |
| S59-H1 | Sürdürülebilirlik Uyum Raporu | 1 | 423 | -0,16 | -1,09 | -0,93 | 0,998 | 1,000 | 467 | -1,93 | -1,59 |
| S59-H5 | Sürdürülebilirlik Uyum Raporu | 5 | 423 | +1,12 | +0,19 | 0,06 | 0,998 | 1,000 | 467 | -2,91 | -1,03 |
| S59-H20 | Sürdürülebilirlik Uyum Raporu | 20 | 423 | +7,67 | +6,74 | 0,99 | 0,998 | 1,000 | 467 | -3,50 | -0,60 |
| S60-H1 | Transfer Görüşmeleri | 1 | 38 | -0,34 | -1,08 | -0,19 | 0,998 | 1,000 | 14 | -1,97 | -0,69 |
| S60-H5 | Transfer Görüşmeleri | 5 | 38 | +1,45 | +0,71 | 0,11 | 0,998 | 1,000 | 14 | -4,85 | -1,05 |
| S60-H20 | Transfer Görüşmeleri | 20 | 38 | +2,98 | +2,24 | 0,16 | 0,998 | 1,000 | 14 | -6,01 | -0,46 |
| S61-H1 | Transfer Görüşmelerinin Sonuçlanması veya Sona Ermesi | 1 | 46 | -0,28 | -0,97 | -0,22 | 0,998 | 1,000 | 19 | -2,07 | -0,82 |
| S61-H5 | Transfer Görüşmelerinin Sonuçlanması veya Sona Ermesi | 5 | 46 | +2,47 | +1,78 | 0,21 | 0,998 | 1,000 | 19 | -3,79 | -1,01 |
| S61-H20 | Transfer Görüşmelerinin Sonuçlanması veya Sona Ermesi | 20 | 46 | +5,75 | +5,07 | 0,32 | 0,998 | 1,000 | 19 | -6,01 | -0,49 |
| S62-H1 | Yatırım Kuruluşu Varant - Sertifika - Senetlerine İlişkin Bildirim | 1 | 48 | -0,40 | -1,13 | -0,12 | 0,998 | 1,000 | 48 | -1,06 | -0,48 |
| S62-H5 | Yatırım Kuruluşu Varant - Sertifika - Senetlerine İlişkin Bildirim | 5 | 47 | -0,55 | -1,29 | -0,06 | 0,998 | 1,000 | 45 | -1,02 | -0,20 |
| S62-H20 | Yatırım Kuruluşu Varant - Sertifika - Senetlerine İlişkin Bildirim | 20 | 46 | +4,47 | +3,72 | 0,06 | 0,998 | 1,000 | 42 | -0,71 | -0,02 |
| S63-H1 | Yeni İş İlişkisi | 1 | 608 | -0,19 | -1,23 | -0,94 | 0,998 | 1,000 | 445 | -1,62 | -1,33 |
| S63-H5 | Yeni İş İlişkisi | 5 | 590 | +0,15 | -0,89 | -0,31 | 0,998 | 1,000 | 428 | -2,20 | -0,81 |
| S63-H20 | Yeni İş İlişkisi | 20 | 569 | +3,61 | +2,55 | 0,26 | 0,998 | 1,000 | 405 | -3,19 | -0,57 |
| S64-H1 | Yönetim Kurulu Komiteleri | 1 | 702 | -0,18 | -1,14 | -1,21 | 0,998 | 1,000 | 399 | -1,03 | -1,17 |
| S64-H5 | Yönetim Kurulu Komiteleri | 5 | 694 | -0,01 | -0,97 | -0,43 | 0,998 | 1,000 | 393 | -1,50 | -0,76 |
| S64-H20 | Yönetim Kurulu Komiteleri | 20 | 684 | +1,04 | +0,08 | 0,01 | 0,998 | 1,000 | 386 | -1,08 | -0,23 |
| S65-H1 | Özel Durum Açıklaması (Genel) | 1 | 6121 | +0,09 | -0,88 | -0,73 | 0,998 | 1,000 | 3739 | -0,94 | -1,09 |
| S65-H5 | Özel Durum Açıklaması (Genel) | 5 | 5992 | +0,35 | -0,62 | -0,29 | 0,998 | 1,000 | 3600 | -0,93 | -0,51 |
| S65-H20 | Özel Durum Açıklaması (Genel) | 20 | 5805 | +2,18 | +1,22 | 0,21 | 0,998 | 1,000 | 3391 | -0,46 | -0,09 |
| S66-H1 | İhale Süreci / Sonucu | 1 | 272 | -0,25 | -1,20 | -0,93 | 0,998 | 1,000 | 137 | -1,66 | -1,31 |
| S66-H5 | İhale Süreci / Sonucu | 5 | 269 | -0,27 | -1,21 | -0,43 | 0,998 | 1,000 | 126 | -1,84 | -0,42 |
| S66-H20 | İhale Süreci / Sonucu | 20 | 258 | +3,74 | +2,79 | 0,33 | 0,998 | 1,000 | 118 | -2,59 | -0,21 |
| S67-H1 | İhraç Belgesi | 1 | 275 | +0,05 | -0,91 | -0,94 | 0,998 | 1,000 | 121 | -0,60 | -1,06 |
| S67-H5 | İhraç Belgesi | 5 | 268 | +0,36 | -0,60 | -0,14 | 0,998 | 1,000 | 116 | -0,19 | -0,27 |
| S67-H20 | İhraç Belgesi | 20 | 258 | +1,90 | +0,93 | 0,29 | 0,998 | 1,000 | 102 | +0,12 | 0,08 |
| S68-H1 | İhraç Tavanına İlişkin Bildirim | 1 | 510 | +0,08 | -0,85 | -1,08 | 0,998 | 1,000 | 243 | -1,00 | -1,70 |
| S68-H5 | İhraç Tavanına İlişkin Bildirim | 5 | 501 | +0,61 | -0,31 | -0,11 | 0,998 | 1,000 | 235 | -0,82 | -0,49 |
| S68-H20 | İhraç Tavanına İlişkin Bildirim | 20 | 484 | +2,43 | +1,50 | 0,39 | 0,998 | 1,000 | 215 | +0,33 | 0,26 |
| S69-H1 | İlişkili Taraf İşlemleri | 1 | 350 | -0,04 | -0,99 | -1,00 | 0,998 | 1,000 | 173 | -1,44 | -1,38 |
| S69-H5 | İlişkili Taraf İşlemleri | 5 | 346 | -0,17 | -1,11 | -0,43 | 0,998 | 1,000 | 169 | -1,93 | -0,91 |
| S69-H20 | İlişkili Taraf İşlemleri | 20 | 340 | +1,76 | +0,83 | 0,20 | 0,998 | 1,000 | 165 | -2,11 | -0,61 |
| S70-H1 | İzahname (SPK Onayına Sunulan) | 1 | 59 | -0,58 | -1,56 | -1,35 | 0,998 | 1,000 | 30 | -0,92 | -0,62 |
| S70-H5 | İzahname (SPK Onayına Sunulan) | 5 | 58 | -0,60 | -1,57 | -0,49 | 0,998 | 1,000 | 28 | -0,82 | -0,39 |
| S70-H20 | İzahname (SPK Onayına Sunulan) | 20 | 55 | +3,81 | +2,84 | 0,33 | 0,998 | 1,000 | 25 | -2,25 | -0,35 |
| S71-H1 | İzahname (SPK Tarafından Onaylanan) | 1 | 63 | -0,29 | -1,30 | -0,84 | 0,998 | 1,000 | 27 | -2,11 | -1,39 |
| S71-H5 | İzahname (SPK Tarafından Onaylanan) | 5 | 61 | +3,56 | +2,53 | 0,38 | 0,998 | 1,000 | 26 | +2,19 | 0,22 |
| S71-H20 | İzahname (SPK Tarafından Onaylanan) | 20 | 57 | +5,34 | +4,27 | 0,55 | 0,998 | 1,000 | 23 | -0,99 | 0,00 |
| S72-H1 | Şirket Genel Bilgi Formu | 1 | 3244 | -0,00 | -0,96 | -1,10 | 0,998 | 1,000 | 1830 | -1,14 | -1,52 |
| S72-H5 | Şirket Genel Bilgi Formu | 5 | 3181 | +0,44 | -0,51 | -0,36 | 0,998 | 1,000 | 1768 | -0,92 | -0,55 |
| S72-H20 | Şirket Genel Bilgi Formu | 20 | 3077 | +2,46 | +1,50 | 0,25 | 0,998 | 1,000 | 1688 | -0,80 | -0,20 |
| T-E1-H1 | E1 (holdout tanımı) | 1 | 712 | +0,08 | -0,83 | -0,98 | 0,998 | 1,000 | 356 | -0,52 | -0,68 |
| T-E1-H5 | E1 (holdout tanımı) | 5 | 691 | +0,80 | -0,12 | -0,03 | 0,998 | 1,000 | 347 | -0,68 | -0,35 |
| T-E1-H20 | E1 (holdout tanımı) | 20 | 666 | +3,21 | +2,29 | 0,66 | 0,998 | 1,000 | 322 | -0,25 | 0,01 |
| T-E2-H1 | E2 (holdout tanımı) | 1 | 94 | +0,99 | +0,12 | -0,01 | 0,998 | 1,000 | 46 | -0,13 | -0,09 |
| T-E2-H5 | E2 (holdout tanımı) | 5 | 92 | +4,09 | +3,24 | 0,35 | 0,998 | 1,000 | 42 | +0,33 | 0,14 |
| T-E2-H20 | E2 (holdout tanımı) | 20 | 88 | +10,39 | +9,55 | 0,66 | 0,998 | 1,000 | 41 | +1,63 | 0,33 |
| T-E3-H1 | E3 (holdout tanımı) | 1 | 804 | -0,26 | -1,26 | -0,98 | 0,998 | 1,000 | 543 | -1,63 | -1,34 |
| T-E3-H5 | E3 (holdout tanımı) | 5 | 785 | -0,07 | -1,08 | -0,42 | 0,998 | 1,000 | 517 | -1,90 | -0,65 |
| T-E3-H20 | E3 (holdout tanımı) | 20 | 756 | +3,33 | +2,31 | 0,23 | 0,998 | 1,000 | 487 | -3,04 | -0,46 |
| T-E4-H1 | E4 (holdout tanımı) | 1 | 3753 | -0,78 | -1,80 | -1,57 | 0,998 | 1,000 | 2151 | -1,61 | -1,46 |
| T-E4-H5 | E4 (holdout tanımı) | 5 | 3752 | -0,61 | -1,64 | -0,59 | 0,998 | 1,000 | 2148 | -2,06 | -0,84 |
| T-E4-H20 | E4 (holdout tanımı) | 20 | 3748 | +2,54 | +1,52 | 0,30 | 0,998 | 1,000 | 2137 | -2,12 | -0,39 |
| R-E1-up-H5 | E1, t0 getirisi ≥ +5 %, giriş t0+1 açılış | 5 | 182 | +1,30 | +0,41 | 0,02 | 0,998 | 1,000 | 61 | -2,94 | -0,83 |
| R-E1-up-H20 | E1, t0 getirisi ≥ +5 %, giriş t0+1 açılış | 20 | 179 | +2,62 | +1,73 | 0,35 | 0,998 | 1,000 | 59 | -4,97 | -0,53 |
| R-E1-down-H5 | E1, t0 getirisi ≤ −5 %, giriş t0+1 açılış | 5 | 86 | -0,80 | -1,69 | -0,78 | 0,998 | 1,000 | 37 | -3,60 | -0,77 |
| R-E1-down-H20 | E1, t0 getirisi ≤ −5 %, giriş t0+1 açılış | 20 | 85 | +3,73 | +2,85 | 0,64 | 0,998 | 1,000 | 36 | -5,76 | -0,62 |
| R-E2-up-H5 | E2, t0 getirisi ≥ +5 %, giriş t0+1 açılış | 5 | 27 | +9,09 | +8,39 | 0,79 | 0,998 | 1,000 | 5 | -4,13 | -1,78 |
| R-E2-up-H20 | E2, t0 getirisi ≥ +5 %, giriş t0+1 açılış | 20 | 26 | +15,43 | +14,71 | 0,45 | 0,998 | 1,000 | 5 | -7,57 | -0,99 |
| R-E2-down-H5 | E2, t0 getirisi ≤ −5 %, giriş t0+1 açılış | 5 | 6 | -7,82 | -8,72 | -1,65 | 0,998 | 1,000 | 1 | +3,78 | – |
| R-E2-down-H20 | E2, t0 getirisi ≤ −5 %, giriş t0+1 açılış | 20 | 5 | +12,03 | +11,25 | 0,28 | 0,998 | 1,000 | 1 | -8,53 | – |
| R-E3-up-H5 | E3, t0 getirisi ≥ +5 %, giriş t0+1 açılış | 5 | 183 | +1,78 | +0,75 | -0,00 | 0,998 | 1,000 | 67 | +0,56 | 0,24 |
| R-E3-up-H20 | E3, t0 getirisi ≥ +5 %, giriş t0+1 açılış | 20 | 176 | +3,86 | +2,82 | 0,06 | 0,998 | 1,000 | 63 | -3,22 | -0,01 |
| R-E3-down-H5 | E3, t0 getirisi ≤ −5 %, giriş t0+1 açılış | 5 | 80 | +0,56 | -0,32 | -0,16 | 0,998 | 1,000 | 49 | -2,45 | -1,32 |
| R-E3-down-H20 | E3, t0 getirisi ≤ −5 %, giriş t0+1 açılış | 20 | 76 | +5,70 | +4,82 | 0,52 | 0,998 | 1,000 | 49 | -3,13 | -1,30 |
| R-E4-up-H5 | E4, t0 getirisi ≥ +5 %, giriş t0+1 açılış | 5 | 584 | +1,70 | +0,71 | 0,29 | 0,998 | 1,000 | 275 | -1,49 | -0,33 |
| R-E4-up-H20 | E4, t0 getirisi ≥ +5 %, giriş t0+1 açılış | 20 | 584 | +5,62 | +4,64 | 0,75 | 0,998 | 1,000 | 274 | -1,35 | -0,01 |
| R-E4-down-H5 | E4, t0 getirisi ≤ −5 %, giriş t0+1 açılış | 5 | 601 | -1,95 | -2,96 | -1,21 | 0,998 | 1,000 | 393 | -3,08 | -1,42 |
| R-E4-down-H20 | E4, t0 getirisi ≤ −5 %, giriş t0+1 açılış | 20 | 601 | +2,50 | +1,49 | 0,26 | 0,998 | 1,000 | 392 | -3,66 | -1,00 |
| R-ODA-up-H5 | ODA, t0 getirisi ≥ +5 %, giriş t0+1 açılış | 5 | 1186 | +0,79 | -0,16 | -0,27 | 0,998 | 1,000 | 539 | -1,07 | -0,47 |
| R-ODA-up-H20 | ODA, t0 getirisi ≥ +5 %, giriş t0+1 açılış | 20 | 1160 | +3,02 | +2,08 | 0,21 | 0,998 | 1,000 | 509 | -0,06 | 0,03 |
| R-ODA-down-H5 | ODA, t0 getirisi ≤ −5 %, giriş t0+1 açılış | 5 | 616 | -0,65 | -1,61 | -0,66 | 0,998 | 1,000 | 368 | -2,55 | -0,92 |
| R-ODA-down-H20 | ODA, t0 getirisi ≤ −5 %, giriş t0+1 açılış | 20 | 582 | +1,13 | +0,19 | -0,06 | 0,998 | 1,000 | 364 | -1,90 | -0,26 |
| R-ALL-up-H5 | ALL, t0 getirisi ≥ +5 %, giriş t0+1 açılış | 5 | 3413 | +1,07 | +0,11 | -0,04 | 0,998 | 1,000 | 1467 | -1,41 | -0,39 |
| R-ALL-up-H20 | ALL, t0 getirisi ≥ +5 %, giriş t0+1 açılış | 20 | 3344 | +3,51 | +2,55 | 0,37 | 0,998 | 1,000 | 1393 | -1,36 | -0,16 |
| R-ALL-down-H5 | ALL, t0 getirisi ≤ −5 %, giriş t0+1 açılış | 5 | 2355 | -0,67 | -1,62 | -0,60 | 0,998 | 1,000 | 1261 | -2,07 | -0,81 |
| R-ALL-down-H20 | ALL, t0 getirisi ≤ −5 %, giriş t0+1 açılış | 20 | 2266 | +1,89 | +0,94 | 0,16 | 0,998 | 1,000 | 1232 | -2,30 | -0,41 |
| Z-E1-mcap-alt3 | E1, mcap-alt3 | 20 | 114 | +3,50 | +2,50 | 0,51 | 0,998 | 1,000 | 63 | +3,28 | 0,47 |
| Z-E1-mcap-ust3 | E1, mcap-ust3 | 20 | 286 | +2,00 | +1,14 | 0,52 | 0,998 | 1,000 | 159 | -0,60 | -0,03 |
| Z-E1-adv-alt3 | E1, adv-alt3 | 20 | 132 | +4,67 | +3,60 | 0,69 | 0,998 | 1,000 | 96 | +1,67 | 0,46 |
| Z-E1-adv-ust3 | E1, adv-ust3 | 20 | 274 | +2,19 | +1,37 | 0,57 | 0,998 | 1,000 | 134 | -3,26 | -0,62 |
| Z-E1-evren-ici | E1, evren-ici | 20 | 218 | +1,80 | +0,97 | 0,51 | 0,998 | 1,000 | 158 | -2,49 | -0,48 |
| Z-E1-evren-disi | E1, evren-disi | 20 | 454 | +4,21 | +3,27 | 0,63 | 0,998 | 1,000 | 157 | +2,05 | 0,47 |
| Z-E2-mcap-alt3 | E2, mcap-alt3 | 20 | 23 | +10,18 | +9,22 | 0,21 | 0,998 | 1,000 | 16 | +2,38 | 0,35 |
| Z-E2-mcap-ust3 | E2, mcap-ust3 | 20 | 31 | +5,82 | +4,98 | 0,65 | 0,998 | 1,000 | 12 | +3,43 | 0,59 |
| Z-E2-adv-alt3 | E2, adv-alt3 | 20 | 14 | +4,94 | +3,69 | 0,20 | 0,998 | 1,000 | 17 | +0,98 | 0,18 |
| Z-E2-adv-ust3 | E2, adv-ust3 | 20 | 35 | +2,77 | +1,99 | 0,39 | 0,998 | 1,000 | 15 | -3,21 | -0,44 |
| Z-E2-evren-ici | E2, evren-ici | 20 | 20 | +2,04 | +1,16 | 0,19 | 0,998 | 1,000 | 11 | -1,45 | -0,12 |
| Z-E2-evren-disi | E2, evren-disi | 20 | 56 | +9,28 | +8,38 | 0,95 | 0,998 | 1,000 | 24 | +4,03 | 0,52 |
| Z-E3-mcap-alt3 | E3, mcap-alt3 | 5 | 147 | -1,34 | -2,25 | -0,50 | 0,998 | 1,000 | 80 | -1,71 | -0,49 |
| Z-E3-mcap-ust3 | E3, mcap-ust3 | 5 | 318 | +0,52 | -0,48 | -0,31 | 0,998 | 1,000 | 198 | -1,92 | -0,60 |
| Z-E3-adv-alt3 | E3, adv-alt3 | 5 | 124 | -0,22 | -1,24 | -0,42 | 0,998 | 1,000 | 50 | -1,16 | -0,46 |
| Z-E3-adv-ust3 | E3, adv-ust3 | 5 | 413 | +0,01 | -1,00 | -0,28 | 0,998 | 1,000 | 320 | -1,71 | -0,55 |
| Z-E3-evren-ici | E3, evren-ici | 5 | 271 | +0,04 | -0,98 | -0,23 | 0,998 | 1,000 | 320 | -1,99 | -0,60 |
| Z-E3-evren-disi | E3, evren-disi | 5 | 507 | -0,21 | -1,20 | -0,40 | 0,998 | 1,000 | 188 | -1,90 | -0,65 |
| Z-E4-mcap-alt3 | E4, mcap-alt3 | 5 | 1252 | +0,06 | -1,07 | -0,29 | 0,998 | 1,000 | 726 | -1,79 | -0,65 |
| Z-E4-mcap-ust3 | E4, mcap-ust3 | 5 | 1241 | -1,16 | -2,09 | -1,07 | 0,998 | 1,000 | 712 | -1,86 | -0,92 |
| Z-E4-adv-alt3 | E4, adv-alt3 | 5 | 1272 | -0,17 | -1,29 | -0,38 | 0,998 | 1,000 | 729 | -1,50 | -0,57 |
| Z-E4-adv-ust3 | E4, adv-ust3 | 5 | 1225 | -1,19 | -2,10 | -0,99 | 0,998 | 1,000 | 684 | -2,51 | -1,12 |
| Z-E4-evren-ici | E4, evren-ici | 5 | 861 | -1,18 | -2,14 | -1,06 | 0,998 | 1,000 | 805 | -2,51 | -1,17 |
| Z-E4-evren-disi | E4, evren-disi | 5 | 2729 | -0,47 | -1,51 | -0,48 | 0,998 | 1,000 | 1267 | -1,78 | -0,65 |
| Z-ODA-mcap-alt3 | ODA, mcap-alt3 | 5 | 1778 | +0,68 | -0,36 | -0,11 | 0,998 | 1,000 | 1001 | -0,75 | -0,29 |
| Z-ODA-mcap-ust3 | ODA, mcap-ust3 | 5 | 2291 | +0,12 | -0,80 | -0,49 | 0,998 | 1,000 | 1406 | -1,04 | -0,68 |
| Z-ODA-adv-alt3 | ODA, adv-alt3 | 5 | 1799 | +0,84 | -0,24 | -0,08 | 0,998 | 1,000 | 1076 | -0,42 | -0,19 |
| Z-ODA-adv-ust3 | ODA, adv-ust3 | 5 | 2322 | -0,34 | -1,23 | -0,58 | 0,998 | 1,000 | 1460 | -1,22 | -0,71 |
| Z-ODA-evren-ici | ODA, evren-ici | 5 | 1735 | -0,29 | -1,20 | -0,54 | 0,998 | 1,000 | 1697 | -1,32 | -0,80 |
| Z-ODA-evren-disi | ODA, evren-disi | 5 | 4064 | +0,48 | -0,51 | -0,16 | 0,998 | 1,000 | 1816 | -0,72 | -0,31 |
| C01-H5 | E2 alış, son 20 seansta E1 var | 5 | 17 | -0,44 | -1,47 | -0,42 | 0,998 | 1,000 | 7 | +5,06 | 0,68 |
| C01-H20 | E2 alış, son 20 seansta E1 var | 20 | 17 | +0,16 | -0,88 | -0,02 | 0,998 | 1,000 | 7 | -2,90 | -0,29 |
| C02-H5 | E1, son 20 seansta E2 alış var | 5 | 24 | +0,11 | -0,86 | -0,13 | 0,998 | 1,000 | 7 | -3,64 | -1,00 |
| C02-H20 | E1, son 20 seansta E2 alış var | 20 | 24 | +1,16 | +0,19 | 0,11 | 0,998 | 1,000 | 7 | -3,52 | -0,31 |
| C03-H5 | E2 alış, son 20 seansta başka E2 alış var | 5 | 35 | +2,70 | +1,90 | 0,40 | 0,998 | 1,000 | 17 | -3,04 | -1,30 |
| C03-H20 | E2 alış, son 20 seansta başka E2 alış var | 20 | 35 | +4,08 | +3,29 | 0,41 | 0,998 | 1,000 | 17 | -3,27 | -0,60 |
| C04-H5 | E1, son 20 seansta ≥ 2 E1 (süren geri alım) | 5 | 512 | +0,71 | -0,17 | -0,08 | 0,998 | 1,000 | 248 | -0,92 | -0,42 |
| C04-H20 | E1, son 20 seansta ≥ 2 E1 (süren geri alım) | 20 | 496 | +3,03 | +2,14 | 0,66 | 0,998 | 1,000 | 228 | -0,26 | -0,06 |
| C05-H5 | E1, son 120 seansta E1 yok (geri alıma başlama) | 5 | 133 | +1,23 | +0,28 | 0,11 | 0,998 | 1,000 | 57 | -1,69 | -0,75 |
| C05-H20 | E1, son 120 seansta E1 yok (geri alıma başlama) | 20 | 126 | +3,84 | +2,88 | 0,63 | 0,998 | 1,000 | 54 | -3,10 | -0,60 |
| C06-H5 | E2 alış, son 120 seansta E2 alış yok | 5 | 63 | +4,53 | +3,65 | 0,21 | 0,998 | 1,000 | 27 | +0,43 | 0,17 |
| C06-H20 | E2 alış, son 120 seansta E2 alış yok | 20 | 60 | +10,67 | +9,80 | 0,55 | 0,998 | 1,000 | 26 | +2,79 | 0,64 |
| C07-H5 | E4, son 20 seansta E1 var | 5 | 195 | -0,53 | -1,54 | -0,64 | 0,998 | 1,000 | 102 | -2,48 | -1,23 |
| C07-H20 | E4, son 20 seansta E1 var | 20 | 195 | +1,89 | +0,89 | 0,13 | 0,998 | 1,000 | 101 | -0,25 | 0,03 |
| C08-H5 | geri alım programı/kararı (tablo yok), son 120 seansta yok | 5 | 110 | +1,41 | +0,55 | 0,27 | 0,998 | 1,000 | 50 | -1,08 | -0,50 |
| C08-H20 | geri alım programı/kararı (tablo yok), son 120 seansta yok | 20 | 106 | +3,59 | +2,72 | 0,72 | 0,998 | 1,000 | 44 | -3,10 | -0,62 |
| C09-H5 | genel ÖDA, son 5 seansta ≥ 3 başka ÖDA (haber kümesi) | 5 | 1461 | +0,29 | -0,66 | -0,38 | 0,998 | 1,000 | 885 | -1,16 | -0,63 |
| C09-H20 | genel ÖDA, son 5 seansta ≥ 3 başka ÖDA (haber kümesi) | 20 | 1421 | +1,90 | +0,95 | 0,14 | 0,998 | 1,000 | 841 | -1,13 | -0,23 |
| C10-H5 | E3, son 20 seansta başka E3 var | 5 | 436 | +0,76 | -0,28 | -0,12 | 0,998 | 1,000 | 294 | -1,75 | -0,58 |
| C10-H20 | E3, son 20 seansta başka E3 var | 20 | 420 | +3,56 | +2,51 | 0,25 | 0,998 | 1,000 | 275 | -2,61 | -0,34 |
| C11-H5 | E2 net satış (ÖDA, tablo okunur) | 5 | 167 | +0,60 | -0,30 | -0,27 | 0,998 | 1,000 | 58 | -2,07 | -0,73 |
| C11-H20 | E2 net satış (ÖDA, tablo okunur) | 20 | 164 | +2,42 | +1,52 | 0,22 | 0,998 | 1,000 | 56 | -3,29 | -0,66 |
| C12-H5 | E1 (120 seansta ilk), son 60 seansta program kararı var | 5 | 80 | +1,13 | +0,18 | 0,16 | 0,998 | 1,000 | 29 | -3,33 | -0,92 |
| C12-H20 | E1 (120 seansta ilk), son 60 seansta program kararı var | 20 | 78 | +3,79 | +2,83 | 0,76 | 0,998 | 1,000 | 27 | -6,42 | -0,76 |
| P-E1-pre-H1 | E1, 09:40 öncesi | 1 | 103 | +0,00 | -1,03 | -1,17 | 0,998 | 1,000 | 48 | -0,35 | -0,45 |
| P-E1-pre-H5 | E1, 09:40 öncesi | 5 | 101 | +0,74 | -0,31 | -0,23 | 0,998 | 1,000 | 46 | -0,06 | -0,08 |
| P-E1-in-H1 | E1, seans içi 09:40–18:10 | 1 | 80 | -0,54 | -1,44 | -1,42 | 0,998 | 1,000 | 39 | -0,81 | -0,75 |
| P-E1-in-H5 | E1, seans içi 09:40–18:10 | 5 | 79 | -0,94 | -1,84 | -0,61 | 0,998 | 1,000 | 35 | -2,63 | -0,64 |
| P-E1-after-H1 | E1, 18:10 sonrası / tatil | 1 | 626 | +0,08 | -0,83 | -0,93 | 0,998 | 1,000 | 326 | -0,59 | -0,78 |
| P-E1-after-H5 | E1, 18:10 sonrası / tatil | 5 | 608 | +0,99 | +0,09 | 0,10 | 0,998 | 1,000 | 316 | -0,96 | -0,49 |
| P-E2-pre-H1 | E2, 09:40 öncesi | 1 | 10 | +2,33 | +1,38 | 0,18 | 0,998 | 1,000 | 10 | +1,84 | 0,89 |
| P-E2-pre-H5 | E2, 09:40 öncesi | 5 | 10 | -1,54 | -2,49 | -0,14 | 0,998 | 1,000 | 10 | -1,03 | -0,46 |
| P-E2-in-H1 | E2, seans içi 09:40–18:10 | 1 | 17 | +1,21 | +0,19 | -0,08 | 0,998 | 1,000 | 5 | -1,44 | -0,96 |
| P-E2-in-H5 | E2, seans içi 09:40–18:10 | 5 | 17 | +5,14 | +4,12 | 0,19 | 0,998 | 1,000 | 4 | +1,82 | 0,02 |
| P-E2-after-H1 | E2, 18:10 sonrası / tatil | 1 | 72 | +0,93 | +0,10 | 0,09 | 0,998 | 1,000 | 33 | -0,58 | -0,40 |
| P-E2-after-H5 | E2, 18:10 sonrası / tatil | 5 | 70 | +4,71 | +3,91 | 0,46 | 0,998 | 1,000 | 30 | -0,75 | -0,21 |
| P-E3-pre-H1 | E3, 09:40 öncesi | 1 | 121 | -0,72 | -1,84 | -1,17 | 0,998 | 1,000 | 117 | -1,41 | -1,10 |
| P-E3-pre-H5 | E3, 09:40 öncesi | 5 | 116 | -0,58 | -1,70 | -0,47 | 0,998 | 1,000 | 115 | -0,82 | -0,40 |
| P-E3-in-H1 | E3, seans içi 09:40–18:10 | 1 | 485 | -0,38 | -1,39 | -0,96 | 0,998 | 1,000 | 324 | -1,55 | -1,21 |
| P-E3-in-H5 | E3, seans içi 09:40–18:10 | 5 | 478 | +0,32 | -0,70 | -0,26 | 0,998 | 1,000 | 307 | -2,13 | -0,70 |
| P-E3-after-H1 | E3, 18:10 sonrası / tatil | 1 | 335 | +0,01 | -0,96 | -0,90 | 0,998 | 1,000 | 179 | -1,89 | -1,61 |
| P-E3-after-H5 | E3, 18:10 sonrası / tatil | 5 | 326 | +0,05 | -0,91 | -0,36 | 0,998 | 1,000 | 169 | -2,70 | -0,88 |
| P-E4-pre-H1 | E4, 09:40 öncesi | 1 | 153 | -0,95 | -1,80 | -1,46 | 0,998 | 1,000 | 140 | -2,41 | -2,22 |
| P-E4-pre-H5 | E4, 09:40 öncesi | 5 | 153 | -0,93 | -1,78 | -0,49 | 0,998 | 1,000 | 140 | -3,75 | -1,60 |
| P-E4-in-H1 | E4, seans içi 09:40–18:10 | 1 | 14 | -1,59 | -2,51 | -2,51 | 0,998 | 1,000 | 8 | -0,09 | -0,56 |
| P-E4-in-H5 | E4, seans içi 09:40–18:10 | 5 | 14 | -2,31 | -3,23 | -1,23 | 0,998 | 1,000 | 8 | -1,00 | -0,48 |
| P-E4-after-H1 | E4, 18:10 sonrası / tatil | 1 | 3595 | -0,77 | -1,80 | -1,51 | 0,998 | 1,000 | 2018 | -1,55 | -1,40 |
| P-E4-after-H5 | E4, 18:10 sonrası / tatil | 5 | 3594 | -0,60 | -1,63 | -0,59 | 0,998 | 1,000 | 2015 | -1,95 | -0,81 |
| P-ODA-pre-H1 | ODA, 09:40 öncesi | 1 | 800 | +0,11 | -0,89 | -0,95 | 0,998 | 1,000 | 527 | -1,10 | -1,29 |
| P-ODA-pre-H5 | ODA, 09:40 öncesi | 5 | 785 | +0,22 | -0,78 | -0,34 | 0,998 | 1,000 | 511 | -0,93 | -0,59 |
| P-ODA-in-H1 | ODA, seans içi 09:40–18:10 | 1 | 3302 | -0,04 | -1,02 | -0,72 | 0,998 | 1,000 | 1950 | -1,04 | -1,24 |
| P-ODA-in-H5 | ODA, seans içi 09:40–18:10 | 5 | 3232 | +0,37 | -0,61 | -0,28 | 0,998 | 1,000 | 1882 | -0,87 | -0,44 |
| P-ODA-after-H1 | ODA, 18:10 sonrası / tatil | 1 | 3301 | +0,17 | -0,78 | -0,80 | 0,998 | 1,000 | 2030 | -0,88 | -0,99 |
| P-ODA-after-H5 | ODA, 18:10 sonrası / tatil | 5 | 3235 | +0,18 | -0,76 | -0,37 | 0,998 | 1,000 | 1961 | -1,15 | -0,61 |
| X1-H5 | E1, 10 günlük geri alım/sermaye ≥ keşif medyanı | 5 | 329 | +0,68 | -0,18 | -0,07 | 0,998 | 1,000 | 157 | -1,41 | -0,42 |
| X1-H20 | E1, 10 günlük geri alım/sermaye ≥ keşif medyanı | 20 | 320 | +3,11 | +2,26 | 0,58 | 0,998 | 1,000 | 147 | -0,99 | -0,17 |
| X2-H5 | E1, 10 günlük geri alım/sermaye < keşif medyanı | 5 | 516 | +0,62 | -0,30 | -0,13 | 0,998 | 1,000 | 256 | -0,45 | -0,32 |
| X2-H20 | E1, 10 günlük geri alım/sermaye < keşif medyanı | 20 | 495 | +2,75 | +1,82 | 0,50 | 0,998 | 1,000 | 238 | +0,22 | 0,11 |
| X3-H5 | E2 alış, sermaye payı artışı ≥ keşif medyanı | 5 | 75 | +4,70 | +3,84 | 0,39 | 0,998 | 1,000 | 37 | -0,22 | -0,12 |
| X3-H20 | E2 alış, sermaye payı artışı ≥ keşif medyanı | 20 | 71 | +12,04 | +11,19 | 0,75 | 0,998 | 1,000 | 36 | +1,67 | 0,31 |
| X4-H5 | E2 alış, sermaye payı artışı < keşif medyanı | 5 | 29 | +0,89 | +0,04 | 0,11 | 0,998 | 1,000 | 10 | +0,03 | 0,05 |
| X4-H20 | E2 alış, sermaye payı artışı < keşif medyanı | 20 | 29 | +3,38 | +2,53 | 0,39 | 0,998 | 1,000 | 10 | +0,34 | 0,09 |
| X5-H5 | E2 alış, alıcının payı ≥ %10 (büyük ortak) | 5 | 46 | +3,07 | +2,32 | 0,44 | 0,998 | 1,000 | 21 | -1,02 | -0,12 |
| X5-H20 | E2 alış, alıcının payı ≥ %10 (büyük ortak) | 20 | 45 | +9,03 | +8,28 | 0,68 | 0,998 | 1,000 | 20 | +1,87 | 0,37 |
| X6-H5 | E2 alış, alıcının payı < %10 | 5 | 48 | +4,76 | +3,78 | 0,04 | 0,998 | 1,000 | 22 | +1,50 | 0,34 |
| X6-H20 | E2 alış, alıcının payı < %10 | 20 | 45 | +11,25 | +10,28 | 0,34 | 0,998 | 1,000 | 22 | +0,34 | 0,07 |
