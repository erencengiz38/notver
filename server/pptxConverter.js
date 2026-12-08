import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { UPLOADS_DIR } from './db.js';

const CACHE_DIR = path.join(UPLOADS_DIR, '.pptx_pdf_cache');
fs.mkdirSync(CACHE_DIR, { recursive: true });

// Deduplicate concurrent requests for the same PPTX + serialize PowerPoint COM jobs
const inFlight = new Map();
let queueTail = Promise.resolve();

function enqueue(fn) {
  const run = queueTail.then(fn, fn);
  queueTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function getCachePath(pptxPath) {
  const stat = fs.statSync(pptxPath);
  const key = crypto
    .createHash('sha1')
    .update(`${path.basename(pptxPath)}:${stat.size}:${Math.floor(stat.mtimeMs)}`)
    .digest('hex');
  return path.join(CACHE_DIR, `${key}.pdf`);
}

function convertViaPowerPointCom(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    const tmpOut = `${outputPath}.${crypto.randomBytes(4).toString('hex')}.tmp.pdf`;
    const psScript = [
      `$ErrorActionPreference = 'Stop'`,
      `$inPath = $env:NV_PPTX_IN`,
      `$outPath = $env:NV_PPTX_OUT`,
      `$ppt = $null; $pres = $null`,
      `try {`,
      `  $ppt = New-Object -ComObject PowerPoint.Application`,
      `  $ppt.DisplayAlerts = 1`,
      `  $pres = $ppt.Presentations.Open($inPath, $true, $false, $false)`,
      `  $pres.SaveAs($outPath, 32)`,
      `  $pres.Close()`,
      `} finally {`,
      `  if ($pres) { try { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($pres) | Out-Null } catch {} }`,
      `  if ($ppt) {`,
      `    try { if ($ppt.Presentations.Count -eq 0) { $ppt.Quit() } } catch {}`,
      `    try { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) | Out-Null } catch {}`,
      `  }`,
      `}`,
    ].join('\n');

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      {
        timeout: 60000,
        env: { ...process.env, NV_PPTX_IN: inputPath, NV_PPTX_OUT: tmpOut },
      },
      (err, _stdout, stderr) => {
        if (err || !fs.existsSync(tmpOut) || fs.statSync(tmpOut).size < 100) {
          try {
            if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
          } catch {
            // ignore
          }
          return reject(new Error(stderr?.trim() || err?.message || 'PowerPoint PDF dönüşümü başarısız.'));
        }
        try {
          fs.renameSync(tmpOut, outputPath);
          resolve(outputPath);
        } catch (moveErr) {
          try {
            if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
          } catch {
            // ignore
          }
          reject(moveErr);
        }
      }
    );
  });
}

function convertViaLibreOffice(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    const tmpDir = path.join(CACHE_DIR, `lo_${crypto.randomBytes(4).toString('hex')}`);
    const profileDir = path.join(tmpDir, 'profile');
    fs.mkdirSync(profileDir, { recursive: true });
    const bin = process.platform === 'win32' ? 'soffice.exe' : 'soffice';
    const profileUri = `file://${profileDir.replace(/\\/g, '/')}`;
    execFile(
      bin,
      [
        '--headless',
        '--nologo',
        '--nofirststartwizard',
        `-env:UserInstallation=${profileUri}`,
        '--convert-to',
        'pdf',
        '--outdir',
        tmpDir,
        inputPath,
      ],
      {
        timeout: 60000,
        env: { ...process.env, HOME: tmpDir },
      },
      (err) => {
        const expected = path.join(
          tmpDir,
          `${path.basename(inputPath, path.extname(inputPath))}.pdf`
        );
        if (err || !fs.existsSync(expected)) {
          fs.rmSync(tmpDir, { recursive: true, force: true });
          return reject(err || new Error('LibreOffice dönüşümü başarısız.'));
        }
        try {
          fs.renameSync(expected, outputPath);
          fs.rmSync(tmpDir, { recursive: true, force: true });
          resolve(outputPath);
        } catch (e) {
          fs.rmSync(tmpDir, { recursive: true, force: true });
          reject(e);
        }
      }
    );
  });
}

/**
 * Converts a PPTX file on disk into a pixel-faithful cached PDF.
 * Returns the cached PDF path or null if no native converter is available.
 */
export async function convertPptxToPdf(pptxPath) {
  if (!fs.existsSync(pptxPath)) return null;
  const cachePath = getCachePath(pptxPath);
  if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 100) {
    return cachePath;
  }

  if (inFlight.has(cachePath)) {
    return inFlight.get(cachePath);
  }

  const job = enqueue(async () => {
    if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 100) {
      return cachePath;
    }
    const absIn = path.resolve(pptxPath);
    if (process.platform === 'win32') {
      try {
        return await convertViaPowerPointCom(absIn, cachePath);
      } catch {
        try {
          return await convertViaLibreOffice(absIn, cachePath);
        } catch {
          return null;
        }
      }
    } else {
      try {
        return await convertViaLibreOffice(absIn, cachePath);
      } catch {
        return null;
      }
    }
  }).finally(() => {
    inFlight.delete(cachePath);
  });

  inFlight.set(cachePath, job);
  return job;
}

/**
 * Fire-and-forget warm-up right after a PPTX is uploaded so the first viewer opens it instantly.
 */
export function prewarmPptxPdf(pptxPath) {
  convertPptxToPdf(pptxPath).catch(() => {});
}
