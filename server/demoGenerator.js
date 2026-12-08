import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import JSZip from 'jszip';

export function generateDemoJpg(filePath, seed = 1) {
  const width = 960;
  const height = 640;
  const data = Buffer.alloc(width * height * 4);

  let s = (seed * 2654435761) >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    data[idx] = 247;
    data[idx + 1] = 248;
    data[idx + 2] = 245;
    data[idx + 3] = 255;
  }

  const px = (x, y, r, g, b, a = 1) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || xi >= width || yi < 0 || yi >= height) return;
    const idx = (yi * width + xi) * 4;
    if (a >= 1) {
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
    } else {
      data[idx] = Math.round(data[idx] * (1 - a) + r * a);
      data[idx + 1] = Math.round(data[idx + 1] * (1 - a) + g * a);
      data[idx + 2] = Math.round(data[idx + 2] * (1 - a) + b * a);
    }
  };

  const rect = (x0, y0, w, h, r, g, b, a = 1) => {
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(height, Math.ceil(y0 + h)); y++) {
      for (let x = Math.max(0, Math.floor(x0)); x < Math.min(width, Math.ceil(x0 + w)); x++) {
        px(x, y, r, g, b, a);
      }
    }
  };

  const circle = (cx, cy, rad, r, g, b, a = 1) => {
    const r2 = rad * rad;
    for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y++) {
      for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad); x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) px(x, y, r, g, b, a);
      }
    }
  };

  const ring = (cx, cy, rad, r, g, b, t = 1.6) => {
    for (let y = Math.floor(cy - rad - t); y <= Math.ceil(cy + rad + t); y++) {
      for (let x = Math.floor(cx - rad - t); x <= Math.ceil(cx + rad + t); x++) {
        if (Math.abs(Math.hypot(x - cx, y - cy) - rad) <= t * 0.6) px(x, y, r, g, b, 0.85);
      }
    }
  };

  const line = (x1, y1, x2, y2, r, g, b, t = 2, a = 1) => {
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1);
    for (let i = 0; i <= steps; i++) {
      const k = i / steps;
      circle(x1 + (x2 - x1) * k, y1 + (y2 - y1) * k, t / 2, r, g, b, a);
    }
  };

  // Site lawn base
  rect(48, 48, 660, 544, 215, 236, 222, 0.92);
  // Contour rings
  const cx = 240 + rand() * 240;
  const cy = 200 + rand() * 200;
  for (let i = 1; i <= 6; i++) ring(cx, cy, i * 38, 154, 186, 166, 1.1);

  // Pond
  const pondX = 160 + rand() * 340;
  const pondY = 160 + rand() * 260;
  const pondR = 54 + rand() * 36;
  circle(pondX, pondY, pondR, 126, 198, 224, 0.9);
  circle(pondX + 36, pondY + 14, pondR * 0.68, 126, 198, 224, 0.9);
  ring(pondX, pondY, pondR, 56, 128, 158, 2);

  // Plaza
  const plX = 120 + rand() * 280;
  const plY = 110 + rand() * 240;
  rect(plX, plY, 160, 100, 238, 226, 208, 0.95);

  // Curved walkway
  line(48, 180 + rand() * 140, plX + 80, plY + 50, 250, 246, 238, 14, 0.95);
  line(plX + 80, plY + 50, pondX, pondY + pondR + 12, 250, 246, 238, 14, 0.95);
  line(pondX, pondY + pondR + 12, 708, 380 + rand() * 120, 250, 246, 238, 14, 0.95);

  // Trees
  const greens = [
    [22, 101, 52],
    [34, 139, 84],
    [74, 168, 108],
    [116, 188, 124],
    [217, 119, 6],
  ];
  for (let i = 0; i < 36; i++) {
    const tx = 72 + rand() * 610;
    const ty = 72 + rand() * 495;
    const tr = 11 + rand() * 18;
    const c = greens[Math.floor(rand() * greens.length)];
    circle(tx + 4, ty + 4, tr, 15, 23, 42, 0.12);
    circle(tx, ty, tr, c[0], c[1], c[2], 0.84);
    ring(tx, ty, tr, 20, 62, 42, 1.2);
  }

  // Right Legend Panel
  rect(732, 48, 180, 544, 255, 255, 255, 1);
  rect(732, 48, 180, 64, 15, 81, 50, 1);
  rect(748, 70, 100, 7, 187, 247, 208, 1);
  rect(748, 86, 132, 4, 255, 255, 255, 0.8);

  greens.forEach((c, idx) => {
    const ly = 136 + idx * 36;
    rect(748, ly, 24, 18, c[0], c[1], c[2], 1);
    rect(784, ly + 4, 102, 5, 71, 85, 105, 1);
    rect(784, ly + 12, 68, 3, 148, 163, 184, 1);
  });

  const encoded = jpeg.encode({ data, width, height }, 85);
  fs.writeFileSync(filePath, encoded.data);
  return encoded.data.length;
}

function asciiSafe(str) {
  const map = {
    ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I',
    ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U',
  };
  return String(str)
    .replace(/[çÇğĞıİöÖşŞüÜ]/g, (c) => map[c] || c)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export function generateDemoPdf(filePath, title = 'Peyzaj Mimarligi Demo Pafta') {
  const pages = [
    {
      h: 'SAYFA 1 / 3 - KONSEPT VE ALAN ANALIZI',
      sub: title,
      lines: [
        'Cankiri Karatekin Universitesi - Peyzaj Mimarligi Demo PDF',
        '1. Alan analizi, topografya ve gunes-ruzgar koridorlari.',
        '2. Ana yaya sirkulasyonu ve engelsiz erisilebilirlik kurgusu.',
        '3. Yagmur suyu hasadi ve gecirimli zemin kararları.',
      ],
    },
    {
      h: 'SAYFA 2 / 3 - BITKISEL TASARIM PLANI',
      sub: 'Kurakcil Peyzaj (Xeriscape) Tur Secimi',
      lines: [
        '1. Agac katmani: Pinus nigra, Platanus orientalis, Acer.',
        '2. Cali ve yer ortucu: Lavandula, Berberis, Festuca glauca.',
        '3. Dort mevsim renk ve doku gecisi saglayan dikim semasi.',
        '4. Sulama ihtiyacini azaltan malclama ve damla sulama sistemi.',
      ],
    },
    {
      h: 'SAYFA 3 / 3 - KESIT VE DONATI DETAYLARI',
      sub: '1/200 A-A Kesiti ve Kent Mobilyalari',
      lines: [
        '1. Amfi oturma basamaklari ve golgelikli ahsap pergola.',
        '2. Su aynasi cevresinde dogal tas oturma sekileri.',
        '3. Solar LED yaya yolu aydinlatma ve yonlendirme tabelalari.',
        '4. Anonim degerlendirme icin isim bilgisi icermez.',
      ],
    },
  ];

  const objects = [];
  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ');
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>\nendobj\n`);
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');

  pages.forEach((p, idx) => {
    const pObj = 5 + idx * 2;
    const cObj = 6 + idx * 2;
    let st = '';
    st += '0.06 0.32 0.20 rg\n0 735 595 107 re f\n';
    st += '1 1 1 rg\nBT\n/F2 14 Tf\n44 795 Td\n(' + asciiSafe(p.h) + ') Tj\n';
    st += '/F1 11 Tf\n0 -24 Td\n(' + asciiSafe(p.sub) + ') Tj\nET\n';
    st += '0.1 0.14 0.12 rg\nBT\n/F1 11.5 Tf\n44 670 Td\n';
    for (const l of p.lines) st += '(' + asciiSafe(l) + ') Tj\n0 -30 Td\n';
    st += 'ET\n';
    st += '0.92 0.96 0.93 rg\n44 210 507 240 re f\n';
    st += '0.06 0.32 0.20 RG\n1.5 w\n44 210 507 240 re S\n';
    st += '0.2 0.55 0.35 rg\n90 270 110 110 re f\n235 250 130 140 re f\n';
    st += '0.42 0.72 0.85 rg\n395 270 115 100 re f\n';

    objects.push(
      `${pObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${cObj} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>\nendobj\n`
    );
    objects.push(
      `${cObj} 0 obj\n<< /Length ${Buffer.byteLength(st, 'utf8')} >>\nstream\n${st}endstream\nendobj\n`
    );
  });

  let pdf = '%PDF-1.4\n';
  const offs = [0];
  for (const o of objects) {
    offs.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += o;
  }
  const xref = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const buf = Buffer.from(pdf, 'utf8');
  fs.writeFileSync(filePath, buf);
  return buf.length;
}

export async function generateDemoPptx(filePath, title = 'Peyzaj Mimarlığı Demo Sunumu') {
  const zip = new JSZip();
  const slides = [
    {
      title,
      body: [
        'Çankırı Karatekin Üniversitesi — Peyzaj Mimarlığı',
        '1/500 Kentsel Açık Alan ve Yeşil Koridor Önerisi',
        'Anonim Akran Değerlendirmesi İçin Hazırlanmıştır',
      ],
    },
    {
      title: 'Mekânsal Kurgu ve Sirkülasyon',
      body: [
        'Ana yaya aksı ve bisiklet yolu kesintisiz kurgulandı.',
        'Merkezi amfi, su aynası ve gölgeleme alanları oluşturuldu.',
        'Tüm alan engelsiz (%4 maks. eğim) erişime uygundur.',
      ],
    },
    {
      title: 'Bitkisel Tasarım & Ekolojik Yaklaşım',
      body: [
        'İç Anadolu iklimine dayanıklı kurakçıl bitki türleri seçildi.',
        'Yağmur suyu hasadı ve geçirgen kaplamalar uygulandı.',
        'Dört mevsim renk ve doku dengesi sağlandı.',
      ],
    },
  ];

  const esc = (s) =>
    String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  slides.forEach((sl, idx) => {
    const ps = [
      `<a:p><a:r><a:rPr b="1"/><a:t>${esc(sl.title)}</a:t></a:r></a:p>`,
      ...sl.body.map((b) => `<a:p><a:r><a:t>${esc(b)}</a:t></a:r></a:p>`),
    ].join('');
    zip.file(
      `ppt/slides/slide${idx + 1}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:bodyPr/>${ps}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
    );
  });

  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  fs.writeFileSync(filePath, buf);
  return buf.length;
}
