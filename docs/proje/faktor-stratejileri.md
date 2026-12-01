# Faktör stratejileri: klasik, az işlemli, yalnız alış portföyleri BIST'te para kazandırır mı?

Tarih: 1 Aralık 2026.

## Kısaca (uzman olmayanlar için)

**Soru.** KAP haberlerine göre al-sat kuralları işe yaramadı. Peki ayda bir kez, kurallı biçimde 10–20 hisse
seçip tutmak, yani yıllardır başka borsalarda denenen "faktör" sepetleri, BIST'te para kazandırır mı?

**Ne yaptık.** 5 tür kural denedik: son bir yılda en çok yükselenler (momentum, 12 ve 6 aylık), geçen ay en çok
düşenler (dönüş), en sakin hisseler (düşük oynaklık) ve sakinlik + momentum karışımı. Her birini 10 ya da 20
hisseyle, en likit 100 ya da 200 hisse içinde kurduk: toplam 20 kural. Komisyon, BSMV, alış-satış farkı ve kayma
dahil. Kuralları yalnız 2022–2024 verisiyle seçtik, sonra dondurduk ve 2025 Ocak – 2026 Kasım'da **bir kez**
denedik.

**2022–2024 (seçim dönemi).** Momentum ve dönüş kuralları XU100'ün gerisinde kaldı. Sakin hisseler ve sakinlik +
momentum karışımı XU100'ü yılda 15–25 puan geçti. Önceden yazılan kurala göre iki tanesi seçildi:
"sakinlik + momentum, 10 hisse" (yıllık %94, XU100 %73) ve "en sakin 10 hisse" (yıllık %98).

**2025–2026 (gerçek sınav).**

| | Toplam getiri (23 ay) | Yıllık | En büyük düşüş |
|---|---|---|---|
| Sakinlik + momentum, 10 hisse (1. seçim) | **+%32,7** | %16,1 | −%26 |
| En sakin 10 hisse (2. seçim) | +%4,2 | %2,2 | −%23 |
| XU100 | +%11,5 | %5,9 | −%26 |
| Para piyasası (TCMB politika faizi) | **+%114,7** | %49,6 | %0 |
| Enflasyon (TÜFE, Ekim 2026'ya kadar) | +%66,9 | | |

**Sonuç, açıkça.** 1. seçim XU100'ü yılda yaklaşık 10 puan geçti; ama bu fark istatistiksel olarak sıfırdan
ayırt edilemiyor (t = 0,84; %90 aralık yılda −6 ile +24 puan arası). 2. seçim XU100'ün bile gerisinde kaldı. Ve en
önemlisi: **ikisi de para piyasasının çok gerisinde kaldı.** Bu dönemde parayı faizde tutmak, hisse sepetinin
yaklaşık 3,5 katı kazandırdı ve enflasyonu yendi; hisse sepetleri enflasyonun altında kaldı (reel −%19 ve −%41).
"Para kazandıran sistem" bu verilerle bulunmadı. Hisse tutmak isteniyorsa, sakinlik + momentum sepeti XU100 fonuna
göre makul bir seçenek olabilir, ama bunun bir üstünlük olduğu kanıtlanmış değil; 23 aylık veri bunu ayırt
etmeye yetmez.

## 1. Protokol (hiçbir getiri hesaplanmadan önce yazıldı)

Bu bölüm, tek bir portföy getirisi hesaplanmadan önce yazıldı. Betik `backend/scripts/factor_backtest.py`.
Seçim bittikten sonra ve 2025+ tek bir sonuç hesaplanmadan önce, betiğin ve dondurulan seçim dosyasının SHA-256
özetleri aşağıdaki "Dondurma" başlığına yazılır.

**Veri.** Canlı veritabanından salt okunur `\copy`: İş Yatırım ham günlük fiyatları (`core.prices_daily`,
`source='isyatirim'`, `price_basis='raw'`), kurumsal işlemler (`core.corporate_actions`: bedelsiz, bedelli,
temettü, diğer) ve XU100 (Yahoo). Düzeltilmiş kapanış `core.prices_daily_adj` ile aynı formül: ham kapanış × ex_date'i
o günden sonra olan bütün faktörlerin çarpımı. Temettü faktörleri de içinde olduğu için hisse getirileri temettü dahil
("toplam getiri"ye yakın); XU100 Yahoo serisi ise fiyat endeksidir (temettü yok). Seçim aşaması 2025-01-01 ve
sonrası tarihli bir satırı yüklemez (okurken süzer; süzgeçten geçen satırı görürse durur).

**Takvim.** Her ayın son işlem günü (o gün fiyatı olan şirket sayısı, ay içindeki en yüksek sayının %90'ından az
değilse) yeniden dengeleme günüdür. Sinyal, bir önceki seansın kapanışına kadarki veriyle hesaplanır; işlem yeniden
dengeleme gününün kapanışından yapılır (aynı kapanışı hem görüp hem ondan alma hilesi yok). Portföy ay boyunca
tutulur, ağırlıklar kayar (al ve tut). Seçim dönemi: Şubat 2022 – Aralık 2024 tutma ayları (35 ay; ilk alım
Ocak 2022'nin son işlem günü, çünkü fiyat serisi 2020-12-31'de başlıyor ve 252 seanslık geçmiş ancak o zaman
doluyor; bu düzeltme ilk koşu hata verince, tek bir getiri görülmeden yapıldı). Dönem dışı (OOS): Ocak 2025 – Kasım 2026'nın son tam kapsamlı günü.

**Evren.** Sinyal gününde fiyatı olan, son 252 seansta en az 200 günlük getirisi olan şirketler; bunlar arasında
son 60 seansın medyan günlük TL işlem hacmine göre ilk 100 ya da ilk 200 (likidite filtresi, yalnız geçmiş veri).

**Stratejiler (5 aile).**

| Kod | Sinyal (sinyal günü kapanışına kadar) | Seçilen |
|---|---|---|
| MOM12 | 12-1 momentum: t−21 seans / t−252 seans getirisi | en yüksek N |
| MOM6 | 6-1 momentum: t−21 / t−126 | en yüksek N |
| REV1 | Kısa vadeli dönüş: son 21 seans getirisi | en düşük N (kaybedenler) |
| LVOL | Düşük oynaklık: son 252 seans günlük getiri standart sapması | en düşük N |
| MLV | MOM12 sırası + (−oynaklık) sırasının ortalaması | en yüksek N |

Değer (F/K, PD/DD) denenmedi: `core.fundamentals_pit` yalnız 74 şirket ve 2024-12-31 sonrası dönemleri içeriyor,
seçim dönemi için temel veri yok.

**Izgara.** 5 aile × N ∈ {10, 20} × likidite ilk {100, 200} = **20 varyant**. Hepsi sayılır ve raporlanır.
Eşit ağırlık, yalnız alış, aylık yeniden dengeleme.

**Maliyet (reponun modeli, `kaptan.evalreports.holdout.event_cost`).** Her alınan ya da satılan hisse için, işlem
gününden önceki 21 seansla: komisyon %0,05 × (1 + BSMV %5) + borsa/takas ücreti + Corwin–Schultz yarım spread +
piyasa etkisi + %0,05 kayma, gidiş-dönüş tabanı %0,30. Taraf başına maliyet = `round_trip_used / 2`; veri yetmezse
taban (%0,15/taraf). Maliyet = Σ |ağırlık değişimi| × o hissenin taraf maliyeti. Baz senaryo `BASE`, duyarlılık
`SENSITIVITY` (komisyon %0,20). Son ayın sonunda tasfiye maliyeti alınmaz (piyasa değeriyle değerlenir).

**Karşılaştırmalar.** (1) XU100 fiyat endeksi (Yahoo), aynı dengeleme günleri arasında. (2) TL para piyasası
vekili: TCMB bir hafta vadeli repo (politika) faizi, takvim günü başına `faiz/365` bileşik; faiz değişim tarihleri
TCMB sayfasından (bkz. §5). Gerçek para piyasası fonları bundan birkaç puan düşük kazandırır (ücret, stopaj). (3)
Bilgi için: aynı evrendeki bütün likit hisselerin eşit ağırlıklı ortalaması (seçimin katkısını ayırmak için). (4)
TÜFE (TÜİK, TCMB sayfasından aylık %) ile reel getiri, TÜFE'nin yayımlandığı son aya kadar.

**Ölçüler.** Bileşik yıllık getiri (CAGR), yıllık oynaklık (aylık sd × √12), para piyasasına göre Sharpe
(aylık fazla getiri ortalaması / sd × √12), aylık özsermaye eğrisinde en büyük düşüş, aylık ortalama tek yön ciro,
XU100'ü geçtiği ay oranı, aylık XU100 fazlasının t-testi ve blok bootstrap'i (blok 3 ay, 10 000 tekrar, tohum 429)
ile yıllık fazla getiri için %90 güven aralığı.

**Seçim kuralı (yalnız 2022-01 – 2024-12, baz maliyet sonrası).** Bir varyant uygun sayılır, eğer:
(a) CAGR − XU100 CAGR ≥ 5 puan/yıl, (b) duyarlılık maliyetiyle de CAGR > XU100 CAGR, (c) en büyük düşüş ≥ −%40,
(d) para piyasasına göre Sharpe > 0. Uygunlar arasından para piyasasına göre Sharpe'ı en yüksek olan **1. seçim**;
1.'den farklı bir aileden, uygun ve Sharpe'ı en yüksek olan **2. seçim**. En fazla 2 varyant dondurulur. Hiçbiri
uygun değilse dondurulan strateji yoktur; OOS yine de en yüksek Sharpe'lı varyant için yalnız bilgi amaçlı koşulur
ve sonuç "seçim başarısız" diye yazılır.

**OOS.** Dondurulan varyant(lar) 2025-01 – 2026-11 için **bir kez** koşulur. Sonuca bakıp hiçbir ayar değişmez.
Betik dondurmadan sonra değişirse yeniden koşulur ve iki özet de yazılır.

### Dondurma (2025+ hiçbir sonuç hesaplanmadan önce yazıldı)

- Seçim koşusu: `factor_backtest.py` SHA-256 `baf5cb0ad4499a7a91e15ad91cbc0ba6f2b61744717c3abaebbfd0ebc59dec40`.
- Kurala göre seçilenler: **1. MLV-N10-L200** (momentum + düşük oynaklık, 10 hisse, likiditede ilk 200),
  **2. LVOL-N10-L100** (düşük oynaklık, 10 hisse, likiditede ilk 100; MLV'den farklı ailenin en iyisi).
- Dondurulan dosya `frozen.json` (yalnız bu iki kimlik ve betik özeti) SHA-256
  `4e3d51452c98aa97c9373ad3664b7bec8a6ace76f3e1787f0667c7b82766c37c`.
- Dondurma zamanı: 1 Aralık 2026, 21:58 İstanbul. OOS bu dosya ve bu betikle bir kez koşulacak.
- Protokol, betik ve dondurma kaydı OOS koşusundan önce ayrı bir commit olarak işlendi (`0f3331f`).

## 2. Seçim dönemi sonuçları (Şubat 2022 – Aralık 2024, 35 ay)

Karşılaştırmalar: XU100 yıllık %72,6 (toplam +%390,7, en büyük düşüş −%16,8); para piyasası yıllık %31,2
(toplam +%120,7); TÜFE toplam +%251,7. Reel: XU100 +%39,5, para piyasası −%37,3.

Bütün 20 varyant, baz maliyet sonrası. "Fazla" = CAGR − XU100 CAGR. "Havuz EW" = aynı likit evrenin eşit ağırlıklı
ortalaması (maliyetsiz). Ciro = aylık tek yön. Bootstrap = XU100'e göre yıllık ortalama fazla getirinin %90 aralığı.

| Varyant | CAGR | Fazla | Duyarlılık CAGR | Brüt CAGR | Havuz EW | Oynaklık | Sharpe (PP) | En büyük düşüş | Ciro | XU100'ü geçtiği ay | t | Bootstrap %90 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| MOM12-N10-L100 | 45,2 | −27,4 | 43,2 | 51,7 | 67,2 | 49,6 | 0,42 | −48,2 | 36 | 37 | −0,61 | −47 / +26 |
| MOM12-N10-L200 | 31,3 | −41,3 | 29,3 | 38,3 | 68,4 | 50,3 | 0,22 | −43,7 | 42 | 37 | −1,08 | −54 / +13 |
| MOM12-N20-L100 | 50,2 | −22,3 | 48,4 | 55,9 | 67,2 | 45,2 | 0,49 | −36,3 | 33 | 43 | −0,74 | −37 / +17 |
| MOM12-N20-L200 | 48,1 | −24,4 | 46,2 | 54,8 | 68,4 | 45,0 | 0,46 | −38,6 | 35 | 46 | −0,76 | −39 / +16 |
| MOM6-N10-L100 | 41,9 | −30,6 | 39,5 | 50,0 | 67,2 | 46,5 | 0,37 | −38,1 | 48 | 37 | −0,83 | −45 / +13 |
| MOM6-N10-L200 | 46,2 | −26,4 | 43,6 | 55,4 | 68,4 | 44,9 | 0,44 | −31,7 | 49 | 49 | −0,67 | −44 / +15 |
| MOM6-N20-L100 | 52,8 | −19,8 | 50,5 | 60,0 | 67,2 | 44,4 | 0,53 | −34,0 | 41 | 46 | −0,65 | −34 / +16 |
| MOM6-N20-L200 | 47,6 | −24,9 | 45,2 | 56,2 | 68,4 | 41,4 | 0,46 | −32,0 | 45 | 49 | −0,91 | −39 / +10 |
| REV1-N10-L100 | 23,4 | −49,1 | 19,3 | 35,7 | 67,2 | 41,4 | 0,03 | −34,5 | 93 | 29 | −2,71 | −51 / −16 |
| REV1-N10-L200 | −0,7 | −73,2 | −4,0 | 9,7 | 68,4 | 38,3 | −0,54 | −41,0 | 93 | 23 | −4,31 | −74 / −35 |
| REV1-N20-L100 | 33,4 | −39,1 | 29,4 | 45,2 | 67,2 | 39,1 | 0,21 | −32,0 | 84 | 34 | −2,76 | −41 / −10 |
| REV1-N20-L200 | 21,0 | −51,6 | 17,0 | 33,1 | 68,4 | 38,5 | −0,03 | −33,6 | 91 | 31 | −3,50 | −53 / −18 |
| LVOL-N10-L100 | 97,6 | +25,1 | 96,0 | 102,0 | 67,2 | 40,6 | 1,17 | −17,2 | 22 | 69 | 1,90 | +2 / +30 |
| LVOL-N10-L200 | 80,3 | +7,7 | 78,8 | 84,2 | 68,4 | 37,1 | 1,01 | −16,1 | 21 | 51 | 0,70 | −5 / +14 |
| LVOL-N20-L100 | 90,8 | +18,2 | 89,5 | 94,0 | 67,2 | 38,3 | 1,13 | −16,7 | 17 | 60 | 1,83 | +1 / +22 |
| LVOL-N20-L200 | 93,3 | +20,8 | 91,9 | 97,2 | 68,4 | 40,0 | 1,13 | −16,3 | 19 | 71 | 2,06 | +2 / +26 |
| MLV-N10-L100 | 69,7 | −2,8 | 67,9 | 75,3 | 67,2 | 33,5 | 0,90 | −20,4 | 29 | 43 | −0,29 | −13 / +9 |
| **MLV-N10-L200** | **93,5** | **+21,0** | 91,2 | 100,6 | 68,4 | 35,2 | **1,24** | −21,1 | 32 | 54 | 1,30 | −3 / +28 |
| MLV-N20-L100 | 88,9 | +16,3 | 87,2 | 93,4 | 67,2 | 36,6 | 1,15 | −19,3 | 23 | 49 | 1,59 | 0 / +21 |
| MLV-N20-L200 | 87,5 | +15,0 | 85,7 | 92,8 | 68,4 | 33,8 | 1,19 | −17,5 | 26 | 60 | 1,35 | 0 / +17 |

(Yüzde; Sharpe ve t birimsiz; Sharpe para piyasasına göre.) Kurala uyan 7 varyant: dört LVOL ve MLV-N10-L200,
MLV-N20-L100, MLV-N20-L200 (MLV-N10-L100'ün fazlası −2,8). Sharpe'ı en yüksek MLV-N10-L200 (1,24) 1. seçim;
farklı aileden en yüksek LVOL-N10-L100 (1,17) 2. seçim. Seçilenlerin reel toplamı: MLV +%95, LVOL +%107.

Gözlemler: momentum bu dönemde BIST'te çalışmadı (havuzun 15–35 puan gerisinde). Kısa vadeli dönüş açıkça zarar
ettirdi (t −2,7 ile −4,3; yüksek ciro yüzünden maliyet de yılda 10–13 puan). Düşük oynaklık seçim döneminin
yıldızıydı; ama 20 varyantlık bir ızgaranın en iyisi şansla da bu kadar iyi görünebilir (uygun varyantların
hiçbirinin t'si 2,1'i geçmiyor).

## 3. Dönem dışı sonuç (Ocak 2025 – 24 Kasım 2026, 23 ay; bir kez koşuldu)

Koşu: betik SHA-256 `baf5cb0a…dec40`, `frozen.json` SHA-256 `4e3d5145…66c37c` (dondurmadakilerle aynı). 24 Kasım
2026, Kasım'ın tam kapsamlı son günü (sonrasında İş Yatırım satırları 616'dan 239'a düşüyor).

| | MLV-N10-L200 | LVOL-N10-L100 | XU100 | Para piyasası |
|---|---|---|---|---|
| Toplam getiri | +%32,7 | +%4,2 | +%11,5 | +%114,7 |
| Yıllık (CAGR) | %16,1 | %2,2 | %5,9 | %49,6 |
| Duyarlılık maliyetiyle CAGR | %14,7 | %1,5 | | |
| Maliyetsiz (brüt) CAGR | %20,3 | %3,8 | | |
| Havuz EW CAGR (aynı likit evren) | −%3,4 | −%6,9 | | |
| Yıllık oynaklık | %29,3 | %25,3 | %28,3 | %1,5 |
| Sharpe (para piyasasına göre) | −0,75 | −1,40 | | |
| En büyük düşüş (aylık) | −%26,4 | −%22,8 | −%25,5 | 0 |
| Aylık ortalama ciro (tek yön) | %33 | %16 | | |
| XU100'ü geçtiği ay | 15/23 (%65) | 9/23 (%39) | | |
| XU100'e göre yıllık ort. fazla | +9,4 puan | −4,4 puan | | |
| t (yaklaşık p, normal) | 0,84 (p 0,40) | −0,40 (p 0,69) | | |
| Bootstrap %90 aralık (yıllık fazla) | −5,6 / +23,8 puan | −15,6 / +7,4 puan | | |
| Reel toplam (TÜFE, Ocak 2025 – Ekim 2026, 22 ay) | −%19,0 | −%40,7 | −%34,4 | +%25,5 |

TÜFE bu 22 ayda toplam +%66,9. XU100 bu dönemde Haziran 2026'da 14 122'ye çıkıp 24 Kasım'da 10 966'ya indi.

**Hüküm.**

- **Para piyasası karşısında: açık kayıp.** İki strateji de faizin yılda 33–47 puan gerisinde, Sharpe negatif.
  Bu, istatistik belirsizliğinin çok ötesinde bir fark.
- **XU100 karşısında: 1. seçim önde ama kanıtsız.** +10,2 puan/yıl CAGR farkı ve ayların %65'inde önde; ama t 0,84
  ve %90 aralık sıfırı içeriyor. Ayrıca XU100 fiyat endeksi, hisse getirileri temettülü; bu, farkın yılda kabaca
  2–4 puanını açıklayabilir. 2. seçim (düşük oynaklık) XU100'ün gerisinde; seçim dönemindeki üstünlüğü taşınmadı.
- **Seçimin bir şey kattığına dair zayıf bir iz.** MLV, kendi likit havuzunun eşit ağırlıklı ortalamasını yılda
  ~19 puan geçti; ama bu da tek bir 23 aylık örnek.
- **Güç düşük.** Aylık fazla getirinin sd'si ~%10; 23 ayda yıllık ortalama fazlanın standart hatası ~±11 puan.
  Gerçek bir 5 puanlık üstünlüğü bu örnekle görmek neredeyse imkânsız; gerçek bir 0 da kolayca +10 görünür.

## 4. Sınırlar

- **Hayatta kalma yanlılığı.** Veritabanındaki 618 şirketin hepsinin son fiyatı 2026'da; borsadan çıkmış tek bir
  şirket yok. 2022'de işlem görüp sonra kotdan çıkanlar evrende hiç yok. Bu, bütün stratejileri iyimser gösterir;
  XU100 bu yanlılıktan muaf.
- **Benchmark asimetrisi.** Hisse serileri temettü düzeltmeli (temettü faktörleri `core.corporate_actions`'ta),
  XU100 (Yahoo) fiyat endeksi. Getiri endeksi (XU100 TR) veritabanında yok.
- **Para piyasası vekili** TCMB bir hafta vadeli repo faizi, günlük `faiz/365` bileşik; gerçek fonlar ücret ve
  stopaj yüzünden birkaç puan daha az verir. Mart–Nisan 2025'te fonlama fiilen %46 gecelik oranından yapıldı;
  burada 18 Nisan'a kadar %42,5 kullanıldı. Para piyasasının üstünlüğü bu düzeltmelerin çok üstünde.
- **Maliyet modeli** reponunki (`event_cost`, 50 000 TL referans sermaye); çok daha büyük bir portföyde piyasa
  etkisi artar. Son ayda tasfiye maliyeti alınmadı (~%0,3).
- **Değer stratejisi denenemedi**: temel veri 74 şirket ve yalnız 2024-12-31 sonrası dönemler.
- **Seçim 20 varyant arasından** yapıldı; seçim dönemi rakamları bu yüzden iyimser. OOS bundan muaf.
- p değerleri normal yaklaşımla; 23–35 gözlemde t dağılımı biraz daha geniş (p biraz daha büyük olurdu).

## 5. Kaynaklar ve yeniden üretim

- TCMB politika faizi (bir hafta vadeli repo, borç verme): tcmb.gov.tr "Merkez Bankası Faiz Oranları → 1 Hafta
  Vadeli Repo", 1 Aralık 2026'da okundu. Değişim tarihleri ve oranlar betikte `POLICY_RATE`.
- TÜFE aylık % değişim (TÜİK): tcmb.gov.tr "Enflasyon Verileri → Tüketici Fiyatları", 1 Aralık 2026'da okundu
  (Ocak 2022 – Ekim 2026). Betikte `CPI_MONTHLY`.
- Fiyatlar: İş Yatırım (canlı veritabanı), XU100: Yahoo. Veritabanına yazılmadı, `core.holdout_runs` okunmadı.

```
cd backend
uv run python scripts/factor_backtest.py export --out DIR
uv run python scripts/factor_backtest.py select --data DIR --out SEL     # yalnız < 2025-01-01 satırları
uv run python scripts/factor_backtest.py oos --data DIR --frozen SEL/frozen.json --out OOS
```

**Sonradan değişiklik (1 Aralık 2026, 23:00).** Seçim mantığı (evren, sinyal, MLV puanı, ay sonu günü) panelin
"Bu ayın 10 hissesi" listesiyle aynı kodu kullansın diye `kaptan.portfolio_model.mlv` ve `.basket` modüllerine
taşındı; betik onları içe aktarıyor. Yeni betik SHA-256 `f2c27366…8d28` (`mlv.py` `bbc3c270…b173`, `basket.py`
`a3dfa009…e853`). Protokol gereği OOS aynı dışa aktarımla yeniden koşuldu: aynı `PYTHONHASHSEED` ile eski ve yeni
betiğin `oos_results.json` çıktısı (özet satırı hariç) bayt bayt aynı; sayılar ve aylık sepetler değişmedi.

Dışa aktarım canlı veritabanının o anki halini alır; geçmiş fiyatlar ya da kurumsal işlemler sonradan
düzeltilirse sayılar küçük ölçüde değişebilir.
