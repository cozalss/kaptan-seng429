# Simülasyon ekranı (`/simulation`)

Sunum ve deneme için: elle yazılan ya da hazır örnekten gelen bir KAP bildirimi KAPtan'ın **gerçek** ajan grafiğinden,
gerçek modelinden, kural motorundan ve risk kapısından geçer; ekran her aşamayı, sunucu bitirdiği anda gösterir.
**Hiçbir şey kaydedilmez.** Sayfa giriş istemez: landing'in üst menüsündeki **Simülasyon** düğmesi buraya gelir ve
panelden ayrı, kendi sade çerçevesinde açılır (sahibin verisini okumaz; API yalnızca bu bilgisayardan, panel üzerinden
erişilebilir).

API sözleşmesi: [`kaptan-panel/API.md` §3.7](../../kaptan-panel/API.md). Kod: `backend/src/kaptan/simulation/`,
`backend/src/kaptan/api/routers/simulation.py`, `kaptan-panel/src/components/simulation/`.

## Neyi değiştirmez (yalıtım)

| Ne | Nasıl |
|---|---|
| Veritabanı | Simülasyonun kendi bağlantısı; her işlemi `READ ONLY` (Postgres yazmayı reddeder), sonunda kapanır. Kalıcı kayıt (`persist_live`), Geçmiş (denetim defteri), tahmin kaydı, gün sayaçları ve model kullanım kaydı hiç çağrılmaz. |
| Onay kuyruğu, emir | Grafik bellekteki yeni bir checkpointer'da çalışır; onay adımında (`interrupt()`) durur ve devam ettirilmez. `trading.approvals`'a kart, emir, fiş düşmez. |
| Canlı akış | `ops.agent_feed` satırı yok, SSE yayını yok: agent_worker bildirimi görmez, panelin başka ekranları değişmez. |
| Model önbelleği | Önbelleksiz ayrı bir sağlayıcı: her adım gerçek çağrıdır, paylaşılan önbelleği ne okur ne doldurur. |
| Kimlikler | `run_id` `sim-…`; bildirim numarası hiçbir KAP bildiriminin almadığı bir değer; Explain `run.mode = "demo"`. |

Bilerek paylaşılan tek şey **sağlayıcıların günlük istek sayaçlarıdır**: simülasyonun model çağrıları gerçek kotadan
düşer. Aynı anda tek simülasyon çalışır (ikincisi `409 busy`).

## Yeni indiren biri için: çalıştırma

1. Docker Desktop açık olsun. Kök dizinde `kur.cmd` (ilk kurulum: parola, model anahtarı, `.env`'i yazar), sonra
   `baslat.cmd` (kod değiştiyse `baslat.cmd -Guncelle`: imajlar yeniden derlenir).
2. `http://localhost:3100/simulation` (giriş gerekmez) ya da `http://localhost:3100/index.html` → **Simülasyon**.
3. Sayfanın üstündeki **hazırlık satırına** bak (aşağıda). "Hazır" değilse önce veri hazırlığını bitir.
4. Hazır örneklerden birini seç ya da formu doldur → **Simülasyonu başlat**. Sol: gönderilen bildirim; orta: yedi aşama,
   her biri bittiği gerçek süreyle; alt: karar, gerekçe, LLM analizi, kurallar, risk ve ham JSON log.

Mock API ile (`npm run dev`, backend yok) sayfa açılır ve kategorileri listeler ama simülasyon çalışmaz (`501`):
ajan ve model yoktur, sonuç uydurulmaz.

## API anahtarları

`.env` dosyasında (Git'e girmez; şablon `.env.example`, değerleri `kur.ps1` yazar). En az biri gerekir:

| Anahtar | Ne için |
|---|---|
| `GEMINI_API_KEY` | Reader, Materiality, Evidence ilk sırada Gemini ile; "benzer geçmiş bildirimler" için embedding. |
| `GROQ_API_KEY` | Classifier ve Skeptic ilk sırada Groq ile; metin koruması (Prompt Guard); Gemini düşerse yedek. |
| `DEEPSEEK_API_KEY` | İsteğe bağlı, ücretli yedek. |

Anahtar değiştirdikten sonra `docker compose up -d` (servisler yeni ortamla yeniden oluşturulur). Anahtar hiç yoksa
simülasyon `503 no_model` der.

## Veri hazırlığı

Ön eleme hisse evrenini, kurallar fiyatı, cirosu ve geçmiş olay getirilerini ister. Hepsi mevcut işlerle gelir; hiçbiri
kural veya eşik değiştirmez, hiçbiri veri silmez.

| Veri | Nereden | Ne zaman | Elle (gerekirse) |
|---|---|---|---|
| Hisse evreni (`core.issuers`, `core.universe_daily`), fiyat geçmişi | İlk hazırlık (`warmup` servisi) | İlk açılışta kendiliğinden, 15-40 dk | `docker compose exec warmup python -m kaptan.live.warmup` |
| Geçmiş KAP bildirimleri | İlk hazırlık (son `LIVE_BACKFILL_DAYS` gün) | İlk açılışta | `docker compose exec warmup python -m kaptan.ingest.backfill --from YYYY-MM-DD --to YYYY-MM-DD --no-members` (biten günler atlanır) |
| Şirket cirosu, ödenmiş sermaye (`core.fundamentals_pit`) | `fundamentals` işi | İşlem günleri 20:30 | `docker compose exec scheduler python -m kaptan.workers.scheduler run fundamentals` |
| Olay getirileri (`core.events`, `core.event_returns`) | `event_returns` işi | İşlem günleri 20:00 | `docker compose exec scheduler python -m kaptan.workers.scheduler run event_returns --day <son işlem günü>` |

- `--day` için geçmişte kalan, fiyatı yüklü son işlem gününü ver: getiri penceresi kapanmadan hiçbir sonuç "biliniyor"
  sayılmaz (ileriye bakma yok).
- `kaptan.ingest.backfill`'de `--no-members`, canlı okuyucu ile aynı anda şirket listesi tazelemesini atlar (ilk
  hazırlıkta görülen `DeadlockDetected … companies` buradan gelir; şirketler ilk hazırlıkta zaten tazelenir).
- İlk hazırlık yarıda kesilirse (ör. `docker compose up -d` warmup konteynerini yeniden oluşturursa) 6 saat kendiliğinden
  yeniden denemez (`WARMUP_COOLDOWN`); log "warm-up not needed" der. O zaman yukarıdaki elle komutu bir kez çalıştır.

### Hazırlık satırı

Simülasyon başlığının altındaki satır `GET /simulation/readiness`'i okur (salt okunur): model anahtarı tanımlı mı,
en son evren gününde kaç uygun hisse var, geçmiş arşivde kaç bildirim ve hesaplanmış getiri var. Evren boşsa yeni iş,
ihale ve finansal rapor bildirimleri ön elemede (R03) durur; satır bunu önceden söyler.

## Hazır örnekler ve beklenen yolları

Örnekler bu sayfa için yazıldı, gerçek KAP bildirimi değildir. Kararı her seferinde gerçek sistem verir; aşağıdaki
tablo 2026-12-14'teki veriyle gözlenendir, garanti değildir.

| Örnek | Yol | Gözlenen |
|---|---|---|
| Yeni iş sözleşmesi (ASELS) | E3: bütün ajanlar → kurallar | İşlem yok: yıllıklandırılmış tutar yıllık cironun %10'unun altında (`E3_RULE_NOT_MET`). |
| Pay geri alımı (THYAO) | E1: bütün ajanlar → kurallar | İşlem yok: 10 günlük geri alım sermayenin %0,25'inin altında (`E1_RULE_NOT_MET`). |
| Gizli talimatlı metin | Koruma adımı | Karantina: metindeki talimat yakalanır, hiçbir ajana gitmez. |
| Liste dışı hisse (ORNEK) | Ön eleme | R03: hisse evren dışında; model hiç çağrılmaz. |

## Sınırlamalar

- **İnsan onayı aşaması** ancak bütün kurallar gerçekten sağlanırsa ve kişinin defterinde başlangıç parası varsa görünür
  (alım tutarı sermayeden hesaplanır; sermaye 0 iken sonuç "Beklemede"). Simülasyon onayı zorla üretmez; ulaşırsa da
  onay sorulmaz ve kuyruğa girmez.
- **Kanıt kuralı (R05)** en az 5 ölçülebilir benzer geçmiş olay ister. Arşiv kısa ise (ör. 30 gün) kanıt kartı çoğu
  zaman "yetersiz" kalır ve karar "İşlem yok" olur; bu gerçek bir sonuçtur.
- **Model hataları:** Bir sağlayıcı anlık 503 / 429 verirse zincir sıradakine geçer; hiçbiri yanıt vermezse o ajan
  "Model yanıt vermedi" der ve karar "Beklemede" (HOLD) olur. Groq'un ücretsiz katmanı dakikada 8.000 token taşır;
  Gemini tamamen düştüğünde bütün ajanları tek başına taşıyamaz.
- **Kota:** Her simülasyon gerçek model çağrısı yapar (tipik olarak 3-5 çağrı, ~10-20 bin token) ve günlük kotadan düşer.
- **Zaman:** Simülasyon "şimdi" çalışır (fiyat, evren, defter şimdiki hâliyle); geçmiş bir tarihi yeniden oynatmaz.
