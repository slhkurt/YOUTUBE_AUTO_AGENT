# YOUTUBE AUTO AGENT

AI destekli YouTube içerik araştırma, üretim ve yayınlama otomasyonu.

## Hedef iş akışı
- YouTube'da konu/trend sinyallerini araştırma
- Türkçe ve İngilizce özgün uzun video + Shorts senaryosu
- Seslendirme, altyazı, görsel ve kurgu
- SEO başlık, açıklama ve etiketler
- YouTube OAuth ile yükleme ve yayınlama
- Analitik verilerle içerik geri bildirimi

## Mimari
- Web paneli: React + Vite, Vercel
- API: Vercel Node.js Functions
- Veritabanı: Supabase
- Metin üretimi: Gemini API
- Yerel video üretimi: Android Termux + FFmpeg + eSpeak NG
- YouTube: Google OAuth 2.0 + YouTube Data API v3

## Geliştirme
    npm install
    npm run dev

## Güvenlik
Anahtarları GitHub'a, kaynak koda veya sohbetlere eklemeyin. Vercel Environment Variables ve Android'de uygulamaya özel 600 izinli .env dosyası kullanın. YouTube ilk test yüklemesi liste dışı olmalıdır.

## Durum
Bu depo aşamalı geliştirilmektedir. Arayüz ve sağlık kontrolü başlangıç sürümünde vardır. OAuth, üretim işçisi ve yayınlama uçtan uca doğrulanmadan otomatik yayın etkinleştirilmez. Gemini ücretsiz kullanım sınırları, Google OAuth doğrulaması, YouTube API kotaları ve Android arka plan kısıtları geçerlidir. İzlenme veya gelir garantisi yoktur.
