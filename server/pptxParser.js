import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

function decodeXmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)));
}

/**
 * Extracts ordered slides (titles, paragraphs, and embedded media image references)
 * from a .pptx file cleanly in pure JavaScript (zero native/LibreOffice dependencies).
 */
export async function parsePptxSlides(filePath) {
  const buffer = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buffer);

  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
      const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
      return na - nb;
    });

  const slides = [];

  for (let i = 0; i < slideNames.length; i++) {
    const slideName = slideNames[i];
    const xml = await zip.files[slideName].async('text');

    // Extract text paragraphs (<a:p> ... <a:t>...</a:t> ... </a:p>)
    const paragraphs = [];
    const pMatches = xml.match(/<a:p\b[\s\S]*?<\/a:p>/g) || [];
    for (const pXml of pMatches) {
      const tMatches = [...pXml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)];
      const line = tMatches.map((m) => decodeXmlEntities(m[1])).join('').trim();
      if (line) paragraphs.push(line);
    }

    // Parse slide relationships to find embedded images (ppt/media/*)
    const relsPath = slideName.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels';
    const images = [];
    if (zip.files[relsPath]) {
      const relsXml = await zip.files[relsPath].async('text');
      const relMatches = [...relsXml.matchAll(/Target="([^"]*media\/([^"]+))"/g)];
      for (const m of relMatches) {
        const mediaFile = path.basename(m[2]);
        const ext = path.extname(mediaFile).toLowerCase();
        if (['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(ext)) {
          images.push(mediaFile);
        }
      }
    }

    const title = paragraphs[0] || `Slayt ${i + 1}`;
    const bullets = paragraphs.slice(1);

    slides.push({
      slideNumber: i + 1,
      title,
      bullets,
      images: [...new Set(images)],
    });
  }

  return slides;
}

export async function readPptxMedia(filePath, mediaName) {
  const safeName = path.basename(mediaName);
  const buffer = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buffer);
  const entry = zip.files[`ppt/media/${safeName}`];
  if (!entry) return null;
  const data = await entry.async('nodebuffer');
  const ext = path.extname(safeName).toLowerCase();
  const mimeMap = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
  };
  return { data, mimeType: mimeMap[ext] || 'application/octet-stream' };
}
