# Metin sinyali: bir dil modelinin E3/E4 metin okuması masraf sonrası kazanç bırakıyor mu?

> **Durum (1 Aralık 2026): kullanıcı tarafından iptal edildi.** 2607 metnin 988'i indirildi, 958'i (hepsi E4)
> puanlandı, DeepSeek harcaması ~0,19 USD (peak fiyatla sayıldı). Protokol mühürlenmedi (SHA yazılmadı), analiz çalışmadı.

Tarih: 1 Aralık 2026. Tür ve sayı kuralları E3 (önemli olay) ve E4 (finansal rapor) için kazanç bulamadı
([E5-genis-arama.md](E5-genis-arama.md)). Bu çalışma aynı soruyu açıklamanın **metnini** okuyarak soruyor. Yalnızca
2022–2024 verisi kullanılır; 2025-01-01 ve sonrası tarihli hiçbir olay okunmaz, `core.holdout_runs` okunmaz ve
holdout komutu çalıştırılmaz.

## 1. Protokol (getiriyle tek bir ilişki hesaplanmadan önce yazıldı)

Bu bölüm, metin puanlarıyla getiri arasında tek bir ilişki hesaplanmadan önce yazıldı. Örnek, istem, kurallar ve
karar kuralı `backend/scripts/text_score.py` içinde; dosyanın o anki SHA-256 özeti
`SHA_PLACEHOLDER` (PREREG_TIME İstanbul). Sonradan yapılan her değişiklik "Protokolden sapmalar" başlığında yazılır.

**Örnek (tohum 429, getiriye bakmadan).** E5 aramasının salt okunur dışa aktarımı (`e5_search.py export`) üzerinde,
holdout'un E3/E4 tanımı (`is_type`), fiyatı olan şirket, 2022-01-01 – 2024-12-31 yayın. Her tipte 10 seanslık şirket
kümelemesinin (`kaptan.evidence.study.cluster`) ilk bildirimi alınır (ölçüm de aynı kümelemeyi yapar).

- E3: kümelerin tamamı, **1356** bildirim.
- E4: 5932 küme başından yıl başına **417** rastgele (`random.Random(429)`, 2022: 1807, 2023: 1971, 2024: 2154
  içinden), toplam **1251**.
- Toplam 2607 metin. Metinler arşiv CLI'ının `--text-ids` seçeneğiyle (aynı KAP istemcisi, 3 s aralık, WAF
  beklemesi, tek akış) canlı veritabanına yazıldı; veritabanına başka bir şey yazılmadı.

**Okuma.** DeepSeek (`config/models.yaml`'daki `deepseek-flash`, düşünme kapalı, sıcaklık 0, JSON modu, en çok 120
çıktı belirteci). Model yalnızca metni görür: fiyat, getiri ya da yayından sonraki bir tarih görmez. Metin en
bilgilendirici ~1500 karaktere indirilir: E3'te kapanış kalıp cümlelerinden önceki gövde; E4'te başlık (şirket,
dönem, konsolide/solo, denetim sonucu) ve kâr veya zarar tablosunun ana satırları (hasılat, brüt kâr, esas faaliyet
kârı, vergi öncesi kâr, dönem kârı, ana ortaklık payı; sütunlar cari dönem ve geçen yılın aynı dönemi). Çıktı:
`d` yön −2..+2 (hissedar için haberin sürprizi), `m` önem 0..3, `s` beklentiye göre sürpriz (−2..+2 ya da boş),
`np` [bu dönem, geçen yıl aynı dönem] net kâr (yalnızca E4, metinde varsa), tek satır Türkçe özet. Sonuçlar
bildirim numarasıyla önbelleğe yazılır. Ayrı bir bütçe sayacı vardır (canlı sistemin günlük sınırlarına ve Redis
sayaçlarına dokunulmaz); tavan **1,00 USD**, harcama en pahalı (peak) fiyatla sayılır.

Puanlar getiriye bakmadan dağılım olarak incelendi; `s` alanı E4'te neredeyse her zaman boş kaldığı için kurala
konmadı (kural seçiminde getiri görülmedi).

**Kurallar (5 kural × 2 ufuk = 10 varyant, hepsi sayıldı).**

| Kimlik | Tip | Kural | Ufuk |
|---|---|---|---|
| T01 | E4 | yön = +2 | 5, 20 |
| T02 | E4 | yön ≤ −1 (kötü haber; kaçınma tarafı) | 5, 20 |
| T03 | E4 | modelin okuduğu net kâr > 0 ve geçen yılın aynı döneminden büyük | 5, 20 |
| T04 | E3 | önem ≥ 2 ve yön ≥ +1 | 5, 20 |
| T05 | E3 | önem = 3 ve yön ≥ +1 | 5, 20 |

**Ölçü.** E5 aramasının kodu, değişmeden (`e5_search.measure`): `kaptan.evidence.study.study`,
`car_model = "beta_only"` (piyasaya, XU100'e karşı anormal getiri; para piyasasına karşı değil), 10 seanslık
kümeleme, giriş seansı açılışı, `event_cost` ile `CAR_net = CAR − gidiş-dönüş masraf` (baz ve duyarlılık),
Kolari–Pynnönen düzeltmeli BMP t (tohum 429).

**Dönemler.** Keşif: 2022-01 – 2023-12 yayınlar, `as_of = 2024-01-01`. Doğrulama: 2024, `as_of = 2025-01-01`,
yeniden ayar yok.

**Uzun kapısı (keşif).** `n ≥ 30`, baz ortalama `CAR_net > 0`, baz `t ≥ 2,0`, duyarlılık ortalaması > 0, iki yanlı
p'nin **10 varyantın tamamı** üzerinden Benjamini–Hochberg q'su ≤ 0,05 (`e5_search.judge`).
**Doğrulama (2024).** Aynı işaret: baz ortalama `CAR_net > 0`, `t ≥ 2,0`, `n ≥ 10`.
**Kaçınma (yalnızca rapor).** Brüt CAR ile keşifte `n ≥ 30`, ortalama < 0, `t ≤ −2,0`, BH q ≤ 0,05; 2024'te ortalama
< 0, `t ≤ −2,0`, `n ≥ 10`.

**Kapsam şartı.** Analiz, örneğin en az %95'i puanlanmadan çalışmaz (`analyze --min-cover 0.95`) ve bir kez çalışır.

## 2. Sonuçlar

(Analizden sonra eklenecek.)

## 3. Protokolden sapmalar

(Yok.)
