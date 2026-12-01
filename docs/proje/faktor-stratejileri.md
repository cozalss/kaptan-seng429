# Faktör stratejileri: klasik, az işlemli, yalnız alış portföyleri BIST'te para kazandırır mı?

Tarih: 1 Aralık 2026.

<!-- ÖZET: sonuçlar çıktıktan sonra buraya yazılacak -->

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
