# Kurulum rehberi (Türkçe)

## 1. Vercel
GitHub deposunu Vercel'e import edin. Framework: Vite. Build: npm run build. Output: dist.

Vercel > Settings > Environment Variables bölümüne şunları ekleyin:
- APP_ACCESS_PASSWORD: yönetim paneli parolası
- SESSION_SECRET: en az 32 bayt rastgele gizli değer
- SUPABASE_URL
- SUPABASE_SERVICE_ROLE_KEY (yalnızca sunucu tarafında)
- GEMINI_API_KEY
- GOOGLE_CLIENT_ID
- GOOGLE_CLIENT_SECRET
- GOOGLE_REDIRECT_URI: https://SENIN-VERCEL-DOMAININ/api/youtube/callback
- TOKEN_ENCRYPTION_SECRET: 32 bayt / 64 hex karakter
- AUTOMATION_SECRET: farklı bir 32 bayt / 64 hex karakter

Gizli değerleri GitHub deposuna veya sohbete yazmayın. Her anahtar farklı olmalıdır.

## 2. Google Cloud
Google Cloud projesinde YouTube Data API v3 ve YouTube Analytics API etkinleştirilmelidir. OAuth istemci türü Web application olmalı. Authorized redirect URI, Vercel'deki GOOGLE_REDIRECT_URI ile karakter karakter aynı olmalıdır. OAuth kapsamları YouTube upload, readonly, `youtube.force-ssl` (kanal/video yönetim işlemleri) ve analytics readonly erişimidir. `youtube.force-ssl` izni kanal açıklaması ve anahtar kelimelerini uygulamak ve manuel onaylı yayın işlemini gerçekleştirmek için gereklidir. Yeniden bağlantı sırasında Google izin ekranını onaylayın.

OAuth consent screen test modundaysa yenileme belirteçleri 7 gün sonra geçersizleşebilir. Uzun süreli otomasyon için uygulamanın yayınlama/doğrulama gereksinimlerini Google'ın güncel kurallarına göre tamamlayın.

## 3. Supabase
Bağlı YouTube-Auto-Manager Supabase projesinde bu migration tarafımdan uygulandı ve agent_automation_settings, agent_youtube_connections, agent_automation_jobs tabloları doğrulandı. Farklı/yeni Supabase projesi kullanırsanız supabase/migrations/20261207121718_youtube_auto_agent_schema.sql içeriğini SQL Editor'de çalıştırın.

## 4. İlk giriş ve YouTube bağlantısı
Vercel dağıtımı tamamlandıktan sonra web adresini açın. APP_ACCESS_PASSWORD ile giriş yapın ve YouTube kanalını bağlayın. Otomasyon varsayılan olarak kapalı, yükleme görünürlüğü liste dışı olmalıdır. Uzun video hedefi 8-12 dakika, Shorts hedefi 45-180 saniye aralığındadır; YouTube kanalında mevcut yükleme yetkisini aşan bir süre seçmeyin. Her video, herkese açık yayın planına aktarılmadan önce panelde ayrı ayrı incelenip açıkça onaylanmalıdır.

## 5. GitHub Actions bulut çalışanı (önerilen; Termux gerekmez)
GitHub deposunda **Settings → Secrets and variables → Actions** bölümünde şu iki secret bulunmalıdır:
- `AUTOMATION_SECRET`: Vercel üretim ortamındaki değerle aynı olmalı.
- `VERCEL_AUTOMATION_BYPASS_SECRET`: Vercel Deployment Protection bypass anahtarı.
- `KAGGLE_API_TOKEN` (isteğe bağlı): Kaggle Settings → API Tokens bölümünde oluşturulan erişim token'ı. Yalnızca GitHub Actions secret olarak saklanır; veri kümesi indirilmez, kamuya açık metadata araştırma ipucu olarak kullanılır. Secret eklenmezse otomasyon mevcut YouTube trend araştırmasıyla çalışır.

`.github/workflows/cloud-runner.yml` her gün 10:00 Türkiye saati civarında çalışır. Zamanlanmış çalışmada otomasyon panelde kapalıysa yalnızca durum kontrolü yapar ve maliyetli üretim adımlarını atlar. Elle başlatma (`Run workflow`) render smoke testi içindir; tam üretim işçisi, elle başlatılmış olsa bile, yalnızca sunucu tarafındaki `enabled=true` kontrolü geçerse çalışır. İsteğe bağlı Gemini senaryo testi API kotası kullanır; iş oluşturmaz ve YouTube'a yükleme yapmaz. Otomasyon kapalıyken yalnızca render testi çalıştırmak üretim başlatmaz.

## 6. Android Termux (isteğe bağlı eski/yerel test yöntemi)
Termux ve Termux:API uygulamalarını aynı kaynaktan yükleyin. Termux'ta:
    pkg update -y
    pkg install -y git
    git clone https://github.com/slhkurt/YOUTUBE_AUTO_AGENT.git
    cd YOUTUBE_AUTO_AGENT
    bash scripts/android-install.sh

Ayar klasörünü oluşturun:
    mkdir -p $HOME/.config/youtube-auto-agent
    nano $HOME/.config/youtube-auto-agent/.env

Bu dosyaya APP_BASE_URL ve AUTOMATION_SECRET ekleyin. Örnek:
    APP_BASE_URL=https://SENIN-VERCEL-DOMAININ
    AUTOMATION_SECRET=VERCELDE_OLUSTURDUGUN_AYNI_DEGER
    FONT_PATH=/system/fonts/Roboto-Bold.ttf

Dosya izinlerini sınırlandırın:
    chmod 600 $HOME/.config/youtube-auto-agent/.env

İlk deneme:
    bash scripts/android-runner.sh

Düzenli çalışma:
    bash scripts/android-schedule.sh

Log:
    tail -n 100 $HOME/youtube-auto-agent.log

Android pil ayarlarında Termux ve Termux:API için arka plan/pil kısıtlamalarını kaldırın. Zamanlama yaklaşık 12 saatte bir çalışır; Android üreticisi ve pil yönetimi gecikmeye neden olabilir.


## 2A. Supabase Data API erişimi (önemli)
Supabase 2026 değişikliği nedeniyle yeni tablolar otomatik olarak Data API'ye açılmayabilir. Supabase Dashboard > Project Settings > API > Data API bölümünde public şemasının Data API için açık olduğunu kontrol edin. Gerekirse ilgili agent_ tablolarını exposed tables listesine ekleyin. Bu uygulama yalnızca Vercel sunucusundaki secret/service-role anahtarını kullanır; tarayıcıya veya Android'e Supabase secret anahtarı koymayın. RLS açık kalır ve anon/authenticated erişimi verilmez.

Supabase yeni secret key (sb_secret_...) kullanılabiliyorsa Vercel'de SUPABASE_SERVICE_ROLE_KEY değişkenine bu değeri koyabilirsiniz. Eski service_role JWT anahtarı da mevcut projelerde desteklenir.


## Gizli anahtarları üretme
Termux'ta şu komutu üç ayrı kez çalıştırın ve her çıktıyı farklı yerde saklayın:
    openssl rand -hex 32

İlk çıktı SESSION_SECRET, ikinci çıktı TOKEN_ENCRYPTION_SECRET, üçüncü çıktı AUTOMATION_SECRET içindir. SESSION_SECRET ve TOKEN_ENCRYPTION_SECRET yalnızca Vercel'de; AUTOMATION_SECRET hem Vercel'de hem Android'in özel .env dosyasında bulunur. APP_ACCESS_PASSWORD için güçlü ve benzersiz bir parola belirleyin. Hiçbir anahtarı GitHub'a veya ChatGPT sohbetine göndermeyin.


## YouTube Reporting API (thumbnail CTR)
Google Cloud Console'da aynı OAuth istemcisinin bulunduğu projede **YouTube Reporting API** hizmetini etkinleştirin. `yt-analytics.readonly` kapsamı, kanalın `channel_reach_basic_a1` günlük thumbnail gösterim/CTR raporunu oluşturup indirmek için kullanılır. İlk raporun hazırlanması 24 saate kadar sürebilir; bu nedenle ilk gün CTR boş görünmesi normaldir. YouTube Analytics API'nin `audienceWatchRatio` değeri 30 saniyeye en yakın retention örneği olarak gösterilir; Studio Intro metriğiyle aynı değildir. Shorts `engagedViews / views` oranı yalnızca yaklaşık etkileşim göstergesidir; API resmî kaydırıp geçme yüzdesini sağlamaz.

`analytics-sync.yml` her gün 11:30 Türkiye saatinde `/api/youtube/analytics/sync` çağrısı yapar. Bu işlem yalnızca Analytics raporlarını okur ve Supabase'e kaydeder; video oluşturmaz veya yayınlamaz. Manuel yenileme yönetim panelindeki Analytics bölümünden yapılabilir.


## CRAFTORIA özgün AI paketinin günlük çalışana aktarılması

- Kaggle üretim iş akışı başarılı tamamlandığında `craftoria-ready-media-<run_id>` adlı 7 günlük artifact oluşturur.
- Artifact; 4 dakikalık master, aynı projeden dört Shorts, üretim metadata'sı, manifest ve job brief içerir.
- Günlük worker, GitHub Actions'ın yerleşik `github.token` erişimiyle önceki uzun videonun `package_run_id` değerine göre **aynı** artifact'i indirir. Paket kimliği, SHA-256, süre, ses ve 9:16 kontrolleri geçmeden YouTube yüklemesi başlamaz.
- Uzun video işine paket kimliği yüklemeden önce Supabase iş kaydına yazılır; böylece yarıda kalan iş tekrarlandığında başka bir pakete kaymaz.
- API tarafındaki Vercel Production değişkeni `CRAFTORIA_PIPELINE_READY` tek kaynaklı güvenlik kapısıdır; GitHub worker bu değeri korumalı durum API yanıtından alır. Başlangıçta `false` kalmalıdır. Gerçek 48 sahne üretimi, tam medya paketi ve YouTube OAuth yenilemesi doğrulanmadan `true` yapılmamalıdır.
- Her başarılı üretim paketi yalnızca bir ana video işi için kullanılabilir. Aynı paketin başka bir uzun videoda tekrar kullanılması API tarafından reddedilir; yeni uzun video döngüsü için yeni Kaggle üretimi gerekir.
- Supabase otomasyon ayarı `enabled=false` kalmalıdır. Bu ayar, yayınları otomatik açan son kapıdır.
