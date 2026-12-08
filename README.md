---
title: NotVer CAKU
emoji: 🌿
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---

# NotVer ÇAKÜ — Anonim Akran Değerlendirme Sistemi

Çankırı Karatekin Üniversitesi Peyzaj Mimarlığı için gerçek zamanlı (WebSocket) ödev yükleme ve anonim akran puanlama platformu.

## Giriş Bilgileri

- **Öğretmen Girişi (`/giris/ogretmen`):** Vercel **Settings → Environment Variables** üzerinden `TEACHER_USERNAME` ve `TEACHER_PASSWORD` tanımlayarak istediğiniz zaman değiştirebilirsiniz.
- **Öğrenci Girişi (`/giris`):** Öğrenci numarası + öğretmenin tahtaya yazdığı 6 haneli **Oylama Numarası**.

## Özellikler

- Tekli veya 2–3+ kişilik **grup projesi** yükleme (dosya adındaki numaralardan otomatik öğrenci tanıma)
- **PDF, JPG, JPEG ve PPTX** (LibreOffice / PowerPoint ile birebir slayt önizleme)
- Opsiyonel **İlk Sayfayı / Kapağı Gizle** seçeneği
- **Tek Cihaz Kilidi**, **Olimpik Ortalama**, **Şüpheli Oy Tespiti**
- ÇAKÜ harf notu sistemi (`A1–A3`, `B1–B3`, `C1–C3`, `F3`) ve renkli çok sekmeli **`.xlsx` Excel** çıktısı

## Yerelde Çalıştırma

```bash
npm install
npm run build
npm start   # http://localhost:3000
```
