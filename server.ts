import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10000;
const MAX_REDIRECTS = 4;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a === 198 && b === 51 && parts[2] === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && parts[2] === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.split('%')[0].trim().toLowerCase();
  const ver = net.isIP(ip);
  if (ver === 4) return isPrivateOrReservedIpv4(ip);
  if (ver === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
    if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    if (ip.startsWith('ff')) return true; // multicast
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) return isPrivateOrReservedIpv4(mapped);
    }
    return false;
  }
  return true;
}

async function assertSafePublicHttpUrl(rawUrl: string): Promise<URL> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('请输入网页链接');
  }
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('网址格式不正确');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅支持 http 或 https 网页链接');
  }
  if (parsed.username || parsed.password) {
    throw new Error('不支持包含账号密码的链接');
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.lan') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('不允许访问本地或内网地址');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('不允许访问本地或内网 IP 地址');
    }
    return parsed;
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await dns.lookup(host, { all: true });
  } catch {
    throw new Error('无法解析该网站域名');
  }

  if (!resolved || resolved.length === 0) {
    throw new Error('无法解析该网站域名');
  }
  for (const entry of resolved) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new Error('目标域名解析到内网地址，已拒绝访问');
    }
  }
  return parsed;
}

async function readResponseWithLimit(res: Response, maxBytes: number): Promise<Uint8Array> {
  const contentLength = Number(res.headers.get('content-length') || 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error('目标内容体积过大');
  }
  if (!res.body) {
    return new Uint8Array(0);
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error('目标内容超过大小限制');
      }
      chunks.push(value);
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function safeFetchWithRedirects(
  rawUrl: string,
  headers: Record<string, string>,
  maxBytes: number
): Promise<{ finalUrl: string; response: Response; bytes: Uint8Array }> {
  let currentUrl = (await assertSafePublicHttpUrl(rawUrl)).toString();

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(currentUrl, {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('请求目标网页超时，请稍后重试');
      }
      throw new Error('连接目标网页失败，请检查网络或链接是否可访问');
    }

    if (response.status >= 300 && response.status < 400) {
      clearTimeout(timer);
      const location = response.headers.get('location');
      if (!location) {
        throw new Error('网页重定向地址无效');
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = (await assertSafePublicHttpUrl(nextUrl)).toString();
      continue;
    }

    try {
      const bytes = await readResponseWithLimit(response, maxBytes);
      clearTimeout(timer);
      return { finalUrl: currentUrl, response, bytes };
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }

  throw new Error('网页重定向次数过多');
}

function decodeHtmlBytes(bytes: Uint8Array, contentType: string): string {
  const ctMatch = contentType.match(/charset\s*=\s*["']?([a-zA-Z0-9._-]+)/i);
  let charset = ctMatch ? ctMatch[1].toLowerCase() : '';

  if (!charset) {
    const asciiHead = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
    const metaCharset =
      asciiHead.match(/<meta[^>]+charset\s*=\s*["']?\s*([a-zA-Z0-9._-]+)/i) ||
      asciiHead.match(/<meta[^>]+content\s*=\s*["'][^"']*charset=([a-zA-Z0-9._-]+)/i);
    if (metaCharset) {
      charset = metaCharset[1].toLowerCase();
    }
  }

  if (charset === 'gb2312' || charset === 'gbk') charset = 'gb18030';
  try {
    return new TextDecoder(charset || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#([0-9]+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function cleanText(raw: string): string {
  return decodeHtmlEntities(raw).replace(/\s+/g, ' ').trim();
}

function parseTagAttributes(tagHtml: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z_:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m: RegExpExecArray | null;
  while ((m = attrRegex.exec(tagHtml)) !== null) {
    const key = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[key] = decodeHtmlEntities(val).trim();
  }
  return attrs;
}

function resolveCandidateUrl(raw: string, baseUrl: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed || /^data:|^javascript:|^blob:/i.test(trimmed)) return '';
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return '';
    return resolved.toString();
  } catch {
    return '';
  }
}

function extractMetadataFromHtml(html: string, pageUrl: string): {
  title: string;
  author: string;
  imageUrl: string;
  description: string;
  siteName: string;
} {
  const metaMap = new Map<string, string[]>();
  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const attrs = parseTagAttributes(tag);
    const key = (attrs.property || attrs.name || attrs.itemprop || '').toLowerCase();
    const content = attrs.content || '';
    if (key && content) {
      const arr = metaMap.get(key) || [];
      arr.push(content);
      metaMap.set(key, arr);
    }
  }

  const firstMeta = (keys: string[]): string => {
    for (const k of keys) {
      const arr = metaMap.get(k.toLowerCase());
      if (arr && arr.length > 0 && arr[0].trim()) {
        return cleanText(arr[0]);
      }
    }
    return '';
  };

  let title = firstMeta(['og:title', 'twitter:title', 'dc:title']);
  if (!title) {
    const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch) {
      title = cleanText(titleMatch[1]);
    }
  }
  if (!title) {
    const h1Match = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
    if (h1Match) {
      title = cleanText(h1Match[1].replace(/<[^>]+>/g, ' '));
    }
  }

  const siteName =
    firstMeta(['og:site_name', 'application-name']) ||
    new URL(pageUrl).hostname.replace(/^www\./i, '');

  const description = firstMeta(['og:description', 'twitter:description', 'description']);
  let author = firstMeta(['author', 'og:book:author', 'book:author', 'article:author', 'dc:creator']);

  const imageCandidates: string[] = [];
  const pushImg = (raw?: string) => {
    if (!raw) return;
    const resolved = resolveCandidateUrl(raw, pageUrl);
    if (resolved && !imageCandidates.includes(resolved)) {
      imageCandidates.push(resolved);
    }
  };

  for (const key of ['og:image:secure_url', 'og:image:url', 'og:image', 'twitter:image:src', 'twitter:image', 'image']) {
    const vals = metaMap.get(key);
    if (vals) vals.forEach(pushImg);
  }

  const linkTags = html.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    const attrs = parseTagAttributes(tag);
    const rel = (attrs.rel || '').toLowerCase();
    if (rel === 'image_src' || rel === 'apple-touch-icon') {
      pushImg(attrs.href);
    }
  }

  // JSON-LD structured data fallback
  const ldRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let ldMatch: RegExpExecArray | null;
  while ((ldMatch = ldRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(ldMatch[1]);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const obj of items) {
        if (obj && typeof obj === 'object') {
          const imgVal = (obj as Record<string, unknown>).image || (obj as Record<string, unknown>).thumbnailUrl;
          if (typeof imgVal === 'string') pushImg(imgVal);
          else if (Array.isArray(imgVal) && typeof imgVal[0] === 'string') pushImg(imgVal[0]);
          else if (imgVal && typeof imgVal === 'object' && typeof (imgVal as Record<string, unknown>).url === 'string') {
            pushImg((imgVal as Record<string, unknown>).url as string);
          }
          if (!title && typeof (obj as Record<string, unknown>).name === 'string') {
            title = cleanText((obj as Record<string, unknown>).name as string);
          }
          if (!author) {
            const authVal = (obj as Record<string, unknown>).author || (obj as Record<string, unknown>).creator;
            if (typeof authVal === 'string') {
              author = cleanText(authVal);
            } else if (Array.isArray(authVal)) {
              const names = authVal
                .map((a) =>
                  typeof a === 'string'
                    ? cleanText(a)
                    : a && typeof a === 'object' && typeof (a as Record<string, unknown>).name === 'string'
                    ? cleanText((a as Record<string, unknown>).name as string)
                    : ''
                )
                .filter(Boolean);
              if (names.length > 0) author = names.join(', ');
            } else if (authVal && typeof authVal === 'object' && typeof (authVal as Record<string, unknown>).name === 'string') {
              author = cleanText((authVal as Record<string, unknown>).name as string);
            }
          }
        }
      }
    } catch {
      // ignore invalid JSON-LD
    }
  }

  // Cover-like <img> heuristic fallback
  if (imageCandidates.length === 0) {
    const imgTags = html.match(/<img\b[^>]*>/gi) || [];
    const scored: Array<{ url: string; score: number }> = [];
    for (const tag of imgTags.slice(0, 120)) {
      const attrs = parseTagAttributes(tag);
      const rawSrc =
        attrs['data-src'] ||
        attrs['data-original'] ||
        attrs['data-lazy-src'] ||
        attrs['data-cover'] ||
        attrs.src ||
        '';
      const resolved = resolveCandidateUrl(rawSrc, pageUrl);
      if (!resolved) continue;
      const lower = `${resolved} ${attrs.class || ''} ${attrs.id || ''} ${attrs.alt || ''}`.toLowerCase();
      if (/logo|avatar|icon|favicon|spinner|loading|placeholder|1x1|pixel|badge|emoji|\.svg(\?|$)/i.test(lower)) {
        continue;
      }
      let score = 1;
      if (/cover|poster|thumb|book|manga|comic|jacket|detail|front/i.test(lower)) score += 5;
      if (attrs.alt && title && attrs.alt.includes(title.slice(0, 6))) score += 4;
      const w = Number(attrs.width || 0);
      const h = Number(attrs.height || 0);
      if (w >= 120 || h >= 160) score += 3;
      if (w > 0 && w < 48) score -= 5;
      if (h > 0 && h < 48) score -= 5;
      scored.push({ url: resolved, score });
    }
    scored.sort((a, b) => b.score - a.score);
    if (scored[0] && scored[0].score > 0) {
      imageCandidates.push(scored[0].url);
    }
  }

  return {
    title,
    author,
    imageUrl: imageCandidates[0] || '',
    description,
    siteName,
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  const defaultJsonParser = express.json({ limit: '64kb' });
  app.use((req, res, next) => {
    if (req.path === '/api/manga-covers/save') {
      next();
      return;
    }
    defaultJsonParser(req, res, next);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  const handlePreview = async (rawInputUrl: string, res: express.Response) => {
    try {
      const targetUrl = (await assertSafePublicHttpUrl(rawInputUrl)).toString();
      const { finalUrl, response, bytes } = await safeFetchWithRedirects(
        targetUrl,
        {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8,ja;q=0.7',
        },
        MAX_HTML_BYTES
      );

      if (!response.ok) {
        res.status(502).json({
          ok: false,
          error: `目标网页返回状态码 ${response.status}，可能存在访问限制，可手动填写漫画名称与封面链接`,
          url: finalUrl,
        });
        return;
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (contentType.startsWith('image/')) {
        const fileName = decodeURIComponent(new URL(finalUrl).pathname.split('/').pop() || '');
        const proxiedImageUrl = `/api/image-proxy?url=${encodeURIComponent(finalUrl)}&ref=${encodeURIComponent(finalUrl)}`;
        res.json({
          ok: true,
          url: finalUrl,
          title: fileName.replace(/\.[a-z0-9]+$/i, '') || new URL(finalUrl).hostname,
          imageUrl: finalUrl,
          proxiedImageUrl,
          description: '',
          siteName: new URL(finalUrl).hostname.replace(/^www\./i, ''),
        });
        return;
      }

      const html = decodeHtmlBytes(bytes, contentType);
      const meta = extractMetadataFromHtml(html, finalUrl);
      const proxiedImageUrl = meta.imageUrl
        ? `/api/image-proxy?url=${encodeURIComponent(meta.imageUrl)}&ref=${encodeURIComponent(finalUrl)}`
        : '';

      res.json({
        ok: true,
        url: finalUrl,
        title: meta.title,
        author: meta.author,
        imageUrl: meta.imageUrl,
        proxiedImageUrl,
        description: meta.description,
        siteName: meta.siteName,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '读取网页信息失败';
      res.status(400).json({ ok: false, error: msg });
    }
  };

  app.post('/api/manga-preview', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    await handlePreview(rawUrl, res);
  });

  app.get('/api/manga-preview', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    await handlePreview(rawUrl, res);
  });

  app.get('/api/image-proxy', async (req, res) => {
    const rawImgUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const rawRef = typeof req.query.ref === 'string' ? req.query.ref : '';

    try {
      const imgUrl = await assertSafePublicHttpUrl(rawImgUrl);
      let refererHeader = imgUrl.origin;
      if (rawRef) {
        try {
          const refUrl = await assertSafePublicHttpUrl(rawRef);
          refererHeader = refUrl.toString();
        } catch {
          refererHeader = imgUrl.origin;
        }
      }

      const { response, bytes } = await safeFetchWithRedirects(
        imgUrl.toString(),
        {
          'User-Agent': BROWSER_UA,
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          Referer: refererHeader,
        },
        MAX_IMAGE_BYTES
      );

      if (!response.ok) {
        res.status(502).end();
        return;
      }

      const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const isImageMime =
        contentType.startsWith('image/') && !contentType.includes('svg');
      const hasImageExt = /\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(imgUrl.pathname);

      if (!isImageMime && !(contentType === 'application/octet-stream' && hasImageExt)) {
        res.status(415).end();
        return;
      }

      res.setHeader('Content-Type', isImageMime ? contentType : 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(Buffer.from(bytes));
    } catch {
      res.status(400).end();
    }
  });

  const MANGA_COVERS_DIR = path.resolve(__dirname, 'data', 'manga_covers');
  const COVER_EXT_BY_MIME: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
  };
  const COVER_MIME_BY_EXT: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    avif: 'image/avif',
  };
  const ALLOWED_COVER_EXTS = ['webp', 'jpg', 'jpeg', 'png', 'gif', 'avif'];

  const sanitizeCoverId = (raw: string): string => {
    const trimmed = String(raw || '').trim();
    return /^[a-zA-Z0-9_-]{3,80}$/.test(trimmed) ? trimmed : '';
  };

  const removeCoverFilesForId = (coverId: string) => {
    if (!fs.existsSync(MANGA_COVERS_DIR)) return;
    for (const ext of ALLOWED_COVER_EXTS) {
      const candidate = path.join(MANGA_COVERS_DIR, `${coverId}.${ext}`);
      if (fs.existsSync(candidate)) {
        try {
          fs.unlinkSync(candidate);
        } catch {
          // ignore
        }
      }
    }
  };

  const findCoverFileForId = (coverId: string): { filePath: string; mime: string } | null => {
    if (!fs.existsSync(MANGA_COVERS_DIR)) return null;
    for (const ext of ALLOWED_COVER_EXTS) {
      const candidate = path.join(MANGA_COVERS_DIR, `${coverId}.${ext}`);
      if (fs.existsSync(candidate)) {
        return {
          filePath: candidate,
          mime: COVER_MIME_BY_EXT[ext] || 'image/jpeg',
        };
      }
    }
    return null;
  };

  app.post('/api/manga-covers/save', express.json({ limit: '8mb' }), async (req, res) => {
    try {
      const coverId = sanitizeCoverId(typeof req.body?.coverId === 'string' ? req.body.coverId : '');
      if (!coverId) {
        res.status(400).json({ ok: false, error: '无效的封面 ID' });
        return;
      }

      const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
      const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : '';
      const pageUrl = typeof req.body?.pageUrl === 'string' ? req.body.pageUrl.trim() : '';

      let outBuf: Buffer | null = null;
      let ext = 'jpg';

      if (dataUrl) {
        const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif|avif))(?:;[^;,]+)*;base64,([\s\S]+)$/i);
        if (!match) {
          res.status(400).json({ ok: false, error: '不支持的图片格式' });
          return;
        }
        const mime = match[1].toLowerCase();
        ext = COVER_EXT_BY_MIME[mime] || 'jpg';
        outBuf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
        if (outBuf.byteLength === 0 || outBuf.byteLength > MAX_IMAGE_BYTES) {
          res.status(400).json({ ok: false, error: '图片体积超出限制' });
          return;
        }
      } else if (imageUrl) {
        const safeImgUrl = await assertSafePublicHttpUrl(imageUrl);
        let refererHeader = safeImgUrl.origin;
        if (pageUrl) {
          try {
            const safePageUrl = await assertSafePublicHttpUrl(pageUrl);
            refererHeader = safePageUrl.toString();
          } catch {
            refererHeader = safeImgUrl.origin;
          }
        }
        const { response, bytes } = await safeFetchWithRedirects(
          safeImgUrl.toString(),
          {
            'User-Agent': BROWSER_UA,
            Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
            Referer: refererHeader,
          },
          MAX_IMAGE_BYTES
        );
        if (!response.ok) {
          res.status(502).json({ ok: false, error: '下载封面图失败' });
          return;
        }
        const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        if (contentType in COVER_EXT_BY_MIME) {
          ext = COVER_EXT_BY_MIME[contentType];
        } else if (contentType === 'application/octet-stream') {
          const pathExt = path.extname(safeImgUrl.pathname).replace(/^\./, '').toLowerCase();
          if (!ALLOWED_COVER_EXTS.includes(pathExt)) {
            res.status(415).json({ ok: false, error: '非受支持的图片格式' });
            return;
          }
          ext = pathExt === 'jpeg' ? 'jpg' : pathExt;
        } else {
          res.status(415).json({ ok: false, error: '目标内容不是有效图片' });
          return;
        }
        outBuf = Buffer.from(bytes);
      } else {
        res.status(400).json({ ok: false, error: '缺少图片内容' });
        return;
      }

      fs.mkdirSync(MANGA_COVERS_DIR, { recursive: true });
      removeCoverFilesForId(coverId);
      const targetPath = path.join(MANGA_COVERS_DIR, `${coverId}.${ext}`);
      fs.writeFileSync(targetPath, outBuf);
      res.json({
        ok: true,
        coverId,
        ext,
        size: outBuf.byteLength,
        localUrl: `/api/manga-covers/${encodeURIComponent(coverId)}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '保存封面失败';
      res.status(400).json({ ok: false, error: msg });
    }
  });

  app.get('/api/manga-covers/:coverId', (req, res) => {
    const coverId = sanitizeCoverId(req.params.coverId);
    if (!coverId) {
      res.status(400).end();
      return;
    }
    const found = findCoverFileForId(coverId);
    if (!found) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', found.mime);
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(found.filePath);
  });

  app.delete('/api/manga-covers/:coverId', (req, res) => {
    const coverId = sanitizeCoverId(req.params.coverId);
    if (!coverId) {
      res.status(400).json({ ok: false });
      return;
    }
    removeCoverFilesForId(coverId);
    res.json({ ok: true });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/{*path}', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

void startServer();
