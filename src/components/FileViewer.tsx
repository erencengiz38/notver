import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Maximize2,
  Minimize2,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatFileSize, getFileUrl, getPptxPdfUrl } from '../api';
import { SubmissionFile } from '../types';
import { parsePptxVisualSlides, PptxVisualSlide } from '../utils/pptxRenderer';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

interface FileViewerProps {
  files: SubmissionFile[];
  anonymousMode?: boolean;
  fillViewport?: boolean;
  hideFirstPage?: boolean;
}

export const FileViewer: React.FC<FileViewerProps> = ({
  files,
  anonymousMode = true,
  fillViewport = false,
  hideFirstPage = false,
}) => {
  const [activeFileIdx, setActiveFileIdx] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<any>(null);
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfTotalPages, setPdfTotalPages] = useState(0);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfScale, setPdfScale] = useState(1);

  const [pptxSlides, setPptxSlides] = useState<PptxVisualSlide[]>([]);
  const [pptxIndex, setPptxIndex] = useState(0);
  const [pptxLoading, setPptxLoading] = useState(false);
  const [pptxError, setPptxError] = useState<string | null>(null);
  const [pptxFallbackMode, setPptxFallbackMode] = useState(false);
  const pptxStageRef = useRef<HTMLDivElement | null>(null);
  const [pptxStageWidth, setPptxStageWidth] = useState(720);

  const [imgZoom, setImgZoom] = useState(1);
  const [imgRotate, setImgRotate] = useState(0);
  const [viewportTick, setViewportTick] = useState(0);

  useEffect(() => {
    let timer: number | undefined;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setViewportTick((t) => t + 1), 120);
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  const filesKey = files.map((f) => f.file_token).join(',');
  useEffect(() => {
    setActiveFileIdx(0);
  }, [filesKey]);

  const current = files[Math.min(activeFileIdx, Math.max(0, files.length - 1))];
  const isPdf = current?.file_ext === '.pdf' || current?.mime_type === 'application/pdf';
  const isPptx = current?.file_ext === '.pptx';
  const renderAsPdfCanvas = isPdf || (isPptx && !pptxFallbackMode);
  const url = current ? getFileUrl(current.file_token) : '';
  const pdfCanvasUrl = current
    ? isPptx
      ? getPptxPdfUrl(current.file_token)
      : url
    : '';

  useEffect(() => {
    setPptxFallbackMode(false);
  }, [current?.file_token]);

  // 1. PDF (or native server-rendered PPTX->PDF when PowerPoint/LibreOffice is available)
  useEffect(() => {
    if (!current || !renderAsPdfCanvas) {
      pdfDocRef.current = null;
      setPdfTotalPages(0);
      return;
    }
    let cancelled = false;
    setPdfLoading(true);
    setPdfError(null);
    setPdfPage(1);
    setPdfScale(1);

    const task = pdfjsLib.getDocument({ url: pdfCanvasUrl });
    task.promise
      .then((doc) => {
        if (cancelled) return;
        pdfDocRef.current = doc;
        setPdfTotalPages(doc.numPages);
        setPdfPage(hideFirstPage && doc.numPages > 1 ? 2 : 1);
        setPdfLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        if (isPptx) {
          // On Vercel (no PowerPoint/LibreOffice), switch smoothly to browser 16:9 OOXML canvas
          setPdfLoading(false);
          setPptxFallbackMode(true);
        } else {
          setPdfError('PDF yüklenemedi.');
          setPdfLoading(false);
        }
      });

    return () => {
      cancelled = true;
      task.destroy().catch(() => {});
    };
  }, [current?.file_token, renderAsPdfCanvas, isPptx, pdfCanvasUrl]);

  useEffect(() => {
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || !renderAsPdfCanvas || pdfTotalPages === 0) return;

    let cancelled = false;
    let renderTask: any = null;

    doc.getPage(pdfPage).then((page: any) => {
      if (cancelled) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const baseVp = page.getViewport({ scale: 1 });
      const containerW = canvas.parentElement?.clientWidth || window.innerWidth;
      const fitScale = Math.min(1.6, Math.max(0.4, (containerW - 8) / baseVp.width));
      const viewport = page.getViewport({ scale: fitScale * pdfScale });

      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderTask = page.render({ canvasContext: ctx, viewport });
      renderTask.promise.catch(() => {});
    });

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [pdfPage, pdfTotalPages, pdfScale, renderAsPdfCanvas, fullscreen, viewportTick]);

  // 2. Browser-side 16:9 Visual OOXML PPTX Renderer (used on Vercel / serverless!)
  useEffect(() => {
    if (!current || !isPptx || !pptxFallbackMode) {
      setPptxSlides([]);
      return;
    }
    let cancelled = false;
    let cleanupFn: (() => void) | null = null;
    setPptxLoading(true);
    setPptxError(null);
    setPptxIndex(0);
    setPdfScale(1);

    fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error('Sunum dosyası indirilemedi.');
        return res.arrayBuffer();
      })
      .then((buf) => parsePptxVisualSlides(buf))
      .then(({ slides, cleanup }) => {
        if (cancelled) {
          cleanup();
          return;
        }
        cleanupFn = cleanup;
        setPptxSlides(slides);
        setPptxIndex(hideFirstPage && slides.length > 1 ? 1 : 0);
        setPptxLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setPptxError(err.message || 'Slaytlar okunamadı.');
        setPptxLoading(false);
      });

    return () => {
      cancelled = true;
      if (cleanupFn) cleanupFn();
    };
  }, [current?.file_token, isPptx, pptxFallbackMode, url]);

  // Track rendered width of the 16:9 PPTX stage so text scales proportionally to slide width
  useEffect(() => {
    const el = pptxStageRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setPptxStageWidth(el.clientWidth);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pptxFallbackMode, pptxSlides.length, fullscreen, pdfScale, viewportTick]);

  useEffect(() => {
    setImgZoom(1);
    setImgRotate(0);
  }, [current?.file_token]);

  // If teacher toggles hideFirstPage live while student is viewing page/slide 1, jump to page/slide 2
  useEffect(() => {
    if (hideFirstPage && pdfTotalPages > 1 && pdfPage < 2) {
      setPdfPage(2);
    }
    if (hideFirstPage && pptxSlides.length > 1 && pptxIndex < 1) {
      setPptxIndex(1);
    }
  }, [hideFirstPage, pdfTotalPages, pdfPage, pptxSlides.length, pptxIndex]);

  if (!files || files.length === 0) {
    return (
      <div className="w-full bg-neutral-50 py-12 px-4 text-center text-sm text-neutral-500">
        Ekli dosya bulunmuyor.
      </div>
    );
  }

  const minPdfPage = hideFirstPage && pdfTotalPages > 1 ? 2 : 1;
  const visiblePdfPages = hideFirstPage && pdfTotalPages > 1 ? pdfTotalPages - 1 : pdfTotalPages;
  const visiblePdfPageNum = Math.max(1, pdfPage - minPdfPage + 1);

  const minPptxIdx = hideFirstPage && pptxSlides.length > 1 ? 1 : 0;
  const visiblePptxTotal =
    hideFirstPage && pptxSlides.length > 1 ? pptxSlides.length - 1 : pptxSlides.length;
  const visiblePptxNum = Math.max(1, pptxIndex - minPptxIdx + 1);

  const coverHiddenActive =
    (renderAsPdfCanvas && hideFirstPage && pdfTotalPages > 1) ||
    (isPptx && pptxFallbackMode && hideFirstPage && pptxSlides.length > 1);

  const displayName = anonymousMode
    ? current.anonymous_label
    : current.original_name || current.anonymous_label;

  const activeSlide = pptxSlides[Math.max(minPptxIdx, pptxIndex)];
  const ptScale = activeSlide ? pptxStageWidth / activeSlide.widthPt : 1;

  return (
    <div
      className={`w-full bg-[#1C2127] text-white flex flex-col overflow-hidden ${
        fullscreen
          ? 'fixed inset-0 z-50 h-screen'
          : fillViewport
          ? 'rounded-none md:rounded-lg h-[calc(100dvh-152px)] md:h-[calc(100dvh-170px)] min-h-[340px]'
          : 'rounded-none md:rounded-lg'
      }`}
    >
      {/* Quiet Functional Toolbar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#15191E] border-b border-white/10 text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-[11px] uppercase px-1.5 py-0.5 rounded bg-white/10 text-neutral-200 shrink-0">
            {current.file_ext.replace('.', '')}
          </span>
          <span className="truncate text-neutral-200">{displayName}</span>
          {coverHiddenActive && (
            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 shrink-0">
              Kapak gizli
            </span>
          )}
          <span className="text-neutral-400 font-mono hidden sm:inline shrink-0">
            {formatFileSize(current.size_bytes)}
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0 text-neutral-300">
          {(renderAsPdfCanvas || isPptx) && (
            <>
              <button
                type="button"
                onClick={() => setPdfScale((s) => Math.max(0.65, Number((s - 0.2).toFixed(2))))}
                className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
                title="Uzaklaştır"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPdfScale((s) => Math.min(2.4, Number((s + 0.2).toFixed(2))))}
                className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
                title="Yakınlaştır"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          {!isPdf && !isPptx && (
            <>
              <button
                type="button"
                onClick={() => setImgZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setImgZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setImgRotate((r) => (r + 90) % 360)}
                className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          {!(anonymousMode && hideFirstPage) && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="p-1.5 rounded hover:bg-white/10"
              title="Yeni sekmede aç"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            className="p-1.5 rounded hover:bg-white/10 cursor-pointer"
            title="Tam ekran"
          >
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Multi-file bar */}
      {files.length > 1 && (
        <div className="flex items-center gap-1 px-3 py-1.5 bg-[#191E24] border-b border-white/10 overflow-x-auto shrink-0">
          {files.map((f, idx) => (
            <button
              key={f.file_token}
              type="button"
              onClick={() => setActiveFileIdx(idx)}
              className={`px-2.5 py-1 rounded text-xs font-medium shrink-0 cursor-pointer ${
                idx === activeFileIdx
                  ? 'bg-white text-neutral-900'
                  : 'text-neutral-300 hover:bg-white/10'
              }`}
            >
              Dosya {idx + 1} ({f.file_ext.toUpperCase().replace('.', '')})
            </button>
          ))}
        </div>
      )}

      {/* Viewport */}
      <div
        className={`relative flex-1 overflow-auto flex items-center justify-center p-1 sm:p-3 ${
          fullscreen || fillViewport
            ? 'min-h-0'
            : 'min-h-[340px] max-h-[60vh] md:min-h-[460px] md:max-h-[560px]'
        }`}
      >
        {renderAsPdfCanvas && (
          <div className="w-full flex flex-col items-center justify-center">
            {pdfLoading ? (
              <div className="py-16 text-xs text-neutral-300">
                {isPptx ? 'Sunum hazırlanıyor…' : 'PDF yükleniyor…'}
              </div>
            ) : pdfError ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-sm text-neutral-300">{pdfError}</p>
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block px-3 py-1.5 rounded bg-white text-neutral-900 text-xs font-medium"
                >
                  Yeni sekmede aç
                </a>
              </div>
            ) : (
              <canvas
                ref={canvasRef}
                className="max-w-full h-auto bg-white block mx-auto shadow-md"
              />
            )}
          </div>
        )}

        {/* Positioned 16:9 Visual PPTX Slide Renderer (Browser-native, works on Vercel!) */}
        {isPptx && pptxFallbackMode && (
          <div className="w-full flex items-center justify-center">
            {pptxLoading ? (
              <div className="py-16 text-xs text-neutral-300 text-center">
                Sunum slaytları çiziliyor…
              </div>
            ) : pptxError ? (
              <div className="p-6 text-center text-sm text-neutral-300">{pptxError}</div>
            ) : activeSlide ? (
              <div
                ref={pptxStageRef}
                style={{
                  width: `${Math.min(100, 100 * pdfScale)}%`,
                  maxWidth: `${Math.round(960 * pdfScale)}px`,
                  aspectRatio: `${activeSlide.widthPt} / ${activeSlide.heightPt}`,
                  backgroundColor: activeSlide.bgColor,
                  backgroundImage: activeSlide.bgImageUrl
                    ? `url("${activeSlide.bgImageUrl}")`
                    : undefined,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                }}
                className="relative overflow-hidden shadow-lg mx-auto select-text"
              >
                {activeSlide.elements.map((el, idx) => {
                  const transforms: string[] = [];
                  if (el.rotDeg) transforms.push(`rotate(${el.rotDeg}deg)`);
                  if (el.flipH) transforms.push('scaleX(-1)');
                  if (el.flipV) transforms.push('scaleY(-1)');
                  const transformStyle = transforms.length > 0 ? transforms.join(' ') : undefined;

                  if (el.kind === 'image' && el.imageUrl) {
                    return (
                      <img
                        key={idx}
                        src={el.imageUrl}
                        alt=""
                        draggable={false}
                        style={{
                          position: 'absolute',
                          left: `${el.xPct}%`,
                          top: `${el.yPct}%`,
                          width: `${el.wPct}%`,
                          height: `${el.hPct}%`,
                          objectFit: 'fill',
                          transform: transformStyle,
                          transformOrigin: 'center center',
                        }}
                      />
                    );
                  }

                  if (el.kind === 'shape') {
                    return (
                      <div
                        key={idx}
                        style={{
                          position: 'absolute',
                          left: `${el.xPct}%`,
                          top: `${el.yPct}%`,
                          width: `${el.wPct}%`,
                          height: `${el.hPct}%`,
                          backgroundColor: el.fillColor || 'transparent',
                          transform: transformStyle,
                          transformOrigin: 'center center',
                        }}
                      />
                    );
                  }

                  return (
                    <div
                      key={idx}
                      style={{
                        position: 'absolute',
                        left: `${el.xPct}%`,
                        top: `${el.yPct}%`,
                        width: `${el.wPct}%`,
                        height: `${el.hPct}%`,
                        backgroundColor: el.fillColor || 'transparent',
                        transform: transformStyle,
                        transformOrigin: 'center center',
                        overflow: 'hidden',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                        padding: '1px 3px',
                      }}
                    >
                      {el.paragraphs?.map((p, pIdx) => (
                        <div
                          key={pIdx}
                          style={{
                            textAlign: p.align,
                            lineHeight: 1.2,
                            wordBreak: 'break-word',
                          }}
                        >
                          {p.runs.map((r, rIdx) => (
                            <span
                              key={rIdx}
                              style={{
                                fontSize: `${Math.max(8, r.fontSizePt * ptScale)}px`,
                                fontWeight: r.bold ? 700 : 400,
                                fontStyle: r.italic ? 'italic' : 'normal',
                                color: r.color || '#111827',
                                whiteSpace: 'pre-wrap',
                              }}
                            >
                              {r.text}
                            </span>
                          ))}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-sm text-neutral-400 text-center">Slayt bulunamadı.</div>
            )}
          </div>
        )}

        {!isPdf && !isPptx && (
          <div className="w-full h-full flex items-center justify-center overflow-auto">
            <img
              key={current.file_token}
              src={url}
              alt={displayName}
              style={{
                transform: `scale(${imgZoom}) rotate(${imgRotate}deg)`,
                transformOrigin: 'center center',
              }}
              className="max-w-full max-h-full object-contain transition-transform duration-150 select-none"
            />
          </div>
        )}
      </div>

      {/* Page / Slide Controls */}
      {(renderAsPdfCanvas && visiblePdfPages > 1) ||
      (isPptx && pptxFallbackMode && visiblePptxTotal > 1) ? (
        <div className="px-3 py-2 bg-[#15191E] border-t border-white/10 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled={renderAsPdfCanvas ? pdfPage <= minPdfPage : pptxIndex <= minPptxIdx}
            onClick={() =>
              renderAsPdfCanvas
                ? setPdfPage((p) => Math.max(minPdfPage, p - 1))
                : setPptxIndex((i) => Math.max(minPptxIdx, i - 1))
            }
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-white/10 hover:bg-white/15 text-white text-xs font-medium disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Önceki
          </button>

          <span className="font-mono text-xs text-neutral-300">
            {renderAsPdfCanvas
              ? isPptx
                ? `Slayt ${visiblePdfPageNum} / ${visiblePdfPages}`
                : `${visiblePdfPageNum} / ${visiblePdfPages}`
              : `Slayt ${visiblePptxNum} / ${visiblePptxTotal}`}
          </span>

          <button
            type="button"
            disabled={
              renderAsPdfCanvas ? pdfPage >= pdfTotalPages : pptxIndex >= pptxSlides.length - 1
            }
            onClick={() =>
              renderAsPdfCanvas ? setPdfPage((p) => p + 1) : setPptxIndex((i) => i + 1)
            }
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-white/10 hover:bg-white/15 text-white text-xs font-medium disabled:opacity-30 cursor-pointer"
          >
            Sonraki
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : null}
    </div>
  );
};
