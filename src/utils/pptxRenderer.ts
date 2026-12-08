import JSZip from 'jszip';

export interface PptxTextRun {
  text: string;
  bold: boolean;
  italic: boolean;
  fontSizePt: number;
  color: string | null;
}

export interface PptxTextParagraph {
  align: 'left' | 'center' | 'right' | 'justify';
  runs: PptxTextRun[];
}

export interface PptxVisualElement {
  kind: 'image' | 'text' | 'shape';
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  rotDeg: number;
  flipH: boolean;
  flipV: boolean;
  imageUrl?: string;
  fillColor?: string | null;
  paragraphs?: PptxTextParagraph[];
}

export interface PptxVisualSlide {
  slideNumber: number;
  widthPt: number;
  heightPt: number;
  bgColor: string;
  bgImageUrl?: string;
  elements: PptxVisualElement[];
}

const EMU_PER_PT = 12700;

function parseXml(xmlStr: string): Document {
  return new DOMParser().parseFromString(xmlStr, 'application/xml');
}

function getLocalChildren(el: Element, localName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < el.children.length; i++) {
    const c = el.children[i];
    if (c.localName === localName) out.push(c);
  }
  return out;
}

function findFirstLocal(root: Element | Document, localName: string): Element | null {
  const all = root.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    if (all[i].localName === localName) return all[i];
  }
  return null;
}

function resolveZipTarget(baseDir: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = `${baseDir}/${target}`.split('/');
  const stack: string[] = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') stack.pop();
    else stack.push(p);
  }
  return stack.join('/');
}

function extractColorFromFill(container: Element | null): string | null {
  if (!container) return null;
  const solid =
    container.localName === 'solidFill' ? container : findFirstLocal(container, 'solidFill');
  if (!solid) return null;
  const srgb = findFirstLocal(solid, 'srgbClr');
  if (srgb) {
    const val = srgb.getAttribute('val');
    if (val && /^[0-9a-fA-F]{6}$/.test(val)) return `#${val}`;
  }
  const scheme = findFirstLocal(solid, 'schemeClr');
  if (scheme) {
    const v = scheme.getAttribute('val') || '';
    if (v === 'lt1' || v === 'bg1') return '#FFFFFF';
    if (v === 'dk1' || v === 'tx1') return '#111827';
    if (v === 'lt2' || v === 'bg2') return '#F3F4F6';
    if (v === 'dk2' || v === 'tx2') return '#1F2937';
  }
  return null;
}

function parseTransform(el: Element) {
  const xfrm = findFirstLocal(el, 'xfrm');
  if (!xfrm) return null;
  const off = findFirstLocal(xfrm, 'off');
  const ext = findFirstLocal(xfrm, 'ext');
  if (!off || !ext) return null;
  const x = Number(off.getAttribute('x') || 0);
  const y = Number(off.getAttribute('y') || 0);
  const cx = Number(ext.getAttribute('cx') || 0);
  const cy = Number(ext.getAttribute('cy') || 0);
  const rotRaw = Number(xfrm.getAttribute('rot') || 0);
  const flipH = xfrm.getAttribute('flipH') === '1' || xfrm.getAttribute('flipH') === 'true';
  const flipV = xfrm.getAttribute('flipV') === '1' || xfrm.getAttribute('flipV') === 'true';
  return { x, y, cx, cy, rotDeg: rotRaw / 60000, flipH, flipV };
}

function mimeForMedia(zipPath: string): string {
  const lower = zipPath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'application/octet-stream';
}

export async function parsePptxVisualSlides(buffer: ArrayBuffer): Promise<{
  slides: PptxVisualSlide[];
  cleanup: () => void;
}> {
  const zip = await JSZip.loadAsync(buffer);
  const createdUrls: string[] = [];
  const mediaUrlCache = new Map<string, string>();

  async function getMediaObjectUrl(zipPath: string): Promise<string | undefined> {
    if (mediaUrlCache.has(zipPath)) return mediaUrlCache.get(zipPath);
    const entry = zip.file(zipPath);
    if (!entry) return undefined;
    const blobData = await entry.async('arraybuffer');
    const blob = new Blob([blobData], { type: mimeForMedia(zipPath) });
    const objUrl = URL.createObjectURL(blob);
    createdUrls.push(objUrl);
    mediaUrlCache.set(zipPath, objUrl);
    return objUrl;
  }

  // 1. Read exact slide size from ppt/presentation.xml (default 16:9 widescreen)
  let slideCx = 12192000;
  let slideCy = 6858000;
  const presFile = zip.file('ppt/presentation.xml');
  if (presFile) {
    const presDoc = parseXml(await presFile.async('string'));
    const sldSz = findFirstLocal(presDoc, 'sldSz');
    if (sldSz) {
      const cx = Number(sldSz.getAttribute('cx') || 0);
      const cy = Number(sldSz.getAttribute('cy') || 0);
      if (cx > 0 && cy > 0) {
        slideCx = cx;
        slideCy = cy;
      }
    }
  }

  const widthPt = slideCx / EMU_PER_PT;
  const heightPt = slideCy / EMU_PER_PT;

  // 2. Find ordered slides
  const slideEntries = Object.keys(zip.files)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
      const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
      return na - nb;
    });

  async function parseRels(relsPath: string, baseDir: string): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const relFile = zip.file(relsPath);
    if (!relFile) return map;
    const relDoc = parseXml(await relFile.async('string'));
    const rels = relDoc.getElementsByTagName('*');
    for (let i = 0; i < rels.length; i++) {
      if (rels[i].localName === 'Relationship') {
        const id = rels[i].getAttribute('Id');
        const target = rels[i].getAttribute('Target');
        if (id && target && !target.startsWith('http')) {
          map.set(id, resolveZipTarget(baseDir, target));
        }
      }
    }
    return map;
  }

  async function extractBgFromDoc(
    doc: Document,
    rels: Map<string, string>
  ): Promise<{ bgColor?: string; bgImageUrl?: string }> {
    const bg = findFirstLocal(doc, 'bg');
    if (!bg) return {};
    const bgPr = findFirstLocal(bg, 'bgPr');
    if (!bgPr) return {};

    const blipFill = findFirstLocal(bgPr, 'blipFill');
    if (blipFill) {
      const blip = findFirstLocal(blipFill, 'blip');
      const rId =
        blip?.getAttribute('r:embed') ||
        blip?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
      if (rId && rels.has(rId)) {
        const url = await getMediaObjectUrl(rels.get(rId)!);
        if (url) return { bgImageUrl: url };
      }
    }
    const col = extractColorFromFill(bgPr);
    if (col) return { bgColor: col };
    return {};
  }

  const slides: PptxVisualSlide[] = [];

  for (let sIdx = 0; sIdx < slideEntries.length; sIdx++) {
    const slidePath = slideEntries[sIdx];
    const slideName = slidePath.split('/').pop()!;
    const rels = await parseRels(`ppt/slides/_rels/${slideName}.rels`, 'ppt/slides');
    const slideDoc = parseXml(await zip.file(slidePath)!.async('string'));

    // Background (slide -> fallback layout -> white)
    let bgInfo = await extractBgFromDoc(slideDoc, rels);
    if (!bgInfo.bgColor && !bgInfo.bgImageUrl) {
      for (const target of rels.values()) {
        if (target.includes('slideLayouts/')) {
          const lf = zip.file(target);
          if (lf) {
            const layoutName = target.split('/').pop()!;
            const layoutRels = await parseRels(
              `ppt/slideLayouts/_rels/${layoutName}.rels`,
              'ppt/slideLayouts'
            );
            bgInfo = await extractBgFromDoc(parseXml(await lf.async('string')), layoutRels);
            if (bgInfo.bgColor || bgInfo.bgImageUrl) break;
          }
        }
      }
    }

    const elements: PptxVisualElement[] = [];

    async function collectShapes(
      parent: Element,
      grpScale?: {
        offX: number;
        offY: number;
        cx: number;
        cy: number;
        chOffX: number;
        chOffY: number;
        chCx: number;
        chCy: number;
      }
    ) {
      for (let i = 0; i < parent.children.length; i++) {
        const node = parent.children[i];
        const tag = node.localName;

        if (tag === 'grpSp') {
          const grpSpPr = getLocalChildren(node, 'grpSpPr')[0];
          const xfrm = grpSpPr ? findFirstLocal(grpSpPr, 'xfrm') : null;
          const off = xfrm ? findFirstLocal(xfrm, 'off') : null;
          const ext = xfrm ? findFirstLocal(xfrm, 'ext') : null;
          const chOff = xfrm ? findFirstLocal(xfrm, 'chOff') : null;
          const chExt = xfrm ? findFirstLocal(xfrm, 'chExt') : null;
          if (off && ext && chOff && chExt) {
            await collectShapes(node, {
              offX: Number(off.getAttribute('x') || 0),
              offY: Number(off.getAttribute('y') || 0),
              cx: Number(ext.getAttribute('cx') || slideCx),
              cy: Number(ext.getAttribute('cy') || slideCy),
              chOffX: Number(chOff.getAttribute('x') || 0),
              chOffY: Number(chOff.getAttribute('y') || 0),
              chCx: Number(chExt.getAttribute('cx') || slideCx) || slideCx,
              chCy: Number(chExt.getAttribute('cy') || slideCy) || slideCy,
            });
          } else {
            await collectShapes(node, grpScale);
          }
          continue;
        }

        if (tag !== 'pic' && tag !== 'sp') continue;

        const spPr = getLocalChildren(node, 'spPr')[0];
        if (!spPr) continue;
        const t = parseTransform(spPr);
        if (!t || t.cx <= 0 || t.cy <= 0) continue;

        let absX = t.x;
        let absY = t.y;
        let absCx = t.cx;
        let absCy = t.cy;
        if (grpScale) {
          absX = grpScale.offX + ((t.x - grpScale.chOffX) / grpScale.chCx) * grpScale.cx;
          absY = grpScale.offY + ((t.y - grpScale.chOffY) / grpScale.chCy) * grpScale.cy;
          absCx = (t.cx / grpScale.chCx) * grpScale.cx;
          absCy = (t.cy / grpScale.chCy) * grpScale.cy;
        }

        const xPct = (absX / slideCx) * 100;
        const yPct = (absY / slideCy) * 100;
        const wPct = (absCx / slideCx) * 100;
        const hPct = (absCy / slideCy) * 100;

        if (tag === 'pic') {
          const blip = findFirstLocal(node, 'blip');
          const rId =
            blip?.getAttribute('r:embed') ||
            blip?.getAttributeNS(
              'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
              'embed'
            );
          if (rId && rels.has(rId)) {
            const imgUrl = await getMediaObjectUrl(rels.get(rId)!);
            if (imgUrl) {
              elements.push({
                kind: 'image',
                xPct,
                yPct,
                wPct,
                hPct,
                rotDeg: t.rotDeg,
                flipH: t.flipH,
                flipV: t.flipV,
                imageUrl: imgUrl,
              });
            }
          }
          continue;
        }

        // Shape or TextBox (<p:sp>)
        const fillColor = extractColorFromFill(spPr);
        const txBody = getLocalChildren(node, 'txBody')[0];
        const paragraphs: PptxTextParagraph[] = [];

        if (txBody) {
          const pNodes = getLocalChildren(txBody, 'p');
          for (const pNode of pNodes) {
            const pPr = getLocalChildren(pNode, 'pPr')[0];
            const algnAttr = pPr?.getAttribute('algn') || 'l';
            const align: PptxTextParagraph['align'] =
              algnAttr === 'ctr'
                ? 'center'
                : algnAttr === 'r'
                ? 'right'
                : algnAttr === 'just'
                ? 'justify'
                : 'left';

            const defRPr = pPr ? findFirstLocal(pPr, 'defRPr') : null;
            const runs: PptxTextRun[] = [];

            for (let rIdx = 0; rIdx < pNode.children.length; rIdx++) {
              const child = pNode.children[rIdx];
              if (child.localName === 'br') {
                runs.push({ text: '\n', bold: false, italic: false, fontSizePt: 18, color: null });
                continue;
              }
              if (child.localName !== 'r' && child.localName !== 'fld') continue;
              const tNode = getLocalChildren(child, 't')[0];
              const text = tNode?.textContent || '';
              if (!text) continue;

              const rPr = getLocalChildren(child, 'rPr')[0] || defRPr;
              const szRaw = Number(rPr?.getAttribute('sz') || defRPr?.getAttribute('sz') || 0);
              const fontSizePt = szRaw > 0 ? szRaw / 100 : 18;
              const bold = rPr?.getAttribute('b') === '1' || rPr?.getAttribute('b') === 'true';
              const italic = rPr?.getAttribute('i') === '1' || rPr?.getAttribute('i') === 'true';
              const color = extractColorFromFill(rPr) || extractColorFromFill(defRPr);

              runs.push({ text, bold, italic, fontSizePt, color });
            }

            if (runs.length > 0) {
              paragraphs.push({ align, runs });
            }
          }
        }

        if (paragraphs.length > 0) {
          elements.push({
            kind: 'text',
            xPct,
            yPct,
            wPct,
            hPct,
            rotDeg: t.rotDeg,
            flipH: t.flipH,
            flipV: t.flipV,
            fillColor,
            paragraphs,
          });
        } else if (fillColor) {
          elements.push({
            kind: 'shape',
            xPct,
            yPct,
            wPct,
            hPct,
            rotDeg: t.rotDeg,
            flipH: t.flipH,
            flipV: t.flipV,
            fillColor,
          });
        }
      }
    }

    const spTree = findFirstLocal(slideDoc, 'spTree');
    if (spTree) {
      await collectShapes(spTree);
    }

    slides.push({
      slideNumber: sIdx + 1,
      widthPt,
      heightPt,
      bgColor: bgInfo.bgColor || '#FFFFFF',
      bgImageUrl: bgInfo.bgImageUrl,
      elements,
    });
  }

  return {
    slides,
    cleanup: () => {
      for (const u of createdUrls) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      }
    },
  };
}
