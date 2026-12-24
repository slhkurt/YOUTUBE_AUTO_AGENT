# Kurulum rehberi (Türkçe)

Bu rehber mevcut CRAFTORIA hattını esas alır: yalnızca ücretsiz/varsayılan Agnes Video API, GitHub Actions, Vercel, Supabase ve YouTube Data API. Kaggle ve Termux günlük üretim için kullanılmaz.

## 1. Vercel ve uygulama ortamı

GitHub deposunu Vercel'e bağlayın. Framework Vite, build komutu `npm run build`, çıktı klasörü `dist` olmalıdır.

Production ortamında gereken değişkenler:
- `APP_ACCESS_PASSWORD`
- `SESSION_SECRET`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (yalnızca sunucu tarafında)
- `GEMINI_API_KEY`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_REDIRECT_URI` — üretim alan adındaki `/api/youtube/callback` ile birebir eşleşmeli
- `TOKEN_ENCRYPTION_SECRET`
- `AUTOMATION_SECRET`

Gizli değerleri GitHub'a veya sohbetlere yazmayın. Her secret benzersiz olmalı; Supabase service-role/secret key hiçbir zaman tarayıcıya veya Android'e konulmamalıdır.

## 2. Google Cloud ve YouTube OAuth

Google Cloud projesinde YouTube Data API v3 ve YouTube Analytics API etkin olmalıdır. OAuth istemcisi Web application türünde olmalı ve Authorized redirect URI, `GOOGLE_REDIRECT_URI` ile karakter karakter aynı olmalıdır.

YouTube kanalını bağlarken gerekli upload/management ve Analytics izinlerini kabul edin. Kanal yönetimi için `youtube.force-ssl`, Analytics için `yt-analytics.readonly` kapsamı gerekir. Bağlantıdan sonra panelde doğru kanalın ve izin kapsamlarının göründüğünü doğrulayın.

Google OAuth consent screen test modundaysa refresh token süresi sınırlı olabilir. Uzun süreli otomasyon için Google'ın güncel yayınlama/doğrulama gereksinimlerini tamamlayın.

## 3. Supabase

Vercel'in kullandığı Supabase projesinde `supabase/migrations/` altındaki migration'ların uygulanmış olduğunu doğrulayın. Özellikle otomasyon ayarları, YouTube bağlantıları, işler ve YouTube Reporting job tabloları gerekir.

Supabase Dashboard → Project Settings → API → Data API bölümünde gereken şema erişimini kontrol edin. RLS açık kalmalı; anon/authenticated istemcilere service-role erişimi verilmemelidir.

## 4. GitHub Actions secrets ve Agnes API

GitHub deposunda **Settings → Secrets and variables → Actions → Secrets** bölümünde şu secret'lar bulunmalıdır:
- `AUTOMATION_SECRET` — Vercel Production'daki değerle aynı.
- `AGNES_API_KEY` — Agnes Video API anahtarı (Agnes sağlayıcısı seçilirse).
- `ZHIPU_API_KEY` — BigModel CogVideoX-Flash API anahtarı (BigModel sağlayıcısı seçilirse).

API anahtarlarını kaynak koda, workflow dosyalarına veya sohbete yazmayın. Yalnızca Agnes ücretsiz/varsayılan erişimi kullanılacaktır. Ücretli veya alternatif sağlayıcı seçimi workflow'da engellenmiştir. Agnes ücretsiz kotası ve kuyruk kapasitesi değişebilir; günlük 48 sahnelik üretimi etkinleştirmeden önce güncel kotayı kontrol edin. Ücretsiz kullanım sınırsız veya kesintisiz değildir.

## 5. İlk test ve üretim sırası

1. Agnes için **Actions → CRAFTORIA Agnes API smoke test → Run workflow** veya BigModel için **Actions → CRAFTORIA BigModel CogVideoX-Flash smoke test → Run workflow** çalıştırın. Her ikisi de tek bir 5 saniyelik portre klip üretir ve MP4 özelliklerini doğrular. BigModel testi için `ZHIPU_API_KEY` secret'ı gerekir.
2. Seçtiğiniz sağlayıcının smoke testi başarılı olursa **Actions → CRAFTORIA original AI production (Agnes / BigModel) → Run workflow** çalıştırın ve `video_provider` alanında aynı sağlayıcıyı seçin. Günlük zamanlanmış üretimin de BigModel kullanmasını istiyorsanız **Settings → Secrets and variables → Actions → Variables** bölümünde `CRAFTORIA_VIDEO_PROVIDER=bigmodel` oluşturun; varsayılan değer `agnes` olarak kalır. 48 özgün 5 saniyelik sahne üretilir; 4 dakikalık master ve aynı projeden dört 60 saniyelik Shorts oluşturulur. Başarılı paket `craftoria-ready-media-<run_id>` adlı 7 günlük GitHub artifact olarak saklanır.
3. Başarılı üretim çalışmasının ID'sini alıp **Actions → CRAFTORIA private YouTube upload test → Run workflow** çalıştırın. Bu test yalnızca ana videoyu YouTube'a `private` olarak yükler; kanal sahipliğini ve YouTube işleme durumunun `succeeded` olduğunu doğrular.
4. Özel test başarıyla tamamlandıktan sonra **Settings → Secrets and variables → Actions → Variables** bölümünde `CRAFTORIA_PUBLIC_RELEASE_APPROVED` adlı repository variable oluşturup değerini `true` yapın. Bu değişken ayarlanmadan günlük worker herkese açık yükleme yapmaz.

## 6. Günlük otomasyon saatleri

- Agnes üretimi: her gün 03:00 Türkiye saati (UTC 00:00).
- YouTube worker: her gün 10:17 Türkiye saati (UTC 07:17); yalnızca aynı İstanbul takvim gününe ait başarılı ve doğrulanmış medya paketi varsa çalışır.
- Analytics senkronizasyonu: günlük workflow ile YouTube raporlarını okur ve Supabase'e kaydeder.

Günlük worker; otomasyonun etkin olmasını, CRAFTORIA pipeline ayarının hazır olmasını, görünürlüğün `public` olmasını, açık public-release repository variable'ını ve bugüne ait eksiksiz artifact'i birlikte doğrular. Eksik veya eski paketle yayın yapmaz.

## 7. Hata kurtarma ve devam

Agnes ücretsiz erişimi geçici kapasite/istek limiti hatası döndürürse ortak retry katmanı `Retry-After` başlığını ve artan bekleme sürelerini kullanır. Başarılı sahneler SHA-256, süre ve 9:16 ölçüleriyle doğrulanarak checkpoint'e kaydedilir.

Üretim geçici kuyruk/ağ hatasıyla kesilirse recovery workflow en fazla iki otomatik devam denemesi yapabilir. Önceden doğrulanmış sahneler yeniden üretilmez; kabul edilmiş Agnes görevleri video_id üzerinden aynı görevden devam eder. Video oluşturma isteğinin sonucu ağ hatası nedeniyle belirsiz kalırsa submission ledger bu sahneyi kilitler; seçilen sağlayıcının görev panelinden görev kontrol edilmeden yeniden gönderim yapılmaz. Panelde görev görünüyorsa manuel devam sırasında `resolved_scene_index` ve mevcut `resolved_video_id` girilerek aynı görevden devam edilir. Panelde görev bulunmadığı doğrulanırsa yalnızca o zaman `confirm_ambiguous_submission_retry=true` seçilerek yeni gönderime izin verilir. Kimlik doğrulama ve kalıcı istek hataları otomatik tekrar edilmez. Başarısız üretim artifact'leri yedi gün saklanır.

## 8. Eski yerel çalıştırma

Termux/Android runner eski test yöntemi olarak depoda bulunabilir; günlük otomasyonun parçası değildir ve çalışması gerekmez. Ana üretim ve worker GitHub Actions üzerinde çalışır. TinyFish veya Kaggle GPU bağımlılığı kullanılmaz.

## 9. Analytics ve Reporting

YouTube Reporting API ve `yt-analytics.readonly` kapsamı, günlük thumbnail gösterim/CTR raporları için kullanılır. İlk raporun hazırlanması gecikebilir. Analytics workflow yalnızca raporları okur ve Supabase'e yazar; video üretmez veya yayınlamaz.

