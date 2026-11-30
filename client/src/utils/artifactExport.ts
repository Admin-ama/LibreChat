/**
 * Visual export of artifacts (PNG / PDF / PowerPoint).
 *
 * The preview runs inside a cross-origin Sandpack iframe, so the parent page
 * cannot read its pixels. Instead a small exporter script is injected into the
 * sandbox (static templates: inline `<script>`; react-ts: `/ama-export.js`
 * imported from `/index.tsx`). On request it loads html-to-image / jsPDF /
 * PptxGenJS from jsDelivr, renders the page and posts the file back as a Blob.
 *
 * NOTE: EXPORTER_JS is a String.raw template: no backticks, and dollar-brace only for REQUEST/RESULT.
 */

export type ArtifactExportFormat = 'png' | 'pdf' | 'pptx';

const REQUEST = 'ama-artifact-export';
const RESULT = 'ama-artifact-export-result';

export const EXPORTER_JS = String.raw`(function () {
  if (window.__amaArtifactExport) return;
  window.__amaArtifactExport = true;
  var LIBS = {
    img: ['https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js', 'htmlToImage'],
    pdf: ['https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js', 'jspdf'],
    ppt: ['https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js', 'PptxGenJS']
  };
  function load(key) {
    var lib = LIBS[key];
    if (window[lib[1]]) return Promise.resolve(window[lib[1]]);
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = lib[0];
      s.async = true;
      s.setAttribute('data-ama-export', '1');
      s.onload = function () {
        window[lib[1]] ? resolve(window[lib[1]]) : reject(new Error('Libreria no disponible: ' + key));
      };
      s.onerror = function () { reject(new Error('No se pudo cargar la libreria de exportacion (' + key + ')')); };
      document.head.appendChild(s);
    });
  }
  function isTransparent(c) {
    return !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
  }
  function pageBackground() {
    var els = [document.body, document.documentElement];
    for (var i = 0; i < els.length; i++) {
      var c = els[i] && getComputedStyle(els[i]).backgroundColor;
      if (!isTransparent(c)) return c;
    }
    return document.documentElement.classList.contains('dark') ? '#0D1413' : '#FFFFFF';
  }
  function capture() {
    return load('img').then(function (h2i) {
      var root = document.documentElement;
      var body = document.body;
      var w = Math.max(body.scrollWidth, root.scrollWidth, root.clientWidth);
      var h = Math.max(body.scrollHeight, root.scrollHeight, root.clientHeight);
      var ratio = Math.min(2, Math.sqrt(32e6 / (w * h)), 16000 / h, 16000 / w);
      ratio = Math.max(ratio, 0.5);
      var opts = {
        backgroundColor: pageBackground(),
        width: w,
        height: h,
        pixelRatio: ratio,
        style: { margin: '0', overflow: 'visible' },
        filter: function (n) { return !(n.tagName === 'SCRIPT'); }
      };
      return h2i.toCanvas(body, opts).catch(function () {
        opts.skipFonts = true;
        return h2i.toCanvas(body, opts);
      });
    });
  }
  function rowIsBlank(ctx, y, w) {
    var d = ctx.getImageData(0, y, w, 1).data;
    var r = d[0], g = d[1], b = d[2];
    for (var i = 4; i < d.length; i += 16) {
      if (Math.abs(d[i] - r) > 6 || Math.abs(d[i + 1] - g) > 6 || Math.abs(d[i + 2] - b) > 6) return false;
    }
    return true;
  }
  /* Splits the capture into page-sized chunks, moving each cut up to a blank row when possible. */
  function slices(canvas, sliceH) {
    var ctx = canvas.getContext('2d');
    var out = [];
    var y = 0;
    sliceH = Math.max(50, Math.floor(sliceH));
    while (y < canvas.height) {
      var end = Math.min(canvas.height, y + sliceH);
      if (end < canvas.height) {
        var minEnd = y + Math.floor(sliceH * 0.7);
        for (var t = end; t > minEnd; t--) {
          if (rowIsBlank(ctx, t, canvas.width)) { end = t; break; }
        }
      }
      var c = document.createElement('canvas');
      c.width = canvas.width;
      c.height = end - y;
      c.getContext('2d').drawImage(canvas, 0, y, canvas.width, end - y, 0, 0, canvas.width, end - y);
      out.push(c);
      y = end;
    }
    return out;
  }
  function bgHex(canvas) {
    var d = canvas.getContext('2d').getImageData(1, 1, 1, 1).data;
    return [d[0], d[1], d[2]].map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join('').toUpperCase();
  }
  function toPng(canvas) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('No se pudo generar la imagen')); }, 'image/png');
    });
  }
  function toPdf(canvas) {
    return load('pdf').then(function (lib) {
      var landscape = canvas.width > canvas.height * 1.15;
      var doc = new lib.jsPDF({ orientation: landscape ? 'l' : 'p', unit: 'pt', format: 'a4', compress: true });
      var pw = doc.internal.pageSize.getWidth();
      var ph = doc.internal.pageSize.getHeight();
      var m = 24;
      var scale = (pw - 2 * m) / canvas.width;
      var hex = bgHex(canvas);
      var parts = slices(canvas, (ph - 2 * m) / scale);
      parts.forEach(function (part, i) {
        if (i > 0) doc.addPage();
        doc.setFillColor('#' + hex);
        doc.rect(0, 0, pw, ph, 'F');
        doc.addImage(part.toDataURL('image/png'), 'PNG', m, m, pw - 2 * m, part.height * scale, undefined, 'FAST');
      });
      return doc.output('blob');
    });
  }
  function toPptx(canvas) {
    return load('ppt').then(function (Pptx) {
      var pptx = new Pptx();
      pptx.layout = 'LAYOUT_WIDE';
      var SW = 13.333, SH = 7.5, m = 0.3;
      var aw = SW - 2 * m, ah = SH - 2 * m;
      var hex = bgHex(canvas);
      var sliceH = canvas.width * (ah / aw);
      var parts = canvas.height <= sliceH * 1.3 ? [canvas] : slices(canvas, sliceH);
      parts.forEach(function (part) {
        var slide = pptx.addSlide();
        slide.background = { color: hex };
        var s = Math.min(aw / part.width, ah / part.height);
        var w = part.width * s, h = part.height * s;
        slide.addImage({ data: part.toDataURL('image/png'), x: (SW - w) / 2, y: parts.length > 1 ? m : (SH - h) / 2, w: w, h: h });
      });
      return pptx.write({ outputType: 'blob' });
    });
  }
  window.addEventListener('message', function (ev) {
    var msg = ev.data;
    if (!msg || msg.source !== '${REQUEST}' || ev.source !== window.parent) return;
    function reply(data) {
      data.source = '${RESULT}';
      data.id = msg.id;
      window.parent.postMessage(data, '*');
    }
    if (msg.format === 'ping') { reply({ ok: true, pong: true }); return; }
    var run = function () {
      return capture().then(function (canvas) {
        if (msg.format === 'pdf') return toPdf(canvas);
        if (msg.format === 'pptx') return toPptx(canvas);
        return toPng(canvas);
      });
    };
    var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    ready.then(run).then(function (blob) {
      reply({ ok: true, blob: blob });
    }).catch(function (err) {
      reply({ ok: false, error: (err && err.message) || String(err) });
    });
  });
})();`;

const EXPORTER_FILE = '/ama-export.js';

const REACT_TS_INDEX = `import "${EXPORTER_FILE}";
import React, { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

import App from "./App";

const root = createRoot(document.getElementById("root") as HTMLElement);
root.render(
  <StrictMode>
    <App />
  </StrictMode>
);
`;

function injectScriptIntoHtml(html: string): string {
  if (!html || html.includes('__amaArtifactExport')) {
    return html;
  }
  const tag = `<script>${EXPORTER_JS}</script>`;
  const bodyClose = /<\/body>/i;
  if (bodyClose.test(html)) {
    return html.replace(bodyClose, `${tag}</body>`);
  }
  return `${html}${tag}`;
}

type SandpackFile = string | { code: string };
type SandpackFileMap = Record<string, SandpackFile | undefined>;

function fileCode(file: SandpackFile | undefined): string | undefined {
  if (file == null) {
    return undefined;
  }
  return typeof file === 'string' ? file : file.code;
}

function withCode(file: SandpackFile | undefined, code: string): SandpackFile {
  return file == null || typeof file === 'string' ? code : { ...file, code };
}

/** Adds the exporter to the sandbox files without touching the stored artifact. */
export function injectArtifactExporter(
  files: SandpackFileMap,
  template: string | undefined,
): SandpackFileMap {
  const result: SandpackFileMap = { ...files };
  if (template === 'static') {
    for (const key of ['index.html', '/index.html']) {
      const code = fileCode(result[key]);
      if (code != null) {
        result[key] = withCode(result[key], injectScriptIntoHtml(code));
      }
    }
    return result;
  }
  if (template !== 'react-ts') {
    return result;
  }
  result[EXPORTER_FILE] = EXPORTER_JS;
  const indexKey = ['index.tsx', '/index.tsx'].find((k) => result[k] != null);
  if (!indexKey) {
    result['/index.tsx'] = REACT_TS_INDEX;
    return result;
  }
  const code = fileCode(result[indexKey]) ?? '';
  if (!code.includes(EXPORTER_FILE)) {
    result[indexKey] = withCode(result[indexKey], `import "${EXPORTER_FILE}";\n${code}`);
  }
  return result;
}

let requestSeq = 0;

function postAndWait(
  iframe: HTMLIFrameElement,
  format: ArtifactExportFormat | 'ping',
  timeoutMs: number,
): Promise<Blob | null> {
  const target = iframe.contentWindow;
  if (!target) {
    return Promise.reject(new Error('preview-not-ready'));
  }
  const id = `${Date.now()}-${++requestSeq}`;
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      window.removeEventListener('message', onMessage);
      reject(new Error('timeout'));
    }, timeoutMs);
    function onMessage(ev: MessageEvent) {
      const data = ev.data;
      if (ev.source !== target || !data || data.source !== RESULT || data.id !== id) {
        return;
      }
      window.clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      if (!data.ok) {
        reject(new Error(data.error || 'export-failed'));
        return;
      }
      resolve(data.blob instanceof Blob ? data.blob : null);
    }
    window.addEventListener('message', onMessage);
    target.postMessage({ source: REQUEST, id, format }, '*');
  });
}

/** Waits until the exporter inside the iframe answers (the sandbox may still be booting). */
export async function waitForExporter(
  getIframe: () => HTMLIFrameElement | null | undefined,
  totalMs = 20000,
): Promise<HTMLIFrameElement> {
  const start = Date.now();
  while (Date.now() - start < totalMs) {
    const iframe = getIframe();
    if (iframe) {
      try {
        await postAndWait(iframe, 'ping', 800);
        return iframe;
      } catch {
        /* not ready yet */
      }
    } else {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
  throw new Error('preview-not-ready');
}

export async function exportArtifact(
  iframe: HTMLIFrameElement,
  format: ArtifactExportFormat,
): Promise<Blob> {
  const blob = await postAndWait(iframe, format, 90000);
  if (!blob) {
    throw new Error('export-failed');
  }
  return blob;
}

export function exportFilename(base: string | undefined, format: ArtifactExportFormat): string {
  const clean = (base ?? '')
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/[\\/:*?"<>|]+/g, '')
    .trim();
  return `${clean || 'artifact'}.${format}`;
}
