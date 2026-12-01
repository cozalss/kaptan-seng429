# E5 keşfi: başka bir bildirim türünde masraf sonrası kazanç var mı?

Tarih: 1 Aralık 2026. İlk tarama kodu değiştirmedi; plasebo kararı holdout'un CAR yöntemini değiştirdi (aşağıda).

## Kısa sonuç

**Aday yok.** 31 bildirim türünü iki ufukta (5 ve 20 seans) denedim; 62 testin hiçbiri ilk aşamayı (2022–2023
keşif dönemi) bile geçmedi. Evren kısıtlı (R03) örnekte de, kısıtsız örnekte de geçen yok. Bu yüzden E5/E6 ön kaydı
yapılmadı. Tek seferlik holdout koşusu yalnızca E1–E4'ü, şimdiki dondurulmuş kodla ölçecek.

Holdout dönemine (2025-01-01 → 2026-10-31) ait hiçbir getiri, fiyat ya da sonuç okunmadı. Ayrıntısı aşağıda.

**Yöntem değişti (aynı gün, holdout'tan önce):** 2025 öncesi plasebo testi, şimdiki piyasa modelinin hiçbir şey
olmayan yerde 20 seansta −%3,2'ye varan CAR gösterdiğini ortaya koydu. Önceden yazılmış kurala göre holdout koşusu
artık **yalnız β (α = 0)** yöntemini kullanıyor (`rules-v1.1-prereg`). Bu yöntemle 31 türlük tarama yeniden yapıldı ve
yine aday çıkmadı. Ayrıntı "Yöntem kararı" bölümünde. Aşağıdaki tür tabloları ilk taramanın, yani tam piyasa
modelinin sayıları.

## Kural, sonuçlara bakmadan önce yazıldı

Türlerin listesi ve karar kuralı, tek bir getiri hesaplanmadan önce bir dosyaya yazıldı ve dosyanın parmak izi
alındı: `kinds.py`, SHA-256 `d0e8d7db7d2018897a446f26feb0004f399e033f0529ad2c45f2db269e50ffb3`,
1 Aralık 2026 12:38 (İstanbul). Sonuçlar ondan sonra hesaplandı ve liste sonradan değişmedi.

- **Dönemler:** keşif = 2022-01-01 ile 2023-12-31 arasında yayımlanan bildirimler; doğrulama = 2024 yılında
  yayımlananlar. Getiri penceresi 2025-01-01 00:00'dan (holdout başlangıcı) önce kapanmış olmalı. Aralık 2024 sonunda
  penceresi açık kalan bildirimler bu yüzden düştü.
- **Yöntem:** `kaptan.evalreports.holdout` ile aynı, yeni bir yöntem yok. XU100'e karşı piyasa modeli, tahmin
  penceresi [−250, −30] seans, giriş seansında açılıştan kapanışa getiri, aynı şirketin 10 seans içindeki
  bildirimleri tek olay. `CAR_net = CAR − round_trip_used`: baz senaryo tarafta %0,05, duyarlılık senaryosu tarafta
  %0,20. BMP–KP t, `T_MIN = 2,0`, `N_MIN = 30`. Kodlar doğrudan holdout modülünden çağrıldı: `study`, `event_cost`,
  `type_report`, `mean_pairwise_corr`, `residual_series`, `_bars`, `adv20`.
- **Ufuk:** her tür hem CAR[1,5] hem CAR[1,20] ile ölçüldü. Bunlar E1–E4'ün birincil pencereleri. Bir türe önceden
  tek ufuk seçmek için bir gerekçe yoktu; iki ufkun ikisi de test ailesine sayıldı.
- **Evren:** canlı sistemdeki R03 kullanıldı: giriş seansının `core.universe_daily` evreni. Kısıtsız sayılar da
  yanında verildi.
- **Aday şartı:** R03 örneğinde **iki dönemde de** baz senaryoda `ortalama CAR_net > 0`, `t ≥ 2,0` ve `n ≥ 30`;
  iki dönemde de duyarlılık senaryosunda `ortalama CAR_net > 0`; doğrulama dönemi t'sinin Holm düzeltmeli p'si,
  **denenen her şey üzerinden** (31 tür × 2 ufuk = 62 test) `≤ 0,05`. En çok 2 aday seçilecekti.

## Veri ve mühür

- Ağır iş canlı veritabanında yapılmadı. Geliştirme sunucusunda geçici bir kopya (`kaptan_e5`) açıldı. Bu kopyaya
  yalnızca 2025 öncesi satırlar taşındı: `published_at < 2025-01-01` bildirimler, `d < 2025-01-01` fiyatlar, 2025
  öncesi kurumsal işlemler, piyasa değişiklikleri ve tedbirler. Takvim, şirket ve kod tabloları da taşındı. Kopyada
  2025 veya sonrasına ait tek satır yoktu, yani holdout fiziksel olarak okunamazdı. İş bitince kopya silindi.
- Koddaki tuzak kontrolleri (tripwire): kopyanın en geç bildirimi ve fiyatı 2025'ten önce mi; her fiyat serisinde 2025
  veya sonrası tarih var mı; her olay 2025'ten önce mi; her getiri penceresinin son seansı 2025'ten önce mi. Hiçbiri
  tetiklenmedi.
- `core.holdout_runs` okunmadı ve yazılmadı. KAP'a hiç istek atılmadı. Canlı yığına ve `kaptan-history-2`'ye
  dokunulmadı.
- Fiyat düzeltmesi kontrol edildi. 2021–2024 arasında düzeltilmiş kapanışta günlük ±%25'i aşan sıçrama yalnızca 6
  tane; bedelsiz ve bölünmeler düzeltilmiş. Bedelsizdeki düşüş bu yüzden veri hatası değil.

### Fiyat kapsamı

Arşivin fiyat adımı, 2025 öncesinde 562 şirketin İş Yatırım fiyatını zaten almış (2024'te işlem gören payların
neredeyse tamamı). Bu yüzden yeni fiyat çekilmedi. Aşağıdaki tablodaki "Fiyat kaps." sütunu, bildirimlerin kaçında
şirketin fiyat serisi olduğunu gösterir. Pay ile ilgili türlerde bu oran %91–100. Düşük kalan birkaç türde eksik
olanlar pay değil. K06 kredi derecelendirmesinde (%74) fiyatı olmayanlar, payı borsada işlem görmeyen finansman ve
faktoring şirketleri ile bankalar. K19 pay alım teklifinde (%59) ve K30 toptan alış satışta (%77) ise bildirimin ilk
kodu çoğu zaman hedef şirket değil, işleme aracılık eden aracı kurum (AKM, GRM, OYA, BLS, YKR gibi). Bu iki türün
mekanik tanımı bu yüzden zaten zayıf.

### R03 evreni geriye doğru nasıl kuruldu

`core.universe_daily` canlıda yalnızca Kasım 2026'dan beri dolu. 2022-01-03 ile 2024-12-31 arasındaki her seans
için canlı sistemin kendi fonksiyonu (`kaptan.reference.universe.run_universe`) kopya veritabanında çalıştırıldı.
Her gün 435–562 pay aday oldu. Evrene girenlerin günlük ortalaması 2022'de 45, 2023'te 90, 2024'te 114.
2022'deki evren küçük, çünkü U2 (50 milyon TL) ve U4 (1,5 milyar TL) eşikleri nominal TL; o yılın TL tutarları daha
küçüktü. Yani R03 örneği 2022'de dar, keşif dönemindeki n'ler biraz da bu yüzden düşük. Fiyat verisindeki bir boşluk
yüzünden iki günde (2024-04-18 ve 2024-09-05) evren boş çıktı; bu iki günde girişi olan olaylar R03 örneğine
giremedi. Bunlardan başka iki sınır daha var. U1 (pazar) için 2024-08 öncesinde pazar değişikliği kaydı yok; kod bu durumda şirketin bugünkü
profil pazarını kullanıyor, canlı sistem de öyle yapıyor. U7 (tedbir) için tedbir kayıtları 2025-10'dan başlıyor;
2025 öncesinde bu kural hiçbir payı elemedi.

## Denenen türler ve tanımları

Hepsi bildirim anında bilinen bilgiyle, LLM'siz kurulur: KAP konusu (`subject`), bildirim sınıfı, KAP özet satırı,
konu haritası yolu ve E1/E2'nin deterministik tablo okuyucusu (`parsed`). İptal (`CANC`) bildirimleri hiçbir türe
girmez. Düzeltme (`CORR`) bildirimleri yalnızca K24'e girer. Gürültü satırları yalnızca K22'ye (devre kesici) girer.

| Kod | Tanım |
|---|---|
| K01 | Konu "Sermaye Artırımı - Azaltımı İşlemlerine İlişkin Bildirim" ve özette "bedelsiz" |
| K02 | K01 ve özette "yönetim kurulu" (bedelsiz kararı) |
| K03 | K01 ve özette "SPK" ile "onay" |
| K04 | Aynı konu ve özette "bedelli" ya da "rüçhan" |
| K05 | Konu "Kar Payı Dağıtım İşlemlerine İlişkin Bildirim" |
| K06 | Konu "Kredi Derecelendirmesi" |
| K07 | Konu "Finansal Duran Varlık Edinimi" |
| K08 | Konu "Maddi Duran Varlık Alımı" |
| K09 | Konu "Birleşme İşlemlerine İlişkin Bildirim" |
| K10 | Konu "Bölünme İşlemlerine İlişkin Bildirim" |
| K11 | Konu "Payların Geri Alınmasına İlişkin Bildirim" ama işlem tablosu yok (`parsed.status ≠ ok`): program veya karar, gerçekleşen alım değil |
| K12 | Konu "Geri Alınan Payların Elden Çıkarılması" |
| K13 | Konu "Pay Alım Satım Bildirimi", sınıf DKB (MKK iletimi, yön bilinmiyor; E2 dışı) |
| K14 | Konu "Pay Alım Satım Bildirimi", sınıf ODA, tablo net satış diyor (E2 dışı) |
| K15 | Konu "Olağan Dışı Fiyat ve Miktar Hareketleri" |
| K16 | Konu "Haber ve Söylentilere İlişkin Açıklama" |
| K17 | Konu "Geleceğe Dönük Değerlendirmeler" |
| K18 | Konu "İlişkili Taraf İşlemleri" |
| K19 | Konu "Pay Alım Teklifi Yoluyla Pay Toplanmasına İlişkin Bildirim" |
| K20 | Konu "Ortaklık Aleyhine Dava Açılması veya Davaya İlişkin Gelişmeler" |
| K21 | Konu "Faaliyetlerin Kısmen veya Tamamen Durdurulması ya da İmkansız Hale Gelmesi" |
| K22 | Konu "Pay Bazında Devre Kesici Bildirimi" |
| K23 | Konu "Finansal Tablo ve-veya Dipnot Değişikliği" |
| K24 | Özel durum açıklaması sınıfında (ODA) düzeltme bildirimi (`reason = CORR`) |
| K25 | Konu "Kayıtlı Sermaye Tavanı İşlemlerine İlişkin Bildirim" |
| K26 | Konu "Finansal Duran Varlık Satışı" |
| K27 | Konu "Maddi Duran Varlık Satımı" |
| K28 | Konu "Endeks Şirketlerinde Değişiklik" |
| K29 | Konu haritasında `avoid:spk_tedbir` (SPK tedbir kararı) |
| K30 | Konu "Toptan Alış Satış İşlemi Bildirimi" |
| K31 | Konu "Özel Durum Açıklaması (Genel)", sınıf ODA (genel karşılaştırma tabanı) |

"SPK onayı" için ayrı bir KAP konusu yok. Pay ihraçlarındaki SPK onayı K03'te, bedelli tarafı K04'te. "İzahname (SPK
Tarafından Onaylanan)" konusu büyük ölçüde borçlanma aracı ve halka arz belgesi olduğu için ayrı tür yapılmadı.

## Sonuçlar: R03 evreni (karar bu tabloya göre)

H = ufuk (seans). "net %" = ortalama CAR_net, yüzde. t = BMP–KP t (baz senaryo). Holm p = doğrulama döneminin, 62
testlik ailede Holm düzeltmeli p'si. "Bildirim" = 2022–2024 arası ham bildirim sayısı; n = kümelemeden ve fiyat
kontrolünden sonra kalan bağımsız olay sayısı.

| Kod | Tür | H | Bildirim | Fiyat kaps. | Keşif n | Keşif net % | Keşif t | Doğr. n | Doğr. net % | Doğr. t | Doğr. duyarlılık net % | Holm p | Sonuç |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| K01 | Bedelsiz sermaye artırımı (her bildirim) | 5 | 1106 | %98 | 59 | -4,69 | -1,42 | 82 | -3,79 | -1,52 | -4,09 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K01 | Bedelsiz sermaye artırımı (her bildirim) | 20 | 1106 | %98 | 58 | -8,64 | -1,15 | 74 | -6,63 | -1,17 | -6,93 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K02 | Bedelsiz – yönetim kurulu kararı | 5 | 149 | %98 | 18 | -4,46 | -1,90 | 23 | -5,98 | -2,00 | -6,29 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K02 | Bedelsiz – yönetim kurulu kararı | 20 | 149 | %98 | 18 | -7,30 | -1,82 | 23 | -10,86 | -2,12 | -11,16 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K03 | Bedelsiz – SPK onayı | 5 | 159 | %99 | 11 | -3,84 | -0,73 | 20 | -3,04 | -1,56 | -3,34 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K03 | Bedelsiz – SPK onayı | 20 | 159 | %99 | 10 | -12,37 | -1,26 | 15 | -6,30 | -2,46 | -6,60 | 0,801 | geçmedi (keşif, doğrulama, Holm) |
| K04 | Bedelli sermaye artırımı / rüçhan | 5 | 417 | %95 | 17 | -4,30 | -1,04 | 21 | -1,92 | -0,33 | -2,21 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K04 | Bedelli sermaye artırımı / rüçhan | 20 | 417 | %95 | 14 | +1,62 | 0,23 | 18 | -3,94 | -0,36 | -4,22 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K05 | Kâr payı dağıtım bildirimi | 5 | 3446 | %98 | 227 | -2,71 | -1,44 | 243 | -3,15 | -1,77 | -3,45 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K05 | Kâr payı dağıtım bildirimi | 20 | 3446 | %98 | 224 | -4,46 | -1,21 | 242 | -6,31 | -1,58 | -6,61 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K06 | Kredi derecelendirmesi | 5 | 2044 | %74 | 181 | -1,63 | -1,06 | 133 | -1,20 | -1,26 | -1,50 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K06 | Kredi derecelendirmesi | 20 | 2044 | %74 | 174 | -2,53 | -0,81 | 127 | -1,42 | -0,50 | -1,72 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K07 | Finansal duran varlık edinimi | 5 | 750 | %97 | 92 | -1,09 | -0,52 | 86 | -1,76 | -1,30 | -2,06 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K07 | Finansal duran varlık edinimi | 20 | 750 | %97 | 88 | -3,86 | -0,94 | 81 | -4,59 | -1,53 | -4,89 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K08 | Maddi duran varlık alımı | 5 | 276 | %99 | 18 | -3,25 | -1,14 | 13 | +1,46 | 0,66 | +1,14 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K08 | Maddi duran varlık alımı | 20 | 276 | %99 | 18 | -4,06 | -0,43 | 11 | -2,15 | -0,36 | -2,47 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K09 | Birleşme işlemleri | 5 | 334 | %98 | 41 | -1,56 | -0,84 | 31 | -1,28 | -0,63 | -1,59 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K09 | Birleşme işlemleri | 20 | 334 | %98 | 39 | -1,57 | -0,13 | 28 | -4,09 | -0,90 | -4,40 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K10 | Bölünme işlemleri | 5 | 85 | %100 | 10 | -3,16 | -0,89 | 5 | +0,61 | 0,30 | +0,34 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K10 | Bölünme işlemleri | 20 | 85 | %100 | 10 | +0,30 | -0,22 | 4 | -4,35 | -0,41 | -4,63 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K11 | Geri alım bildirimi, işlem tablosu yok (program/karar) | 5 | 208 | %99 | 19 | +3,47 | 1,31 | 13 | -4,96 | -1,65 | -5,26 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K11 | Geri alım bildirimi, işlem tablosu yok (program/karar) | 20 | 208 | %99 | 17 | +2,58 | 0,99 | 12 | -19,10 | -1,65 | -19,40 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K12 | Geri alınan payların elden çıkarılması | 5 | 149 | %100 | 24 | -1,86 | -0,83 | 11 | -2,71 | -0,32 | -3,01 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K12 | Geri alınan payların elden çıkarılması | 20 | 149 | %100 | 24 | -4,73 | -1,40 | 11 | +0,51 | 0,14 | +0,21 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K13 | Pay alım satım bildirimi – MKK iletimi (yön bilinmiyor) | 5 | 3878 | %91 | 221 | -1,72 | -0,75 | 118 | -2,36 | -1,00 | -2,65 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K13 | Pay alım satım bildirimi – MKK iletimi (yön bilinmiyor) | 20 | 3878 | %91 | 206 | -2,20 | -0,27 | 110 | -2,67 | -0,47 | -2,97 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K14 | Pay alım satım bildirimi – net satış | 5 | 366 | %100 | 31 | -4,73 | -0,71 | 12 | -2,92 | -0,94 | -3,22 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K14 | Pay alım satım bildirimi – net satış | 20 | 366 | %100 | 30 | -9,14 | -0,49 | 11 | -15,70 | -3,19 | -16,00 | 0,087 | geçmedi (keşif, doğrulama, Holm) |
| K15 | Olağan dışı fiyat ve miktar hareketleri | 5 | 878 | %98 | 51 | -0,62 | -0,08 | 20 | -4,54 | -0,89 | -4,84 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K15 | Olağan dışı fiyat ve miktar hareketleri | 20 | 878 | %98 | 49 | -0,60 | -0,00 | 17 | -16,29 | -1,02 | -16,59 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K16 | Haber ve söylentilere ilişkin açıklama | 5 | 197 | %98 | 23 | -4,06 | -1,79 | 24 | -0,41 | -0,13 | -0,71 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K16 | Haber ve söylentilere ilişkin açıklama | 20 | 197 | %98 | 22 | -0,77 | -0,11 | 21 | -0,72 | -0,09 | -1,02 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K17 | Geleceğe dönük değerlendirmeler | 5 | 307 | %98 | 58 | -1,37 | -0,64 | 37 | -2,84 | -1,65 | -3,15 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K17 | Geleceğe dönük değerlendirmeler | 20 | 307 | %98 | 56 | -1,38 | -0,19 | 35 | -3,49 | -1,43 | -3,80 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K18 | İlişkili taraf işlemleri | 5 | 568 | %100 | 55 | -1,23 | -0,69 | 42 | -3,46 | -2,03 | -3,77 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K18 | İlişkili taraf işlemleri | 20 | 568 | %100 | 54 | -1,55 | -0,18 | 40 | -7,85 | -2,73 | -8,16 | 0,378 | geçmedi (keşif, doğrulama, Holm) |
| K19 | Pay alım teklifi | 5 | 276 | %59 | 1 | +6,81 | – | 0 | – | – | – | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K19 | Pay alım teklifi | 20 | 276 | %59 | 1 | -1,68 | – | 0 | – | – | – | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K20 | Ortaklık aleyhine dava | 5 | 183 | %95 | 24 | -2,04 | -0,49 | 10 | -2,05 | -0,65 | -2,35 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K20 | Ortaklık aleyhine dava | 20 | 183 | %95 | 22 | -4,16 | -0,50 | 9 | +3,20 | 0,45 | +2,90 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K21 | Faaliyetlerin durdurulması | 5 | 150 | %100 | 14 | -4,12 | -0,89 | 12 | -1,30 | -0,26 | -1,60 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K21 | Faaliyetlerin durdurulması | 20 | 150 | %100 | 14 | -6,45 | -0,74 | 11 | +4,02 | 0,37 | +3,71 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K22 | Pay bazında devre kesici | 5 | 43307 | %94 | 1571 | -2,06 | -0,96 | 887 | -3,15 | -1,30 | -3,45 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K22 | Pay bazında devre kesici | 20 | 43307 | %94 | 1496 | -3,03 | -0,66 | 850 | -6,19 | -1,20 | -6,50 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K23 | Finansal tablo / dipnot değişikliği | 5 | 290 | %92 | 12 | -1,81 | -0,18 | 17 | -1,24 | -0,73 | -1,54 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K23 | Finansal tablo / dipnot değişikliği | 20 | 290 | %92 | 12 | -2,97 | -0,26 | 15 | -6,03 | -0,67 | -6,33 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K24 | Özel durum açıklaması düzeltmesi (CORR) | 5 | 205 | %97 | 28 | -0,32 | -0,24 | 14 | -4,46 | -2,59 | -4,76 | 0,556 | geçmedi (keşif, doğrulama, Holm) |
| K24 | Özel durum açıklaması düzeltmesi (CORR) | 20 | 205 | %97 | 28 | -0,07 | 0,13 | 13 | -7,19 | -1,87 | -7,49 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K25 | Kayıtlı sermaye tavanı işlemleri | 5 | 1438 | %98 | 63 | -2,77 | -1,24 | 91 | -2,72 | -0,96 | -3,02 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K25 | Kayıtlı sermaye tavanı işlemleri | 20 | 1438 | %98 | 62 | -6,16 | -1,19 | 88 | -4,59 | -0,73 | -4,90 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K26 | Finansal duran varlık satışı | 5 | 226 | %99 | 29 | -0,94 | -0,32 | 26 | -2,07 | -0,97 | -2,37 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K26 | Finansal duran varlık satışı | 20 | 226 | %99 | 26 | -2,23 | -0,17 | 24 | -3,69 | -0,60 | -4,00 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K27 | Maddi duran varlık satımı | 5 | 214 | %85 | 15 | -3,26 | -0,81 | 10 | -2,23 | -0,81 | -2,55 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K27 | Maddi duran varlık satımı | 20 | 214 | %85 | 15 | +1,66 | 0,37 | 10 | -2,72 | -0,47 | -3,03 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K28 | Endeks şirketlerinde değişiklik | 5 | 223 | %95 | 8 | -3,39 | -1,87 | 2 | -3,91 | -1,79 | -4,23 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K28 | Endeks şirketlerinde değişiklik | 20 | 223 | %95 | 7 | -11,92 | -1,82 | 2 | -3,26 | -0,18 | -3,58 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K29 | SPK tedbir kararı | 5 | 76 | %95 | 3 | -4,32 | -1,19 | 1 | -0,57 | – | -0,88 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K29 | SPK tedbir kararı | 20 | 76 | %95 | 3 | -12,45 | -17,84 | 1 | +0,29 | – | -0,03 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K30 | Toptan alış satış işlemi bildirimi | 5 | 119 | %76 | 6 | +1,35 | 0,22 | 2 | -6,74 | -2,79 | -7,05 | 0,321 | geçmedi (keşif, doğrulama, Holm) |
| K30 | Toptan alış satış işlemi bildirimi | 20 | 119 | %76 | 6 | +1,38 | 0,10 | 2 | -10,46 | -3,29 | -10,77 | 0,062 | geçmedi (keşif, doğrulama, Holm) |
| K31 | Özel durum açıklaması (genel) | 5 | 22902 | %94 | 1056 | -1,64 | -0,91 | 911 | -1,79 | -1,02 | -2,09 | 1,000 | geçmedi (keşif, doğrulama, Holm) |
| K31 | Özel durum açıklaması (genel) | 20 | 22902 | %94 | 1015 | -2,63 | -0,68 | 852 | -3,78 | -0,87 | -4,08 | 1,000 | geçmedi (keşif, doğrulama, Holm) |

62 testin hiçbiri keşif döneminde baz şartı sağlamadı. En küçük Holm p 0,062 (K30, 20 seans) ve onun ortalaması da
eksi yönde. Holm p'si küçük olan birkaç test (K14, K30, K18) güçlü *negatif* sonuçlar. Geçme şartı
`ortalama CAR_net > 0` olduğu için bunlar şartı sağlamıyor; arama yalnızca alış yönlü kazancı arıyordu.

## Kısıtsız örnek (evren filtresi yok, yalnızca bilgi için)

Kural R03 örneğine göre işledi. Evren filtresi kaldırıldığında da tablo değişmiyor: keşif döneminde baz şartı
sağlayan tek test yok. Doğrulama döneminde de yok.

| Kod | H | Keşif n | Keşif net % | Keşif t | Doğr. n | Doğr. net % | Doğr. t |
|---|---|---|---|---|---|---|---|
| K01 | 5 | 326 | -3,09 | -0,89 | 270 | -3,60 | -1,37 |
| K01 | 20 | 320 | -3,79 | -0,42 | 245 | -6,28 | -1,02 |
| K02 | 5 | 66 | -4,24 | -1,67 | 67 | -5,20 | -1,64 |
| K02 | 20 | 66 | -5,58 | -0,82 | 65 | -9,03 | -1,25 |
| K03 | 5 | 69 | -0,97 | -0,26 | 64 | -2,63 | -0,97 |
| K03 | 20 | 67 | -6,87 | -0,77 | 56 | -8,10 | -1,47 |
| K04 | 5 | 150 | -2,77 | -0,56 | 93 | -2,27 | -0,75 |
| K04 | 20 | 145 | +1,46 | 0,17 | 85 | -3,39 | -0,43 |
| K05 | 5 | 1908 | -1,66 | -0,51 | 1110 | -2,43 | -1,06 |
| K05 | 20 | 1898 | -1,23 | -0,09 | 1096 | -4,76 | -0,82 |
| K06 | 5 | 552 | -1,08 | -0,58 | 364 | -1,11 | -0,62 |
| K06 | 20 | 532 | +0,24 | 0,14 | 343 | -2,62 | -0,57 |
| K07 | 5 | 372 | -0,90 | -0,32 | 208 | -0,96 | -0,61 |
| K07 | 20 | 351 | -0,60 | -0,13 | 192 | -3,09 | -0,89 |
| K08 | 5 | 166 | -1,35 | -0,24 | 60 | -1,69 | -0,72 |
| K08 | 20 | 161 | +0,42 | 0,20 | 56 | -4,44 | -0,86 |
| K09 | 5 | 97 | -1,35 | -0,63 | 61 | -2,78 | -0,87 |
| K09 | 20 | 92 | +0,63 | 0,34 | 56 | -8,50 | -1,46 |
| K10 | 5 | 35 | -0,53 | -0,25 | 7 | -3,67 | -0,56 |
| K10 | 20 | 33 | +1,44 | 0,13 | 6 | -5,14 | -0,38 |
| K11 | 5 | 123 | +0,42 | 0,22 | 62 | -1,24 | -0,51 |
| K11 | 20 | 119 | +0,98 | 0,26 | 54 | -4,29 | -0,67 |
| K12 | 5 | 74 | -1,62 | -0,53 | 38 | -2,81 | -0,63 |
| K12 | 20 | 71 | +1,41 | 0,37 | 36 | -0,78 | -0,07 |
| K13 | 5 | 1003 | -0,71 | -0,19 | 395 | -1,76 | -0,58 |
| K13 | 20 | 956 | +0,36 | 0,22 | 362 | -2,76 | -0,33 |
| K14 | 5 | 171 | -0,81 | -0,40 | 58 | -3,13 | -1,01 |
| K14 | 20 | 168 | -0,15 | 0,00 | 56 | -7,31 | -1,21 |
| K15 | 5 | 658 | -0,75 | -0,10 | 179 | -1,81 | -0,42 |
| K15 | 20 | 644 | -0,24 | 0,11 | 163 | -3,84 | -0,39 |
| K16 | 5 | 118 | -1,71 | -0,86 | 59 | -1,28 | -0,28 |
| K16 | 20 | 113 | +0,31 | 0,04 | 56 | -2,02 | -0,14 |
| K17 | 5 | 193 | -1,30 | -0,68 | 99 | -2,75 | -1,67 |
| K17 | 20 | 190 | +0,16 | 0,15 | 96 | -3,09 | -0,87 |
| K18 | 5 | 352 | -1,33 | -0,48 | 169 | -2,55 | -1,10 |
| K18 | 20 | 346 | -0,15 | 0,08 | 165 | -4,62 | -1,02 |
| K19 | 5 | 8 | +2,57 | 0,71 | 7 | +0,19 | 0,03 |
| K19 | 20 | 8 | -4,59 | -0,80 | 7 | +2,36 | 0,33 |
| K20 | 5 | 93 | -1,54 | -0,61 | 48 | -2,52 | -0,99 |
| K20 | 20 | 90 | -1,48 | -0,36 | 43 | +0,34 | 0,08 |
| K21 | 5 | 95 | +0,14 | 0,14 | 40 | -0,62 | -0,11 |
| K21 | 20 | 91 | -0,36 | 0,03 | 37 | +1,12 | 0,17 |
| K22 | 5 | 9855 | -1,35 | -0,45 | 4700 | -2,29 | -0,88 |
| K22 | 20 | 9435 | -0,71 | -0,03 | 4524 | -4,32 | -0,69 |
| K23 | 5 | 140 | -1,54 | -0,21 | 114 | -3,62 | -1,68 |
| K23 | 20 | 140 | +1,31 | 0,41 | 111 | -4,96 | -0,88 |
| K24 | 5 | 126 | -0,13 | -0,10 | 37 | -2,51 | -0,97 |
| K24 | 20 | 124 | +0,81 | 0,22 | 35 | -4,26 | -0,68 |
| K25 | 5 | 503 | -1,29 | -0,46 | 368 | -2,86 | -1,17 |
| K25 | 20 | 493 | -2,54 | -0,39 | 355 | -4,66 | -0,71 |
| K26 | 5 | 117 | -0,49 | -0,14 | 65 | -2,78 | -1,10 |
| K26 | 20 | 113 | -0,29 | 0,10 | 60 | -4,53 | -0,73 |
| K27 | 5 | 96 | -0,36 | -0,11 | 45 | -2,17 | -0,73 |
| K27 | 20 | 96 | -0,92 | -0,04 | 45 | -2,40 | -0,13 |
| K28 | 5 | 118 | +9,39 | -0,58 | 36 | +8,35 | -0,78 |
| K28 | 20 | 114 | +16,83 | -0,02 | 34 | +4,69 | -1,34 |
| K29 | 5 | 54 | -5,10 | -1,04 | 15 | -5,86 | -1,88 |
| K29 | 20 | 52 | -0,10 | 0,00 | 15 | -1,07 | 0,02 |
| K30 | 5 | 24 | +1,31 | 0,10 | 24 | -3,09 | -0,56 |
| K30 | 20 | 23 | +0,83 | 0,03 | 22 | -1,82 | -0,19 |
| K31 | 5 | 6072 | -0,92 | -0,37 | 3591 | -1,55 | -0,72 |
| K31 | 20 | 5885 | -0,13 | 0,01 | 3382 | -2,99 | -0,52 |
| E1 | 20 | 682 | +1,22 | 0,38 | 322 | -1,21 | -0,10 |
| E2 | 20 | 91 | +9,24 | 0,64 | 41 | -0,57 | 0,02 |
| E3 | 5 | 795 | -1,56 | -0,53 | 517 | -2,27 | -0,70 |
| E4 | 5 | 3753 | -1,95 | -0,67 | 2148 | -2,68 | -1,00 |

## Karşılaştırma için: aynı hesapla E1–E4 (R03, birincil ufuk)

Bu satırlar karar ailesine girmedi, yalnızca ölçeği görmek için. E1–E4 burada yalnızca konu haritasıyla tanımlandı;
holdout değerlendiricisi E3/E4 için ayrıca sınıflandırıcının kayıtlı cevabını da sayıyor. "brüt %" = ortalama CAR
(masraf öncesi).

| Tip | H | Bildirim | Keşif n | Keşif brüt % | Keşif net % | Keşif t | Doğr. n | Doğr. brüt % | Doğr. net % | Doğr. t |
|---|---|---|---|---|---|---|---|---|---|---|
| E1 | 20 | 4752 | 160 | +0,87 | +0,05 | 0,23 | 109 | -2,66 | -3,44 | -0,51 |
| E2 | 20 | 386 | 8 | -1,78 | -2,72 | -0,24 | 7 | -9,80 | -10,65 | -1,22 |
| E3 | 5 | 2532 | 148 | -1,11 | -2,13 | -0,55 | 201 | -1,52 | -2,41 | -0,59 |
| E4 | 5 | 7543 | 504 | -1,46 | -2,37 | -1,11 | 439 | -1,77 | -2,61 | -1,31 |

2022–2024 geliştirme verisinde, R03 evreninde E1–E4'ün de hiçbiri bu şartları sağlamıyor.

## Yöntem kararı: plasebo testi (1 Aralık 2026)

Neredeyse her türün *brüt* ortalaması eksi çıktı, genel karşılaştırma tabanları da dahil. Bu, ölçünün kendisinin
kayık olabileceğini düşündürdü. Tek seferlik holdout'u kayık bir ölçüyle harcamamak için, holdout'tan önce ve
yalnızca 2025 öncesi veriyle bir plasebo testi yapıldı. Mühürlü kopya ve tuzak kontrolleri E5 taramasındakiyle aynı.
Holdout dönemine ait hiçbir satır okunmadı.

**Kural, hesaptan önce yazıldı** (`placebo_rule.md`, SHA-256
`22cd76ffe767a57fd205efd6a58703071d9410323a54cb4234c6611c4dbde4d6`, 1 Aralık 2026 12:53 İstanbul):

- Denenen yöntemler: **M1** şimdiki piyasa modeli (α̂ + β̂); **M2** piyasa düzeltmeli (α = 0, β = 1, yani hisse −
  XU100); **M3** yalnız β (β̂ aynı pencereden ve aynı kurallarla tahmin edilir, α = 0).
- Büyüklük ya da evren eşleştirmeli bir endeks (M4) denenmedi. Holdout'ta kullanılabilmesi için 2025–2026'nın
  point-in-time evreni gerekirdi. Canlı `core.universe_daily` yalnızca Kasım 2026'dan başlıyor ve onu doldurmak
  canlı veritabanına yazmak demekti. Bu yüzden baştan dışarıda bırakıldı.
- Plasebo örnekleri, ikisi de R03 evreninde: (a) genel ÖDA bildirimleri (K31); (b) rastgele sahte olaylar, her dönem
  için evrenin uygun (seans, pay) satırlarından 3000 çekiliş, tohum 429, saat 08:00.
- Ufuklar 5 ve 20 seans. Dönemler 2022–23 ve 2024. Böylece her yöntem için 2 × 2 × 2 = 8 hücre var.
- Puan: bir yöntemin 8 hücredeki en büyük |ortalama brüt CAR|'ı. M1'in puanı en iyinin 0,10 puan yakınındaysa M1
  kalır, kod değişmez. Değilse en düşük puanlı yöntem seçilir. M2 ile M3 arasındaki fark 0,10 puandan küçükse M2
  seçilir (tahmin edilen bir şey olmadığı için daha basit).

**Sonuç:** puanlar M1 = 3,19, M2 = 1,27, M3 = 0,95 puan. **M3 (yalnız β, α = 0) seçildi.** Tam piyasa modeli,
hiçbir şey olmayan rastgele tarihlerde 2024'te 20 seansta −%3,19 gösteriyordu (t −8,1). Bunun nedeni, yüksek nominal
TL getirili tahmin penceresinin α̂'yı şişirmesi. M3'te kalan en büyük sapma 2024'te 20 seansta −0,95 puan; üç
yöntemde de görülen bu kalıntı, o yıl ortalama hissenin XU100'ün gerisinde kalmasından geliyor.

| Yöntem | Örnek | Dönem | H | n | Brüt CAR % | t (brüt) | Net CAR % | BMP–KP t (net) |
|---|---|---|---|---|---|---|---|---|
| M1 piyasa modeli (α̂+β̂, şimdiki) | genel ÖDA | 2022–23 | 5 | 1056 | -0,77 | -3,40 | -1,64 | -0,91 |
| M1 piyasa modeli (α̂+β̂, şimdiki) | rastgele tarih | 2022–23 | 5 | 1628 | -0,46 | -2,59 | -1,34 | -0,71 |
| M1 piyasa modeli (α̂+β̂, şimdiki) | genel ÖDA | 2022–23 | 20 | 1015 | -1,75 | -3,56 | -2,63 | -0,68 |
| M1 piyasa modeli (α̂+β̂, şimdiki) | rastgele tarih | 2022–23 | 20 | 1557 | -1,43 | -3,68 | -2,31 | -0,55 |
| M1 piyasa modeli (α̂+β̂, şimdiki) | genel ÖDA | 2024 | 5 | 911 | -0,97 | -4,27 | -1,79 | -1,02 |
| M1 piyasa modeli (α̂+β̂, şimdiki) | rastgele tarih | 2024 | 5 | 1470 | -0,55 | -3,05 | -1,40 | -0,81 |
| M1 piyasa modeli (α̂+β̂, şimdiki) | genel ÖDA | 2024 | 20 | 852 | -2,96 | -5,78 | -3,78 | -0,87 |
| M1 piyasa modeli (α̂+β̂, şimdiki) | rastgele tarih | 2024 | 20 | 1379 | -3,19 | -8,12 | -4,05 | -0,98 |
| M2 piyasa düzeltmeli (α=0, β=1) | genel ÖDA | 2022–23 | 5 | 1056 | -0,39 | -1,75 | -1,26 | -0,65 |
| M2 piyasa düzeltmeli (α=0, β=1) | rastgele tarih | 2022–23 | 5 | 1628 | -0,08 | -0,47 | -0,96 | -0,49 |
| M2 piyasa düzeltmeli (α=0, β=1) | genel ÖDA | 2022–23 | 20 | 1015 | -0,16 | -0,35 | -1,04 | -0,27 |
| M2 piyasa düzeltmeli (α=0, β=1) | rastgele tarih | 2022–23 | 20 | 1557 | +0,01 | 0,02 | -0,88 | -0,20 |
| M2 piyasa düzeltmeli (α=0, β=1) | genel ÖDA | 2024 | 5 | 911 | -0,55 | -2,47 | -1,36 | -0,86 |
| M2 piyasa düzeltmeli (α=0, β=1) | rastgele tarih | 2024 | 5 | 1470 | -0,04 | -0,24 | -0,89 | -0,57 |
| M2 piyasa düzeltmeli (α=0, β=1) | genel ÖDA | 2024 | 20 | 852 | -1,15 | -2,48 | -1,97 | -0,54 |
| M2 piyasa düzeltmeli (α=0, β=1) | rastgele tarih | 2024 | 20 | 1379 | -1,27 | -3,52 | -2,13 | -0,59 |
| M3 yalnız β (α=0) | genel ÖDA | 2022–23 | 5 | 1056 | -0,21 | -0,94 | -1,09 | -0,64 |
| M3 yalnız β (α=0) | rastgele tarih | 2022–23 | 5 | 1628 | +0,04 | 0,24 | -0,84 | -0,48 |
| M3 yalnız β (α=0) | genel ÖDA | 2022–23 | 20 | 1015 | +0,48 | 1,01 | -0,41 | -0,14 |
| M3 yalnız β (α=0) | rastgele tarih | 2022–23 | 20 | 1557 | +0,61 | 1,64 | -0,27 | -0,07 |
| M3 yalnız β (α=0) | genel ÖDA | 2024 | 5 | 911 | -0,47 | -2,10 | -1,28 | -0,79 |
| M3 yalnız β (α=0) | rastgele tarih | 2024 | 5 | 1470 | +0,00 | 0,02 | -0,85 | -0,55 |
| M3 yalnız β (α=0) | genel ÖDA | 2024 | 20 | 852 | -0,83 | -1,77 | -1,65 | -0,45 |
| M3 yalnız β (α=0) | rastgele tarih | 2024 | 20 | 1379 | -0,95 | -2,62 | -1,80 | -0,49 |

Holdout koşusunun yöntemi koda dondurulmuş durumda:

- `kaptan.evalreports.holdout.CAR_MODEL = "beta_only"`;
- tanım metni `METHOD_SPEC`, SHA-256 özeti `c7100f849e7cef06783977f28df3614859c9aa3a413f8ad58ebd2be5cb5e4601`
  (06 §12.3'te de yazılı; bir test bu özetin metinle ve iki belgeyle aynı olduğunu denetler);
- tag `rules-v1.1-prereg`.

Canlı kanıt kartı ve `core.event_returns` tam piyasa modeliyle kalıyor; değişiklik yalnızca holdout koşusunu
etkiliyor.

### Seçilen yöntemle E1–E4 (yalnızca kayıt için, R03, birincil ufuk)

| Tip | H | Dönem | n | Brüt CAR % | Net CAR % | BMP–KP t | Duyarlılık net % | Geçti mi |
|---|---|---|---|---|---|---|---|---|
| E1 | 20 | 2022–23 | 160 | +2,69 | +1,87 | 0,67 | +1,57 | hayır |
| E1 | 20 | 2024 | 109 | -1,47 | -2,25 | -0,48 | -2,55 | hayır |
| E2 | 20 | 2022–23 | 8 | +1,52 | +0,58 | 0,08 | +0,27 | hayır |
| E2 | 20 | 2024 | 7 | -5,46 | -6,31 | -0,61 | -6,62 | hayır |
| E3 | 5 | 2022–23 | 148 | -0,23 | -1,25 | -0,36 | -1,55 | hayır |
| E3 | 5 | 2024 | 201 | -1,19 | -2,09 | -0,55 | -2,39 | hayır |
| E4 | 5 | 2022–23 | 504 | -0,93 | -1,84 | -0,91 | -2,14 | hayır |
| E4 | 5 | 2024 | 439 | -1,31 | -2,15 | -1,14 | -2,45 | hayır |

Seçilen yöntemle de E1–E4'ün hiçbiri 2022–24'te geçme şartını sağlamıyor. E1'in 2022–23 sonucu artıya döndü
(+%1,87 net), ama t yalnızca 0,67.

### Seçilen yöntemle 31 türlük tarama yeniden

31 türlük tarama, aynı kurallarla ve aynı aileyle (62 test) üç yöntemin üçüyle de yeniden yapıldı. **Hiçbir yöntemde
aday yok**: hiçbir tür keşif döneminde baz şartı sağlamıyor. En küçük Holm p M1'de 0,062, M2'de 0,763, M3'te 0,486.
E5 ön kaydı bu yüzden yapılmadı.

## Yeniden üretme

Betikler depoya eklenmedi (görev "aday yoksa kod değişmez" diyordu). Adımlar:

1. Canlı şemanın boş bir kopyası (`pg_dump --schema-only`) geçici bir veritabanına kurulur. 2025 öncesi satırlar
   `\copy (SELECT … WHERE published_at < '2025-01-01+03')` ile taşınır. Fiyatlar `d < 2025-01-01`, kurumsal
   işlemler `ex_date < 2025-01-01`, piyasa değişiklikleri ve tedbirler `available_at < 2025-01-01+03` ile süzülür.
2. 2022-01-03 → 2024-12-31 arasındaki her seans için `kaptan.reference.universe.run_universe` çalıştırılır.
3. Yukarıdaki tanımlarla olaylar seçilir. Her tür, dönem, örnek ve ufuk için `kaptan.evidence.study.study`
   çağrılır, ardından holdout modülünün maliyet ve `type_report` kodu. Holm, 62 doğrulama p'si üzerinden hesaplanır.

Çalışma süresi yaklaşık 15 dakika (evren 5, olaylar 10). Holdout dönemine ait tek satır okunmadı.
