# YOUTUBE AUTO AGENT

AI destekli YouTube içerik araştırma, üretim ve yayınlama otomasyonu.

## Hedef iş akışı
- YouTube'da konu/trend sinyallerini araştırma
- Türkçe ve İngilizce özgün uzun video + Shorts senaryosu
- Seslendirme, altyazı, görsel ve kurgu
- SEO başlık, açıklama ve etiketler
- YouTube OAuth ile güvenli yükleme
- Kullanıcı onayı olmadan otomatik herkese açık yükleme ve yayın
- Analitik verilerle içerik geri bildirimi

## Mimari
- Web paneli: React + Vite, Vercel
- API: Vercel Node.js Functions
- Veritabanı: Supabase
- Metin üretimi: Gemini API\n- Ücretsiz araştırma zenginleştirmesi: Kaggle public dataset metadata (yalnızca başlık, güncelleme ve popülerlik sinyalleri; veri kümeleri otomatik indirilmez)
- Bulut video işçisi: GitHub Actions + Ubuntu + FFmpeg + eSpeak
- YouTube: Google OAuth 2.0 + YouTube Data API v3
- Android Termux: yalnızca isteğe bağlı acil/yerel test aracı; günlük kullanım gerekmez.

## Bulut işçisi kurulumu
GitHub deposunda **Settings → Secrets and variables → Actions → New repository secret** bölümüne şu iki gizli değeri ekleyin:
- `AUTOMATION_SECRET`: Vercel üretim ortamındaki mevcut otomasyon anahtarıyla aynı değer.
- `VERCEL_AUTOMATION_BYPASS_SECRET`: Vercel Deployment Protection bypass anahtarı.

Bu değerleri kaynak koda, issue'lara veya sohbetlere yazmayın. `APP_BASE_URL` bulut iş akışında üretim alias'ı olarak tanımlıdır.

`.github/workflows/cloud-runner.yml` günlük 10:00 Türkiye saati civarında çalışır ve ayrıca GitHub Actions ekranından elle başlatılabilir. Zamanlanmış iş önce yalnızca `/api/automation/status` üzerinden durumu kontrol eder. Zamanlanmış çalışmada otomasyon kapalıysa FFmpeg/eSpeak kurulumu, npm bağımlılıkları ve üretim işçisi atlanır. Elle başlatma yalnızca render smoke testi içindir; tam üretim işçisi her durumda sunucu tarafındaki `enabled=true` kontrolüne bağlıdır. İsteğe bağlı Gemini senaryo testi ayrıca API kotası kullanır; iş oluşturmaz ve YouTube'a yükleme yapmaz. Otomasyon açıkken ayarlanan 5-9 dakikalık hedefle bir uzun video, ertesi gün aynı dilde dört ayrı 45-180 saniyelik Shorts üretir. Uzun videonun gerçek MP4 süresi yüklemeden önce 5-9 dakika aralığında doğrulanır. Her sahne için ücretsiz Wikimedia Commons/NASA kaynaklarında ayrı fotoğraf, harita veya diyagram aranır; aynı görsel birden fazla sahnede tekrar kullanılmaz. Kaggle bağlantısı etkinse dört konu kümesinde (bilim/uzay, yapay zekâ/teknoloji, tarih/arkeoloji, psikoloji) yalnızca herkese açık veri kümesi metadata bilgileri araştırma ipucu olarak alınır ve Gemini senaryo bağlamına aktarılır; Kaggle metadata tek başına olgusal kaynak sayılmaz, lisans kontrolü yapılmadan veri kümesi indirilmez veya görsel/video olarak kullanılmaz. Kaggle erişimi geçici olarak başarısızsa mevcut YouTube trend ve konu havuzu ile üretim devam eder. Ücretli görsel üretim API'si kullanılmaz. Her sahneye seslendirmeyle senkron, Türkçe karakterleri koruyan kısa altyazılar eklenir. FFmpeg ile konuya uygun özgün, düşük sesli ambient arka plan müziği üretilir ve konuşma sırasında otomatik kısılır. Sahne görseli bulunamazsa tekrarlı veya düz renkli görüntüyle yayın yapılmaz. Shorts videoları 45-180 saniye aralığında hazırlanabilir. Uzun videolar ve dört Shorts, üretim ve YouTube işleme doğrulaması tamamlanınca otomatik olarak herkese açık yayımlanır; kullanıcı onayı beklenmez. İçerik döngüsü Türkçe/İngilizce dönüşümlüdür.

## Geliştirme
    npm install
    npm run dev

## Kanal SEO ve Analytics
- Kanal açıklaması, anahtar kelimeler ve içerik kümeleri taslak olarak Supabase’te saklanır.
- Kanal SEO ayarları YouTube’a yalnızca `youtube.force-ssl` izni alındıktan ve panelde açık onay verildikten sonra uygulanır. Mevcut kanal marka ayarları korunur.
- Analytics verileri son 28 işlenmiş gün için çekilir; YouTube raporlarının 48–72 saatlik gecikmesi hesaba katılır ve sorgular 12 saat önbelleğe alınır.
- Video performansına göre konu kümeleri çeşitlendirilir; yakın tarihli aynı başlıkların tekrarı önlenir.

## Güvenlik ve otomatik yayınlama
- Otomasyon etkin ve YouTube bağlantısı geçerliyse bulut çalışanı videoları önce private yükler, YouTube tarafında processing doğrulamasını yapar ve `publishAt` ile otomatik public yayın saatini planlar.
- Kullanıcı onayı veya manuel yayın planlama adımı beklenmez.
- Yükleme sonrası YouTube işleme ve planlanan yayın saati doğrulanır; kısmi planlama hatasında daha önce planlanan videolar liste dışına alınarak otomatik yayın engellenir. Hata oluşursa iş başarısız kaydedilir ve otomatik yinelenen yükleme yapılmaz.
- Otomasyon başlangıçta kapalı tutulur; kullanıcı panelden etkinleştirmelidir.
- Anahtarlar GitHub Actions Secrets ve Vercel Environment Variables içinde tutulmalıdır.
- İşçi başarısız üretimde yinelenen yüklemeyi otomatik olarak tekrar denemez.
- Video üretimi ve YouTube API kotaları servis limitlerine tabidir.

## Geliştirme kontrolü
`npm test`, içerik kelime sayımı, kanal anahtar kelime sınırları ve dört Shorts senaryo yapısı için birim testlerini çalıştırır. `npm run check` sözdizimi kontrollerini, `npm run build` web paneli üretimini doğrular. Üretim dağıtımı ve PR birleştirmesi ayrı son aşamadır.

İzlenme veya gelir garantisi yoktur.
