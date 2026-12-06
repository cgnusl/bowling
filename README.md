# NEON BOWL · Telefonla Bowling

Tablet (veya TV / bilgisayar) pisti gösterir, **telefonlar kumanda** olur.
Telefonundan topu yukarı doğru savurursun; kukalar tablette gerçek fizikle devrilir,
skor standart 10 frame bowling kurallarına göre tutulur. 4 oyuncuya kadar aynı anda.

Harici model, ses dosyası veya CDN yok. Sadece **Node.js** gerekir.
Fizik ve skor sunucuda çalışır, tablet yalnızca çizer — böylece tüm telefonlar aynı anda oynayabilir.

---

## 1. Çalıştırma

### Yayında (Render)

Site: **https://bowling-ydv6.onrender.com**

- Tablet: `https://bowling-ydv6.onrender.com`
- Telefon: `https://bowling-ydv6.onrender.com/t`
- Telefonlar ekrandaki QR'ı okutur; kod otomatik gelir.

Telefonların açacağı adres artık **IP değil, alan adı**. Yayın adresi `render.yaml`
ve `PUBLIC_HOST` ile sabitlendi; TLS'i Render sonlandırdığı için sallayarak atma
(ivmeölçer) doğrudan çalışır, sertifika uyarısı çıkmaz.

Yeniden dağıtmak için: Render'da servisi güncelle veya depoyu push et. Ortam değişkenleri:

| Değişken | Varsayılan | Açıklama |
| --- | --- | --- |
| `PUBLIC_HOST` | `bowling-ydv6.onrender.com` | QR/telefon adresinin alan adı |
| `PUBLIC_URL` | `https://<PUBLIC_HOST>` | Tam adres (şema dahil) |
| `USE_PUBLIC` | `1` | `0` yapınca yerel ağ IP'sine döner |
| `PORT` | `8080` | Render bunu kendi verir |

### Yerel ağda (internet yok)

1. [Node.js](https://nodejs.org) kurulu olsun (LTS yeterli).
2. `start.bat` dosyasına çift tıkla.
   - Alternatif: klasörde terminal aç, `npm install` sonra `node server.js` yaz.
3. Aynı Wi-Fi'daki telefonlar için yerel moda geç:

   ```powershell
   $env:USE_PUBLIC=0; node server.js
   ```

   Konsolda telefon adresi IP olarak yazar (`https://192.168.x.x:8440/t`).

> Yerel modda HTTPS kendinden imzalıdır: telefonda bir kez
> **"Gelişmiş → Devam et / Yine de git"** deyip geç. HTTPS açılmazsa sunucu
> otomatik HTTP'ye döner; savurma yine çalışır.

---

## 2. Nasıl oynanır

| Ekran | Ne yapar |
| --- | --- |
| **Tablet** (`/`) | 3D pist, kukalar, skor tablosu, oda kodu ve QR |
| **Telefon** (`/t`) | Odaya katılır, sırası gelince topu savurur |

- Telefonda ismini yaz, oda kodunu gir (QR ile açtıysan kod otomatik gelir) → **Odaya Katıl**.
- Tablet ekranında oyuncular görünür → **Oyunu Başlat**.
- Sıran gelen telefonda "SIRA SENDE" yazar. İki şekilde atabilirsin:

  **A) Sallayarak (önerilen):** telefon ekranındaki **"Sallayarak at"** düğmesine bir kez bas
  (izin isterse **İzin Ver**). Sonra telefonu ileri doğru salla → top fırlar.
  - Sallama şiddeti = atış gücü (canlı güç çubuğunda görünür)
  - Telefonu sağa/sola **yatırarak** yönü belirle; mini pistte nişan çizgisi canlı güncellenir.
    Telefonu sonuna kadar yatırırsan top **en dıştaki kukayı** (7 / 10) vurur; oluk olmaz.

  **B) Savurarak:** parmağını aşağıdan yukarı savur.
  - **Yukarı ne kadar çok çekersen** → o kadar güçlü atış
  - **Sağa / sola kaydırma** → atış yönü
  - **Savururken kıvırma** → topun kavisi (spin)

- Telefondaki **kuka panosu** hangi kukaların ayakta (beyaz) hangilerinin düştüğünü (✕) canlı gösterir;
  üstünde "X ayakta · Y düştü" yazar. Pano tabletle **aynı yönden** bakar: 1 numaralı kuka en altta
  (sana en yakın), arka sıra (7–10) en üstte. Altında topun pistteki yeri ve nişan çizgisi görünür.

Tablet ile tek başına denemek için lobide **"Bu ekrandan oyna"** düğmesi var;
aynı savurma hareketini fare/dokunmatik ile yaparsın. Masaüstünde klavye de çalışır:
**Boşluk** (basılı tut = güç) + **sol/sağ ok** (yön).

### Oyunu duraklatma / bitirme

Oyun sırasında tabletin sağ üstündeki **"Duraklat"** düğmesi oyunu olduğu yerde durdurur
(kukalar, top ve skor donar; telefonlar kilitlenir). Duraklatma ekranından:

| Düğme | Ne yapar |
| --- | --- |
| **Devam Et** | Kaldığı yerden sürer |
| **Oyunu Bitir** | O anki skorlarla oyunu bitirir ve kazananı gösterir |
| **Lobiye Dön** | Oyunu sıfırlar, oyuncular kalır, yeni oyun için lobiye döner |

---

## 3. Kurallar ve skor

- 10 frame, her frame'de 2 atış (10. frame'de strike/spare hakkı).
- Strike → sonraki iki atış, spare → sonraki bir atış eklenir.
- 10. frame'de strike veya spare yaparsan **3. atış** hakkı doğar.
- Oyun sonunda toplam skora göre kazanan açıklanır (beraberlik destekli).
- **Yeniden Oyna** aynı oyuncularla hemen yeni oyun başlatır,
  **Oyuncuları Değiştir** lobiye döner.

Kopmalar:

- Telefonun bağlantısı koparsa aynı sayfayı yenilediğinde **aynı oyuncu olarak** geri girer.
- Sırası gelen telefon kopuksa tablette **"Sırayı atla"** düğmesi çıkar; 25 saniye sonra sunucu kendisi de atlar.
- Tablet sayfası yenilenirse oda 90 saniye canlı kalır; aynı oda kodu ve oyun durumu geri gelir.

---

## 4. OBS / canlı yayın

- Browser Source ekle → `http://localhost:8080`
- Tablet ekranı 16:9'dur. Dikey yayın (9:16) için tarayıcı penceresini dikey aç veya
  CSS ile `#stage` alanını kırp.
- Telefon sayfası ayrı bir cihazda açılır, yayına girmesi gerekmez.

---

## 5. Dosya yapısı

```
server.js          HTTP + HTTPS (yerelde 8440) sunucusu, oda yönetimi, QR, yeniden bağlanma
engine.js          Otoriter fizik (top/kuka çarpışması) + 10 frame skor + duraklatma
public/index.html  Tablet arayüzü
public/host.js     Three.js sahnesi, skor tablosu, ses sentezi, klavye kontrolü, duraklatma
public/controller.html / controller.js / controller.css   Telefon kumandası + sensör
certs/             Yerel modda otomatik üretilen kendinden imzalı HTTPS sertifikası
render.yaml        Render yayın yapılandırması (PUBLIC_HOST = bowling-ydv6.onrender.com)
tools/             Test araçları (sim, e2e, game2, flow, phone, shot, reconnect, hostresume,
                   sensor, pause, visual3/visual4)
```

Fizik motoru sabit 60 Hz, 4 alt adımla (240 Hz) çalışır; top hızı 6.6–10.6 m/s,
kuka kütlesi ve sürtünmesi gerçek değerlere yakın ayarlanmıştır. Strike için topun
"cebe" (1–3 kuka arası) girmesi gerekir; tam orta atış genelde 7–8 kuka bırakır.

---

## 6. Sorun giderme

| Sorun | Çözüm |
| --- | --- |
| Telefon "Sunucuya ulaşılamadı" diyor | Telefon ve tablet aynı Wi-Fi'da mı? Windows güvenlik duvarı Node.js'e izin veriyor mu? |
| QR okunmuyor | Adresi elle yaz: `https://<bilgisayar-ip>:8440/t` (ya da `http://<ip>:8080/t`) |
| Oda kodu bulunamadı | Tablet sayfası açık kalmalı; kapandıysa 90 saniye içinde yenile |
| Telefonda "HTTPS gerekli" yazıyor | HTTPS adresini (`https://...:8440/t`) kullan, http değil |
| Telefonda sertifika uyarısı | **Gelişmiş → Devam et**; kendinden imzalı sertifika normaldir |
| Sallayınca atmıyor | Düğmeye basıp izni ver; telefonu ileri geri **keskin** salla. Sensör yoksa savurma çalışır |
| Başka port | `set PORT=9090 && node server.js` (PowerShell: `$env:PORT=9090; node server.js`). HTTPS portu `PORT+360` |
| Ses gelmiyor | Telefonda/tablette ilk dokunuştan sonra ses açılır (tarayıcı kuralı) |
