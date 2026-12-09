# Son dağıtım ve canlıya geçiş kontrol listesi

Bu belge, dağıtım öncesi işleri tekrar tekrar yapmamak ve son canlıya geçişi tek oturumda tamamlamak için tutulur.

## Dağıtım öncesi — kod ve altyapı

- [x] YouTube içerik üretim akışı, liste dışı yükleme ve kullanıcı onaylı yayın akışı kaynak kodda.
- [x] Kanal SEO taslağı ve Analytics/Reporting entegrasyonları kaynak kodda.
- [x] Supabase tabloları, Reporting job migration'ı ve 10-45 dakika / 45-180 saniye süre sınırları uygulanmış.
- [x] GitHub Actions bulut üretim ve Analytics senkronizasyon iş akışları tanımlı.
- [x] Bulut üretim işçisi otomasyon kapalıyken elle tetiklemeyle başlatılamaz.
- [x] Build, syntax, test ve dependency audit CI kontrolleri mevcut.
- [x] Dependabot npm ve GitHub Actions bağımlılıklarını haftalık izler.
- [ ] Son kod değişikliklerinin Vercel Production dağıtımının Ready olması ve canlı API doğrulaması.

## Son dağıtım öncesi Vercel ortam değişkenleri

Vercel Project Settings → Environment Variables bölümünde Production hedefi için aşağıdakilerin varlığını doğrula. Değerleri GitHub'a veya sohbetlere yazma:

- `APP_ACCESS_PASSWORD`
- `SESSION_SECRET`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (veya desteklenen Supabase secret key)
- `GEMINI_API_KEY`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_REDIRECT_URI` — üretim alan adındaki `/api/youtube/callback` ile birebir eşleşmeli
- `TOKEN_ENCRYPTION_SECRET` — 64 hex karakter
- `AUTOMATION_SECRET`
- `GEMINI_MODEL` (isteğe bağlı; varsayılan model kullanılabilir)

GitHub Actions repository secrets:
- `AUTOMATION_SECRET` — Vercel'deki değerle aynı
- `VERCEL_AUTOMATION_BYPASS_SECRET` — Vercel Deployment Protection bypass secret

## Dağıtım sonrası — tek seferlik canlı bağlantı

1. Vercel Production dağıtımının Ready olduğunu ve üretim URL'sinde `/api/health` yanıtının sağlıklı olduğunu doğrula.
2. Yönetim paneline giriş yap; otomasyonun hâlâ kapalı (`enabled=false`) ve görünürlüğün `unlisted` olduğunu doğrula.
3. Google OAuth ile YouTube kanalını yeniden bağla. İzin ekranında `youtube.force-ssl` ve `yt-analytics.readonly` dahil istenen izinleri kabul et. Callback sonrası bağlantı kapsamlarında `youtube.force-ssl` bulunduğunu doğrula.
4. Kanal başlığı, mevcut açıklaması, mevcut marka anahtar kelimeleri ve kanal kimliğini okuyarak yedekle/doğrula. Kanal SEO taslağını yalnızca bu doğrulama tamamlandıktan sonra, daha önce verilmiş açık kullanıcı onayı kapsamında uygula.
5. Analytics senkronizasyonunu bir kez çalıştır. İlk rapor/CTR verisinin YouTube tarafından hazırlanması gecikebilir; boş ilk sonuç otomatik olarak arıza anlamına gelmez.
6. GitHub Actions'ta Cloud video worker için yalnızca render smoke testini çalıştır. Gemini senaryo testi ayrıca kota tükettiği için yalnızca ihtiyaç varsa çalıştır.
7. Analytics sync workflow'unun başarılı HTTP yanıtını ve Supabase kayıtlarını doğrula. Reporting API raporu oluşana kadar job durumu beklemede kalabilir.

## Güvenli yayın ilkeleri

- Otomasyon varsayılan olarak kapalı kalır.
- Otomasyon etkinleştirilse bile içerikler otomatik olarak herkese açık yapılmaz; her video için panelden açık onay zorunludur.
- API ve veritabanı görünürlüğü varsayılan olarak `unlisted` kalır.
- Üretilen videolar liste dışı kalır.
- Herkese açık yayın için panelde her iş özelinde açık onay gerekir.
- İlk canlı doğrulamalar tamamlanmadan otomasyon etkinleştirilmez.
- Kullanıcı ayrıca onay vermedikçe günlük üretim otomasyonu açılmaz.
- Bu kontrol listesindeki son dağıtım ve OAuth adımları tamamlanmadan entegrasyonlar canlıda çalışıyor kabul edilmez.
