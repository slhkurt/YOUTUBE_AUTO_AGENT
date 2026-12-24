# Son dağıtım ve canlıya geçiş kontrol listesi

Bu liste kaynak kod entegrasyonu ile canlı servis doğrulamasını birbirinden ayırır. Bir CI başarısı, Agnes video üretiminin veya YouTube yüklemesinin başarılı olduğunu tek başına kanıtlamaz.

## Kaynak kod ve CI

- [x] Agnes ücretsiz/varsayılan erişimi için ortak ve sınırlı retry politikası eklendi. Üretim workflow'u ücretsiz erişim yoluna kilitlendi.
- [x] Başarılı AI sahneleri SHA-256, süre ve 9:16 kontrolleriyle checkpoint'e kaydediliyor.
- [x] Başarısız üretimden sonra sahne checkpoint'i artifact üzerinden geri yüklenebiliyor.
- [x] Agnes kuyruk/ağ hataları için en fazla iki otomatik devam denemesi eklendi.
- [x] 48 sahne, 4 dakikalık master ve dört Shorts için paket doğrulaması mevcut.
- [x] Günlük worker bugünün doğrulanmış paketini bulmadan yükleme yapmıyor.
- [x] Özel YouTube test yüklemesi ve işleme doğrulaması workflow'u mevcut.
- [x] Herkese açık worker, özel testten sonra açıkça ayarlanacak repository variable ile kilitlendi.
- [x] Build, kalite, syntax, test ve dependency audit kontrolleri CI'da çalışıyor.
- [ ] Vercel Production dağıtımı ve canlı API kontrolü tamamlanmalı.
- [ ] Agnes smoke test ve tam medya üretimi başarılı olmalı.
- [ ] Özel YouTube test yüklemesi işleme aşamasını başarıyla tamamlamalı.
- [ ] Kullanıcı onayıyla public-release repository variable açılmalı.

## Vercel Production ortam değişkenleri

Vercel → Project Settings → Environment Variables bölümünde Production hedefi için aşağıdakileri doğrula. Değerleri GitHub'a veya sohbetlere yazma:

- `APP_ACCESS_PASSWORD`
- `SESSION_SECRET`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (veya desteklenen Supabase secret key)
- `GEMINI_API_KEY`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_REDIRECT_URI` — üretim alan adındaki `/api/youtube/callback` ile birebir eşleşmeli
- `TOKEN_ENCRYPTION_SECRET`
- `AUTOMATION_SECRET`

## GitHub Actions secrets ve variables

**Repository secrets:**
- `AUTOMATION_SECRET` — Vercel Production'daki değerle aynı.
- `AGNES_API_KEY` — Agnes Video API erişimi.

**Repository variable:**
- `CRAFTORIA_PUBLIC_RELEASE_APPROVED` — yalnızca özel YouTube test yüklemesi ve işleme doğrulandıktan sonra `true` yapılmalı. Değişken yoksa veya `true` değilse public worker güvenli biçimde atlanır.

## Canlı doğrulama sırası

1. Vercel Production deployment durumunun Ready olduğunu ve `/api/health` yanıtının sağlıklı olduğunu doğrula.
2. Supabase migration'larının güncel olduğunu ve RLS/service-role erişiminin doğru yapılandırıldığını doğrula.
3. Google OAuth ile doğru YouTube kanalını bağla; `youtube.force-ssl` ve `yt-analytics.readonly` izinlerini doğrula.
4. Agnes smoke testini çalıştır. Başarısızsa 503 kuyruk yoğunluğu gibi geçici hatalarda retry sisteminin davranışını kontrol et.
5. Agnes tam üretim workflow'unu çalıştır. 48 sahnenin, manifestin, 4 dakikalık master'ın ve dört 60 saniyelik Shorts'un artifact içinde bulunduğunu doğrula.
6. Private YouTube upload testini üretim run ID'siyle çalıştır. Tek ana video `private` olarak yüklenmeli, doğru kanala ait olmalı ve YouTube processing durumu `succeeded` olmalı.
7. Bu doğrulamalar tamamlandıktan sonra kullanıcının açık onayıyla `CRAFTORIA_PUBLIC_RELEASE_APPROVED=true` repository variable'ını oluştur.
8. Günlük üretim ve worker schedule'larının çalıştığını, worker'ın yalnızca aynı İstanbul takvim gününe ait başarılı artifact'i kullandığını doğrula.
9. Analytics/Reporting workflow'unun başarılı HTTP yanıtını ve Supabase kayıtlarını kontrol et. İlk CTR raporunun hazırlanması gecikebilir.

## Güvenli yayın ve maliyet ilkeleri

- Public worker; otomasyon etkinliği, pipeline hazır durumu, `visibility=public`, açık repository variable ve bugünün doğrulanmış artifact'i birlikte sağlanmadan çalışmaz.
- Özel test doğrulanmadan herkese açık YouTube yüklemesi yapılmaz.
- Başarısız veya eksik üretim paketinde dünkü medya kullanılmaz.
- Agnes'in ücretsiz kotası sınırsız değildir; günlük 48 sahnelik üretim öncesi güncel hesap kotası kontrol edilmelidir.
- Ücretli/alternatif video sağlayıcıları üretim workflow'unda seçilemez ve otomatik fallback yoktur.
- CI başarısı, video üretimi, YouTube yüklemesi, YouTube işleme veya public yayın başarısı anlamına gelmez.

