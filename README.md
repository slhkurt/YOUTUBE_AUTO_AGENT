# YOUTUBE AUTO AGENT

AI destekli YouTube içerik araştırma, üretim ve yayınlama otomasyonu.

## Hedef iş akışı
- YouTube'da konu/trend sinyallerini araştırma
- Türkçe ve İngilizce özgün uzun video + Shorts senaryosu
- Seslendirme, altyazı, görsel ve kurgu
- SEO başlık, açıklama ve etiketler
- YouTube OAuth ile güvenli yükleme
- Liste dışı yükleme; her video için kullanıcı onayından sonra Türkiye saatine göre planlı yayın
- Analitik verilerle içerik geri bildirimi

## Mimari
- Web paneli: React + Vite, Vercel
- API: Vercel Node.js Functions
- Veritabanı: Supabase
- Metin üretimi: Gemini API
- Bulut video işçisi: GitHub Actions + Ubuntu + FFmpeg + eSpeak
- YouTube: Google OAuth 2.0 + YouTube Data API v3
- Android Termux: yalnızca isteğe bağlı acil/yerel test aracı; günlük kullanım gerekmez.

## Bulut işçisi kurulumu
GitHub deposunda **Settings → Secrets and variables → Actions → New repository secret** bölümüne şu iki gizli değeri ekleyin:
- `AUTOMATION_SECRET`: Vercel üretim ortamındaki mevcut otomasyon anahtarıyla aynı değer.
- `VERCEL_AUTOMATION_BYPASS_SECRET`: Vercel Deployment Protection bypass anahtarı.

Bu değerleri kaynak koda, issue'lara veya sohbetlere yazmayın. `APP_BASE_URL` bulut iş akışında üretim alias'ı olarak tanımlıdır.

`.github/workflows/cloud-runner.yml` günlük 10:00 Türkiye saati civarında çalışır ve ayrıca GitHub Actions ekranından elle başlatılabilir. Zamanlanmış iş önce yalnızca `/api/automation/status` üzerinden durumu kontrol eder. Zamanlanmış çalışmada otomasyon kapalıysa FFmpeg/eSpeak kurulumu, npm bağımlılıkları ve üretim işçisi atlanır. Elle başlatma yalnızca render smoke testi içindir; tam üretim işçisi her durumda sunucu tarafındaki `enabled=true` kontrolüne bağlıdır. İsteğe bağlı Gemini senaryo testi ayrıca API kotası kullanır; iş oluşturmaz ve YouTube'a yükleme yapmaz. Otomasyon açıkken ilk gün yaklaşık 12 dakikalık hedefle bir uzun video, ertesi gün aynı dilde dört ayrı 45 saniyelik Shorts üretir. Uzun videonun gerçek MP4 süresi yüklemeden önce 10-20 dakika aralığında doğrulanır; bu aralığın dışındaki dosya yüklenmez. Uzun video Türkiye saatiyle 19:00'a, Shorts videoları 12:00, 15:00, 18:00 ve 21:00 saatlerine otomatik planlanır. İçerik döngüsü Türkçe/İngilizce dönüşümlüdür.

## Geliştirme
    npm install
    npm run dev

## Kanal SEO ve Analytics
- Kanal açıklaması, anahtar kelimeler ve içerik kümeleri taslak olarak Supabase’te saklanır.
- Kanal SEO ayarları YouTube’a yalnızca `youtube.force-ssl` izni alındıktan ve panelde açık onay verildikten sonra uygulanır. Mevcut kanal marka ayarları korunur.
- Analytics verileri son 28 işlenmiş gün için çekilir; YouTube raporlarının 48–72 saatlik gecikmesi hesaba katılır ve sorgular 12 saat önbelleğe alınır.
- Video performansına göre konu kümeleri çeşitlendirilir; yakın tarihli aynı başlıkların tekrarı önlenir.

## Güvenlik ve yayın onayı
- YouTube yüklemeleri liste dışı yapılır.
- Panelde otomasyon etkinleştirildiğinde videolar kullanıcı onayı beklemeden Türkiye saatine göre otomatik olarak herkese açık yayın için planlanır.
- Otomasyon başlangıçta kapalı tutulur.
- Anahtarlar GitHub Actions Secrets ve Vercel Environment Variables içinde tutulmalıdır.
- İşçi başarısız üretimde yinelenen yüklemeyi otomatik olarak tekrar denemez.
- Video üretimi ve YouTube API kotaları servis limitlerine tabidir.

## Geliştirme kontrolü
`npm test`, içerik kelime sayımı, kanal anahtar kelime sınırları ve dört Shorts senaryo yapısı için birim testlerini çalıştırır. `npm run check` sözdizimi kontrollerini, `npm run build` web paneli üretimini doğrular. Üretim dağıtımı ve PR birleştirmesi ayrı son aşamadır.

İzlenme veya gelir garantisi yoktur.
