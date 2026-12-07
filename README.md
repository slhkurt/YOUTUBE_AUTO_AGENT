# YOUTUBE AUTO AGENT

AI destekli YouTube içerik araştırma, üretim ve yayınlama otomasyonu.

## Hedef iş akışı
- YouTube'da konu/trend sinyallerini araştırma
- Türkçe ve İngilizce özgün uzun video + Shorts senaryosu
- Seslendirme, altyazı, görsel ve kurgu
- SEO başlık, açıklama ve etiketler
- YouTube OAuth ile liste dışı yükleme
- Kullanıcı onayından sonra herkese açık yayın
- Analitik verilerle içerik geri bildirimi

## Mimari
- Web paneli: React + Vite, Vercel
- API: Vercel Node.js Functions
- Veritabanı: Supabase
- Metin üretimi: Gemini API
- Bulut video işçisi: GitHub Actions + Ubuntu + FFmpeg + eSpeak
- YouTube: Google OAuth 2.0 + YouTube Data API v3
- Android Termux: desteklenen çalışma akışından çıkarıldı; günlük kullanım gerekmez.

## Bulut işçisi kurulumu
GitHub deposunda **Settings → Secrets and variables → Actions → New repository secret** bölümüne şu iki gizli değeri ekleyin:
- `AUTOMATION_SECRET`: Vercel üretim ortamındaki mevcut otomasyon anahtarıyla aynı değer.
- `VERCEL_AUTOMATION_BYPASS_SECRET`: Vercel Deployment Protection bypass anahtarı.

Bu değerleri kaynak koda, issue'lara veya sohbetlere yazmayın. `APP_BASE_URL` bulut iş akışında üretim alias'ı olarak tanımlıdır.

`.github/workflows/cloud-runner.yml` günlük 10:00 Türkiye saati civarında çalışır ve ayrıca GitHub Actions ekranından elle başlatılabilir. İşçi, panelde otomasyon kapalıysa güvenli biçimde çıkar; herhangi bir video yüklemez. Otomasyon panelden etkinleştirilene kadar üretim yapılmaz.

## Geliştirme
    npm install
    npm run dev

## Güvenlik ve yayın onayı
- YouTube yüklemeleri liste dışı yapılır.
- Herkese açık yayın yalnızca panelde açık kullanıcı onayıyla yapılır.
- Otomasyon başlangıçta kapalı tutulur.
- Anahtarlar GitHub Actions Secrets ve Vercel Environment Variables içinde tutulmalıdır.
- İşçi başarısız üretimde yinelenen yüklemeyi otomatik olarak tekrar denemez.
- Video üretimi ve YouTube API kotaları servis limitlerine tabidir.

## Durum
Bulut işçisi kodu eklendiğinde GitHub Actions secrets kullanıcı tarafından tanımlanmalı ve uçtan uca test edilmelidir. Senaryo kalitesi, render süresi, yükleme ve onay akışı doğrulanmadan otomasyon etkinleştirilmemelidir. İzlenme veya gelir garantisi yoktur.
