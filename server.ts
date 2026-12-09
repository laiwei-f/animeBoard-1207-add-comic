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

      const imgUa = imgUrl.hostname.toLowerCase().endsWith('mangadex.org')
        ? 'AnimeBoard/1.0'
        : BROWSER_UA;
      const { response, bytes } = await safeFetchWithRedirects(
        imgUrl.toString(),
        {
          'User-Agent': imgUa,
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
        const imgUa = safeImgUrl.hostname.toLowerCase().endsWith('mangadex.org')
          ? 'AnimeBoard/1.0'
          : BROWSER_UA;
        const { response, bytes } = await safeFetchWithRedirects(
          safeImgUrl.toString(),
          {
            'User-Agent': imgUa,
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

  // ============================================================================
  // ASMR 版块 Web 预览解析与音轨/字幕安全代理（支持 Range 拖拽与下载）
  // ============================================================================
  interface WebAsmrTrackPreview {
    id: string;
    title: string;
    folder: string;
    kind: 'audio' | 'subtitle' | 'archive' | 'other';
    streamUrl: string;
    downloadUrl: string;
    totalBytes?: number;
    durationSec?: number;
    mime: string;
  }

  const classifyAsmrExtWeb = (extRaw: string): { kind: 'audio' | 'subtitle' | 'archive' | 'other'; mime: string } => {
    const ext = extRaw.trim().replace(/^\./, '').toLowerCase();
    switch (ext) {
      case 'mp3':
        return { kind: 'audio', mime: 'audio/mpeg' };
      case 'flac':
        return { kind: 'audio', mime: 'audio/flac' };
      case 'wav':
        return { kind: 'audio', mime: 'audio/wav' };
      case 'm4a':
      case 'aac':
        return { kind: 'audio', mime: 'audio/mp4' };
      case 'ogg':
        return { kind: 'audio', mime: 'audio/ogg' };
      case 'opus':
        return { kind: 'audio', mime: 'audio/opus' };
      case 'wma':
        return { kind: 'audio', mime: 'audio/x-ms-wma' };
      case 'vtt':
        return { kind: 'subtitle', mime: 'text/vtt; charset=utf-8' };
      case 'lrc':
      case 'srt':
      case 'txt':
      case 'ass':
        return { kind: 'subtitle', mime: 'text/plain; charset=utf-8' };
      case 'zip':
      case 'rar':
      case '7z':
        return { kind: 'archive', mime: 'application/octet-stream' };
      default:
        return { kind: 'other', mime: 'application/octet-stream' };
    }
  };

  const extractRjFromInput = (input: string): { rjUpper: string; apiId: string } | null => {
    const m = input.match(/rj(\d{5,10})/i);
    if (!m) return null;
    const digits = m[1];
    const stripped = digits.replace(/^0+/, '') || '0';
    return { rjUpper: `RJ${digits}`, apiId: stripped };
  };

  const resolveApiUrlWeb = (raw: string, apiBase: string): string => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (trimmed.startsWith('//')) return `https:${trimmed}`;
    if (trimmed.startsWith('/')) return `${apiBase.replace(/\/$/, '')}${trimmed}`;
    return `${apiBase.replace(/\/$/, '')}/${trimmed}`;
  };

  const flattenKikoeruTracksWeb = (
    nodes: unknown[],
    folderPrefix: string,
    apiBase: string,
    out: WebAsmrTrackPreview[]
  ) => {
    for (const rawNode of nodes) {
      if (!rawNode || typeof rawNode !== 'object') continue;
      const node = rawNode as Record<string, unknown>;
      const nodeType = String(node.type || '').toLowerCase();
      const title = String(node.title || '未命名音轨').trim();

      if (nodeType === 'folder') {
        const nextFolder = folderPrefix ? `${folderPrefix}/${title}` : title;
        if (Array.isArray(node.children)) {
          flattenKikoeruTracksWeb(node.children, nextFolder, apiBase, out);
        }
        continue;
      }

      const ext = title.split('.').pop() || '';
      const classified = classifyAsmrExtWeb(ext);
      const kind =
        classified.kind !== 'other'
          ? classified.kind
          : nodeType === 'audio'
          ? 'audio'
          : nodeType === 'text'
          ? 'subtitle'
          : 'other';
      if (kind !== 'audio' && kind !== 'subtitle' && kind !== 'archive') continue;

      const rawStream = String(
        node.mediaStreamUrl || node.streamUrl || node.mediaDownloadUrl || node.downloadUrl || ''
      );
      const rawDl = String(
        node.mediaDownloadUrl || node.downloadUrl || node.mediaStreamUrl || node.streamUrl || ''
      );
      const streamUrl = resolveApiUrlWeb(rawStream, apiBase);
      const downloadUrl = resolveApiUrlWeb(rawDl, apiBase);
      if (!streamUrl && !downloadUrl) continue;

      out.push({
        id: `trk-${out.length + 1}`,
        title,
        folder: folderPrefix,
        kind,
        streamUrl: streamUrl || downloadUrl,
        downloadUrl: downloadUrl || streamUrl,
        totalBytes: typeof node.size === 'number' ? node.size : undefined,
        durationSec: typeof node.duration === 'number' ? node.duration : undefined,
        mime: classified.mime,
      });
    }
  };

  const tryFetchKikoeruWeb = async (rjUpper: string, apiId: string, preferredHost = '') => {
    const bases: string[] = [];
    const hl = preferredHost.replace(/^www\./i, '').toLowerCase();
    if (hl.startsWith('api.')) bases.push(`https://${hl}`);
    else if (hl.includes('asmr')) bases.push(`https://api.${hl}`);
    for (const cand of [
      'https://api.asmr-200.com',
      'https://api.asmr.one',
      'https://api.asmr-100.com',
      'https://api.asmr-300.com',
    ]) {
      if (!bases.includes(cand)) bases.push(cand);
    }

    for (const apiBase of bases) {
      try {
        const infoRes = await safeFetchWithRedirects(
          `${apiBase}/api/workInfo/${apiId}`,
          {
            'User-Agent': BROWSER_UA,
            Accept: 'application/json',
            Referer: 'https://asmr.one/',
          },
          4 * 1024 * 1024
        );
        if (!infoRes.response.ok) continue;
        const info = JSON.parse(new TextDecoder('utf-8').decode(infoRes.bytes)) as Record<string, unknown>;
        const title = String(info.title || '').trim();
        if (!title) continue;

        const circleObj = info.circle as Record<string, unknown> | undefined;
        const circle = String(circleObj?.name || info.name || '').trim();
        const voiceActors = Array.isArray(info.vas)
          ? Array.from(
              new Set(
                info.vas
                  .map((v) =>
                    v && typeof v === 'object' ? String((v as Record<string, unknown>).name || '').trim() : ''
                  )
                  .filter(Boolean)
              )
            )
          : [];
        const tags = Array.isArray(info.tags)
          ? Array.from(
              new Set(
                info.tags
                  .map((t) => {
                    if (!t || typeof t !== 'object') return '';
                    const rec = t as Record<string, unknown>;
                    const i18n = rec.i18n as Record<string, Record<string, unknown>> | undefined;
                    return String(i18n?.['zh-cn']?.name || rec.name || '').trim();
                  })
                  .filter(Boolean)
              )
            )
          : [];

        const rawCover = String(info.mainCoverUrl || info.coverUrl || info.samCoverUrl || '');
        const coverUrl = rawCover
          ? resolveApiUrlWeb(rawCover, apiBase)
          : `${apiBase}/api/cover/${apiId}.jpg?type=main`;
        const rjDisplay = String(info.source_id || rjUpper).trim() || rjUpper;

        const tracks: WebAsmrTrackPreview[] = [];
        try {
          const trRes = await safeFetchWithRedirects(
            `${apiBase}/api/tracks/${apiId}?v=2`,
            {
              'User-Agent': BROWSER_UA,
              Accept: 'application/json',
              Referer: 'https://asmr.one/',
            },
            6 * 1024 * 1024
          );
          if (trRes.response.ok) {
            const arr = JSON.parse(new TextDecoder('utf-8').decode(trRes.bytes));
            if (Array.isArray(arr)) {
              flattenKikoeruTracksWeb(arr, '', apiBase, tracks);
            }
          }
        } catch {
          // ignore tracks fetch error on this mirror
        }

        return {
          ok: true,
          url: `https://asmr.one/work/${rjDisplay}`,
          rjCode: rjDisplay,
          title,
          circle,
          voiceActors,
          coverUrl,
          proxiedCoverUrl: coverUrl
            ? `/api/image-proxy?url=${encodeURIComponent(coverUrl)}&ref=${encodeURIComponent('https://asmr.one/')}`
            : '',
          description: String(info.intro || info.description || '').trim(),
          siteName: 'ASMR.one',
          tags,
          tracks,
        };
      } catch {
        // try next mirror
      }
    }
    return null;
  };

  const extractHtmlAsmrTracksWeb = (html: string, pageUrl: string): WebAsmrTrackPreview[] => {
    const tracks: WebAsmrTrackPreview[] = [];
    const seen = new Set<string>();
    const pushUrl = (raw: string, customTitle = '') => {
      const resolved = resolveCandidateUrl(raw, pageUrl);
      if (!resolved || seen.has(resolved)) return;
      seen.add(resolved);
      let fileName = '';
      try {
        fileName = decodeURIComponent(new URL(resolved).pathname.split('/').pop() || '');
      } catch {
        fileName = '';
      }
      const ext = fileName.split('.').pop() || '';
      const cls = classifyAsmrExtWeb(ext);
      if (cls.kind !== 'audio' && cls.kind !== 'subtitle' && cls.kind !== 'archive') return;
      tracks.push({
        id: `trk-${tracks.length + 1}`,
        title: customTitle.trim() || fileName || `音轨 ${tracks.length + 1}`,
        folder: '',
        kind: cls.kind,
        streamUrl: resolved,
        downloadUrl: resolved,
        mime: cls.mime,
      });
    };

    const tagMatches = html.match(/<(?:audio|source|a)\b[^>]*>/gi) || [];
    for (const tag of tagMatches) {
      const attrs = parseTagAttributes(tag);
      const cand = attrs.src || attrs['data-src'] || attrs.href || '';
      if (cand) pushUrl(cand, attrs.title || attrs.download || '');
    }

    const quotedRegex = /["']((?:https?:\/\/|\/)[^"'\r\n]{4,500}\.(?:mp3|flac|wav|m4a|opus|ogg|aac|lrc|vtt)(?:\?[^"'\r\n]*)?)["']/gi;
    let qm: RegExpExecArray | null;
    while ((qm = quotedRegex.exec(html)) !== null && tracks.length < 80) {
      pushUrl(qm[1]);
    }
    return tracks;
  };

  app.post('/api/asmr-preview', async (req, res) => {
    try {
      const rawInput = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      if (!rawInput) {
        res.status(400).json({ ok: false, error: '请输入 ASMR 作品网址或 RJ 号' });
        return;
      }

      const rjInfo = extractRjFromInput(rawInput);
      const looksLikeUrl = rawInput.includes('.') || /^https?:\/\//i.test(rawInput);

      if (rjInfo && (!looksLikeUrl || /asmr/i.test(rawInput))) {
        let prefHost = '';
        if (looksLikeUrl) {
          try {
            prefHost = new URL(/^https?:\/\//i.test(rawInput) ? rawInput : `https://${rawInput}`).hostname;
          } catch {
            prefHost = '';
          }
        }
        const kikoeruRes = await tryFetchKikoeruWeb(rjInfo.rjUpper, rjInfo.apiId, prefHost);
        if (kikoeruRes) {
          res.json(kikoeruRes);
          return;
        }
        if (!looksLikeUrl) {
          res.status(404).json({ ok: false, error: `未能在公开镜像库检索到 ${rjInfo.rjUpper}，可改填完整网页链接或手动添加` });
          return;
        }
      }

      const targetUrl = (await assertSafePublicHttpUrl(rawInput)).toString();
      try {
        const { finalUrl, response, bytes } = await safeFetchWithRedirects(
          targetUrl,
          {
            'User-Agent': BROWSER_UA,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,audio/*;q=0.8,*/*;q=0.7',
            'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8,en;q=0.7',
          },
          4 * 1024 * 1024
        );

        if (!response.ok) {
          if (rjInfo) {
            const kikoeruRes = await tryFetchKikoeruWeb(rjInfo.rjUpper, rjInfo.apiId);
            if (kikoeruRes) {
              res.json(kikoeruRes);
              return;
            }
          }
          res.status(502).json({
            ok: false,
            url: finalUrl,
            error: `目标网页返回状态码 ${response.status}，可能存在访问限制，可手动补充作品信息与音轨`,
          });
          return;
        }

        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        if (contentType.startsWith('audio/')) {
          const fname = decodeURIComponent(new URL(finalUrl).pathname.split('/').pop() || 'audio.mp3');
          const cls = classifyAsmrExtWeb(fname.split('.').pop() || 'mp3');
          res.json({
            ok: true,
            url: finalUrl,
            rjCode: rjInfo?.rjUpper || '',
            title: fname.replace(/\.[a-z0-9]+$/i, '') || new URL(finalUrl).hostname,
            circle: '',
            voiceActors: [],
            coverUrl: '',
            proxiedCoverUrl: '',
            description: '',
            siteName: new URL(finalUrl).hostname.replace(/^www\./i, ''),
            tags: [],
            tracks: [
              {
                id: 'trk-1',
                title: fname,
                folder: '',
                kind: 'audio',
                streamUrl: finalUrl,
                downloadUrl: finalUrl,
                mime: cls.mime,
              },
            ],
          });
          return;
        }

        const html = decodeHtmlBytes(bytes, contentType);
        const meta = extractMetadataFromHtml(html, finalUrl);
        let tracks = extractHtmlAsmrTracksWeb(html, finalUrl);
        let title = meta.title;
        let circle = meta.author;
        let coverUrl = meta.imageUrl;
        let voiceActors: string[] = [];
        let tags: string[] = [];
        const foundRj = rjInfo || extractRjFromInput(html);

        if (tracks.length === 0 && foundRj) {
          const kikoeru = await tryFetchKikoeruWeb(foundRj.rjUpper, foundRj.apiId);
          if (kikoeru) {
            if (!title) title = kikoeru.title;
            if (!circle) circle = kikoeru.circle;
            if (!coverUrl) coverUrl = kikoeru.coverUrl;
            voiceActors = kikoeru.voiceActors;
            tags = kikoeru.tags;
            tracks = kikoeru.tracks;
          }
        }

        res.json({
          ok: true,
          url: finalUrl,
          rjCode: foundRj?.rjUpper || '',
          title,
          circle,
          voiceActors,
          coverUrl,
          proxiedCoverUrl: coverUrl
            ? `/api/image-proxy?url=${encodeURIComponent(coverUrl)}&ref=${encodeURIComponent(finalUrl)}`
            : '',
          description: meta.description,
          siteName: meta.siteName,
          tags,
          tracks,
        });
      } catch (fetchErr) {
        if (rjInfo) {
          const kikoeruRes = await tryFetchKikoeruWeb(rjInfo.rjUpper, rjInfo.apiId);
          if (kikoeruRes) {
            res.json(kikoeruRes);
            return;
          }
        }
        throw fetchErr;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '读取 ASMR 网页信息失败';
      res.status(400).json({ ok: false, error: msg });
    }
  });

  interface WebAsmrSiteWorkPreview {
    id: string;
    url: string;
    rjCode?: string;
    title: string;
    circle?: string;
    voiceActors?: string[];
    coverUrl: string;
    description?: string;
    siteName?: string;
    tags?: string[];
    durationSec?: number;
    hasSubtitle?: boolean;
    rating?: number;
    dlCount?: number;
  }

  interface WebAsmrSiteNavLink {
    label: string;
    url: string;
  }

  const mapKikoeruWorkSummaryWeb = (
    rawWork: Record<string, unknown>,
    apiBase: string,
    webOrigin: string,
    siteName: string
  ): WebAsmrSiteWorkPreview | null => {
    const title = String(rawWork.title || '').trim();
    if (!title) return null;
    const rawId = rawWork.id !== undefined && rawWork.id !== null ? String(rawWork.id).trim() : '';
    const sourceId = String(rawWork.source_id || '').trim();
    const rjCode = sourceId || (rawId ? `RJ${rawId}` : '');
    const workSeg = rjCode || rawId;
    if (!workSeg) return null;

    const circleObj = rawWork.circle as Record<string, unknown> | undefined;
    const circle = String(circleObj?.name || rawWork.name || '').trim();
    const voiceActors = Array.isArray(rawWork.vas)
      ? Array.from(
          new Set(
            rawWork.vas
              .map((v) =>
                v && typeof v === 'object' ? String((v as Record<string, unknown>).name || '').trim() : ''
              )
              .filter(Boolean)
          )
        )
      : [];
    const tags = Array.isArray(rawWork.tags)
      ? Array.from(
          new Set(
            rawWork.tags
              .map((t) => {
                if (!t || typeof t !== 'object') return '';
                const rec = t as Record<string, unknown>;
                const i18n = rec.i18n as Record<string, Record<string, unknown>> | undefined;
                return String(i18n?.['zh-cn']?.name || rec.name || '').trim();
              })
              .filter(Boolean)
          )
        )
      : [];
    const rawCover = String(
      rawWork.mainCoverUrl || rawWork.samCoverUrl || rawWork.thumbnailCoverUrl || rawWork.coverUrl || ''
    );
    const coverUrl = rawCover
      ? resolveApiUrlWeb(rawCover, apiBase)
      : rawId
      ? `${apiBase}/api/cover/${rawId}.jpg?type=main`
      : '';
    return {
      id: workSeg,
      url: `${webOrigin.replace(/\/$/, '')}/work/${encodeURIComponent(workSeg)}`,
      rjCode: rjCode || undefined,
      title,
      circle: circle || undefined,
      voiceActors,
      coverUrl,
      description: String(rawWork.intro || rawWork.description || '').trim() || undefined,
      siteName,
      tags,
      durationSec: typeof rawWork.duration === 'number' ? rawWork.duration : undefined,
      hasSubtitle: Boolean(rawWork.has_subtitle),
      rating: typeof rawWork.rate_average_2dec === 'number' ? rawWork.rate_average_2dec : undefined,
      dlCount: typeof rawWork.dl_count === 'number' ? rawWork.dl_count : undefined,
    };
  };

  const tryBrowseKikoeruApiWeb = async (
    apiBases: string[],
    webOrigin: string,
    siteName: string,
    opts: { page: number; keyword: string; order: string; sort: string; subtitleOnly: boolean }
  ) => {
    const allowedOrders = new Set(['release', 'create_date', 'dl_count', 'rate_average_2dec', 'review_count', 'nsfw']);
    const safeOrder = allowedOrders.has(opts.order) ? opts.order : 'release';
    const safeSort = opts.sort === 'asc' ? 'asc' : 'desc';
    const safePage = Math.max(1, Math.min(500, Math.floor(opts.page || 1)));
    const subFlag = opts.subtitleOnly ? '1' : '0';
    const kw = opts.keyword.trim();

    for (const apiBase of apiBases) {
      try {
        const cleanBase = apiBase.replace(/\/$/, '');
        const endpoint = kw
          ? `${cleanBase}/api/search/${encodeURIComponent(kw)}?order=${safeOrder}&sort=${safeSort}&page=${safePage}&subtitle=${subFlag}`
          : `${cleanBase}/api/works?order=${safeOrder}&sort=${safeSort}&page=${safePage}&subtitle=${subFlag}`;
        const r = await safeFetchWithRedirects(
          endpoint,
          {
            'User-Agent': BROWSER_UA,
            Accept: 'application/json',
            Referer: `${webOrigin.replace(/\/$/, '')}/`,
          },
          6 * 1024 * 1024
        );
        if (!r.response.ok) continue;
        const parsed = JSON.parse(new TextDecoder('utf-8').decode(r.bytes)) as Record<string, unknown>;
        if (!parsed || !Array.isArray(parsed.works)) continue;

        const works: WebAsmrSiteWorkPreview[] = [];
        for (const item of parsed.works) {
          if (!item || typeof item !== 'object') continue;
          const mapped = mapKikoeruWorkSummaryWeb(
            item as Record<string, unknown>,
            cleanBase,
            webOrigin,
            siteName
          );
          if (mapped) works.push(mapped);
        }

        const pag = (parsed.pagination || {}) as Record<string, unknown>;
        const totalCount = typeof pag.totalCount === 'number' ? pag.totalCount : undefined;
        const pageSize = typeof pag.pageSize === 'number' && pag.pageSize > 0 ? pag.pageSize : 20;
        const totalPages = totalCount ? Math.max(1, Math.ceil(totalCount / pageSize)) : undefined;
        const hasNextPage = totalPages ? safePage < totalPages : works.length >= pageSize;

        return {
          ok: true,
          siteUrl: webOrigin,
          currentUrl: kw
            ? `${webOrigin.replace(/\/$/, '')}/works?keyword=${encodeURIComponent(kw)}&page=${safePage}`
            : `${webOrigin.replace(/\/$/, '')}/works?page=${safePage}`,
          siteName,
          engine: 'kikoeru' as const,
          supportsSearch: true,
          page: safePage,
          totalPages,
          totalCount,
          hasNextPage,
          works,
          navLinks: [],
        };
      } catch {
        // try next api mirror
      }
    }
    return null;
  };

  const extractHtmlSiteWorksWeb = (
    html: string,
    pageUrl: string,
    siteName: string
  ): {
    works: WebAsmrSiteWorkPreview[];
    navLinks: WebAsmrSiteNavLink[];
    nextPageUrl: string;
    prevPageUrl: string;
  } => {
    const works: WebAsmrSiteWorkPreview[] = [];
    const seenWorkUrls = new Set<string>();
    const seenRj = new Set<string>();
    const parsedPage = new URL(pageUrl);

    const isSkippableHref = (href: string): boolean => {
      if (!href) return true;
      const lower = href.toLowerCase();
      if (
        lower === pageUrl.toLowerCase() ||
        /\.(?:css|js|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot)(\?|$)/i.test(lower) ||
        /\/(?:login|register|signup|signin|logout|account|cart|checkout|privacy|terms|about|contact|rss|feed)\b/i.test(
          lower
        )
      ) {
        return true;
      }
      return false;
    };

    const pickImgFromBlock = (block: string): string => {
      const imgs = block.match(/<img\b[^>]*>/gi) || [];
      for (const tag of imgs) {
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
        const sig = `${resolved} ${attrs.class || ''} ${attrs.alt || ''}`.toLowerCase();
        if (/avatar|logo|icon|favicon|spinner|loading|placeholder|1x1|pixel|emoji|badge|\.svg(\?|$)/i.test(sig)) {
          continue;
        }
        return resolved;
      }
      return '';
    };

    const pickTitleFromBlock = (block: string, anchorTag: string, anchorInner: string): string => {
      const hMatch = block.match(/<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/i);
      if (hMatch) {
        const t = cleanText(hMatch[1].replace(/<[^>]+>/g, ' '));
        if (t.length >= 2 && t.length <= 220) return t;
      }
      const attrs = parseTagAttributes(anchorTag);
      if (attrs.title && cleanText(attrs.title).length >= 2) {
        return cleanText(attrs.title);
      }
      const imgMatch = block.match(/<img\b[^>]*>/i);
      if (imgMatch) {
        const imgAttrs = parseTagAttributes(imgMatch[0]);
        const alt = cleanText(imgAttrs.alt || imgAttrs.title || '');
        if (alt.length >= 2 && !/^(image|cover|thumb|img)$/i.test(alt)) return alt;
      }
      const stripped = cleanText(anchorInner.replace(/<[^>]+>/g, ' '));
      return stripped;
    };

    const tryPushBlock = (block: string) => {
      if (works.length >= 60) return;
      const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
      let am: RegExpExecArray | null;
      let bestHref = '';
      let bestTag = '';
      let bestInner = '';
      while ((am = anchorRe.exec(block)) !== null) {
        const fullTag = `<a${am[1]}>`;
        const attrs = parseTagAttributes(fullTag);
        const resolved = resolveCandidateUrl(attrs.href || '', pageUrl);
        if (!resolved || isSkippableHref(resolved)) continue;
        const innerText = cleanText(am[2].replace(/<[^>]+>/g, ' '));
        const hasRj = /rj\d{5,10}/i.test(resolved);
        const hasImg = /<img\b/i.test(am[2]);
        if (!bestHref || hasRj || hasImg || (innerText.length > 4 && !/^(更多|详情|read more|view)$/i.test(innerText))) {
          bestHref = resolved;
          bestTag = fullTag;
          bestInner = am[2];
          if (hasRj || hasImg) break;
        }
      }
      if (!bestHref) return;

      const rjMatch = extractRjFromInput(`${bestHref} ${block}`);
      const coverUrl = pickImgFromBlock(block);
      const isAudioFile = /\.(?:mp3|flac|wav|m4a|opus|ogg|aac)(\?|$)/i.test(bestHref);
      if (!rjMatch && !coverUrl && !isAudioFile) return;

      const title = pickTitleFromBlock(block, bestTag, bestInner);
      if (!title || title.length < 2) return;
      if (seenWorkUrls.has(bestHref)) return;
      if (rjMatch && seenRj.has(rjMatch.rjUpper)) return;

      seenWorkUrls.add(bestHref);
      if (rjMatch) seenRj.add(rjMatch.rjUpper);

      let circle: string | undefined;
      const makerMatch = block.match(/<(?:span|a|div)[^>]*class="[^"]*(?:maker|circle|author|brand)[^"]*"[^>]*>([\s\S]*?)<\/(?:span|a|div)>/i);
      if (makerMatch) {
        const cText = cleanText(makerMatch[1].replace(/<[^>]+>/g, ' '));
        if (cText && cText.length <= 60 && cText !== title) circle = cText;
      }

      works.push({
        id: rjMatch?.rjUpper || `web-${works.length + 1}`,
        url: bestHref,
        rjCode: rjMatch?.rjUpper,
        title: title.slice(0, 180),
        circle,
        voiceActors: [],
        coverUrl,
        siteName,
        tags: [],
      });
    };

    const blockContainers = [
      ...(html.match(/<article\b[^>]*>[\s\S]*?<\/article>/gi) || []),
      ...(html.match(/<li\b[^>]*>[\s\S]*?<\/li>/gi) || []),
      ...(html.match(
        /<div\b[^>]*class="[^"]*(?:work|item|card|post|entry|product|album|voice|asmr|search_result)[^"]*"[^>]*>[\s\S]*?<\/div>/gi
      ) || []),
    ];
    for (const blk of blockContainers.slice(0, 320)) {
      tryPushBlock(blk);
    }

    if (works.length < 3) {
      const anchorBlocks = html.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || [];
      for (const ab of anchorBlocks.slice(0, 400)) {
        tryPushBlock(ab);
      }
    }

    // Extract pagination & useful category nav links
    let nextPageUrl = '';
    let prevPageUrl = '';
    const navLinks: WebAsmrSiteNavLink[] = [];
    const seenNav = new Set<string>();
    const allAnchors = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
    let nm: RegExpExecArray | null;
    while ((nm = allAnchors.exec(html)) !== null) {
      const tag = `<a${nm[1]}>`;
      const attrs = parseTagAttributes(tag);
      const resolved = resolveCandidateUrl(attrs.href || '', pageUrl);
      if (!resolved || isSkippableHref(resolved)) continue;
      const text = cleanText(nm[2].replace(/<[^>]+>/g, ' '));
      const rel = (attrs.rel || '').toLowerCase();

      if (!nextPageUrl && (rel === 'next' || /^(?:下一页|下一頁|next|›|»|>)$/i.test(text))) {
        nextPageUrl = resolved;
        continue;
      }
      if (!prevPageUrl && (rel === 'prev' || /^(?:上一页|上一頁|prev|previous|‹|«|<)$/i.test(text))) {
        prevPageUrl = resolved;
        continue;
      }

      if (navLinks.length < 16 && text.length >= 2 && text.length <= 22 && !seenWorkUrls.has(resolved)) {
        try {
          const u = new URL(resolved);
          if (u.hostname === parsedPage.hostname && !seenNav.has(resolved)) {
            const pathLower = u.pathname.toLowerCase();
            if (
              pathLower !== '/' &&
              !pathLower.endsWith('.html') &&
              (/(?:cat|category|tag|genre|sort|rank|top|new|hot|voice|asmr|page|list|maniax|work)/i.test(resolved) ||
                text.length <= 10)
            ) {
              seenNav.add(resolved);
              navLinks.push({ label: text, url: resolved });
            }
          }
        } catch {
          // ignore
        }
      }
    }

    return { works, navLinks, nextPageUrl, prevPageUrl };
  };

  app.post('/api/asmr-site-browse', async (req, res) => {
    try {
      const rawUrlInput = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      if (!rawUrlInput) {
        res.status(400).json({ ok: false, error: '请输入要浏览的 ASMR 网站地址' });
        return;
      }
      const page = typeof req.body?.page === 'number' ? req.body.page : Number(req.body?.page || 1) || 1;
      const keyword = typeof req.body?.keyword === 'string' ? req.body.keyword.trim() : '';
      const order = typeof req.body?.order === 'string' ? req.body.order.trim() : 'release';
      const sort = typeof req.body?.sort === 'string' ? req.body.sort.trim() : 'desc';
      const subtitleOnly = Boolean(req.body?.subtitleOnly);

      const normalizedInput = /^https?:\/\//i.test(rawUrlInput) ? rawUrlInput : `https://${rawUrlInput}`;
      const targetUrl = (await assertSafePublicHttpUrl(normalizedInput)).toString();
      const parsedTarget = new URL(targetUrl);
      const hostClean = parsedTarget.hostname.replace(/^www\./i, '').toLowerCase();
      const siteOrigin = `${parsedTarget.protocol}//${parsedTarget.host}`;
      const defaultSiteName = hostClean || parsedTarget.hostname;

      const isKnownKikoeru =
        hostClean === 'asmr.one' ||
        /^asmr-\d+\.com$/i.test(hostClean) ||
        /^api\.asmr(?:\.one|-\d+\.com)$/i.test(hostClean);

      if (isKnownKikoeru) {
        // Direct work URL inside Kikoeru
        const pathRj = extractRjFromInput(parsedTarget.pathname);
        if (pathRj) {
          const single = await tryFetchKikoeruWeb(pathRj.rjUpper, pathRj.apiId, parsedTarget.hostname);
          if (single) {
            res.json({
              ok: true,
              siteUrl: siteOrigin,
              currentUrl: single.url,
              siteName: single.siteName || 'ASMR.one',
              engine: 'kikoeru',
              supportsSearch: true,
              page: 1,
              totalPages: 1,
              totalCount: 1,
              hasNextPage: false,
              works: [
                {
                  id: single.rjCode || pathRj.rjUpper,
                  url: single.url,
                  rjCode: single.rjCode,
                  title: single.title,
                  circle: single.circle,
                  voiceActors: single.voiceActors,
                  coverUrl: single.coverUrl,
                  description: single.description,
                  siteName: single.siteName,
                  tags: single.tags,
                },
              ],
              navLinks: [],
            });
            return;
          }
        }

        const bases: string[] = [];
        if (hostClean.startsWith('api.')) bases.push(`https://${hostClean}`);
        else bases.push(`https://api.${hostClean}`);
        for (const cand of [
          'https://api.asmr-200.com',
          'https://api.asmr.one',
          'https://api.asmr-100.com',
          'https://api.asmr-300.com',
        ]) {
          if (!bases.includes(cand)) bases.push(cand);
        }
        const webOrigin = hostClean.startsWith('api.')
          ? `https://${hostClean.slice(4)}`
          : siteOrigin;

        const browseRes = await tryBrowseKikoeruApiWeb(bases, webOrigin, 'ASMR.one', {
          page,
          keyword,
          order,
          sort,
          subtitleOnly,
        });
        if (browseRes) {
          res.json(browseRes);
          return;
        }
      }

      // DLsite search URL builder when user enters a search keyword on dlsite.com
      let fetchUrl = targetUrl;
      const isDlsite = /(?:^|\.)dlsite\.com$/i.test(hostClean);
      if (isDlsite && keyword) {
        fetchUrl = `https://www.dlsite.com/maniax/fsr/=/keyword/${encodeURIComponent(
          keyword
        )}/work_type_category/audio/page/${Math.max(1, page)}`;
      }

      const { finalUrl, response, bytes } = await safeFetchWithRedirects(
        fetchUrl,
        {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8,en;q=0.7',
        },
        MAX_HTML_BYTES
      );

      if (!response.ok) {
        res.status(502).json({
          ok: false,
          siteUrl: siteOrigin,
          currentUrl: finalUrl,
          siteName: defaultSiteName,
          engine: 'html',
          supportsSearch: isDlsite,
          page,
          hasNextPage: false,
          works: [],
          error: `目标站点返回状态码 ${response.status}，可能存在反爬或访问限制`,
        });
        return;
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      const textBody = decodeHtmlBytes(bytes, contentType);

      // If endpoint itself returned Kikoeru JSON
      if (contentType.includes('application/json') || textBody.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(textBody) as Record<string, unknown>;
          if (parsed && Array.isArray(parsed.works)) {
            const works: WebAsmrSiteWorkPreview[] = [];
            for (const item of parsed.works) {
              if (!item || typeof item !== 'object') continue;
              const mapped = mapKikoeruWorkSummaryWeb(
                item as Record<string, unknown>,
                siteOrigin,
                siteOrigin,
                defaultSiteName
              );
              if (mapped) works.push(mapped);
            }
            res.json({
              ok: true,
              siteUrl: siteOrigin,
              currentUrl: finalUrl,
              siteName: defaultSiteName,
              engine: 'kikoeru',
              supportsSearch: true,
              page,
              hasNextPage: works.length >= 20,
              works,
              navLinks: [],
            });
            return;
          }
        } catch {
          // continue as HTML
        }
      }

      // Probe self-hosted Kikoeru SPA instances
      if (/kikoeru|asmr\.one|id=["']q-app["']/i.test(textBody)) {
        const probeRes = await tryBrowseKikoeruApiWeb([siteOrigin], siteOrigin, defaultSiteName, {
          page,
          keyword,
          order,
          sort,
          subtitleOnly,
        });
        if (probeRes) {
          res.json(probeRes);
          return;
        }
      }

      const meta = extractMetadataFromHtml(textBody, finalUrl);
      const siteTitle = meta.siteName || defaultSiteName;
      const extracted = extractHtmlSiteWorksWeb(textBody, finalUrl, siteTitle);

      let filteredWorks = extracted.works;
      if (!isDlsite && keyword) {
        const kwLower = keyword.toLowerCase();
        filteredWorks = extracted.works.filter((w) =>
          [w.title, w.rjCode || '', w.circle || ''].join(' ').toLowerCase().includes(kwLower)
        );
      }

      res.json({
        ok: true,
        siteUrl: siteOrigin,
        currentUrl: finalUrl,
        siteName: siteTitle,
        engine: 'html',
        supportsSearch: isDlsite,
        page,
        hasNextPage: Boolean(extracted.nextPageUrl),
        nextPageUrl: extracted.nextPageUrl || undefined,
        prevPageUrl: extracted.prevPageUrl || undefined,
        works: filteredWorks,
        navLinks: extracted.navLinks,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '浏览目标 ASMR 网站失败';
      res.status(400).json({ ok: false, error: msg });
    }
  });

  app.post('/api/asmr-site-facets', async (req, res) => {
    try {
      const rawUrlInput = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      if (!rawUrlInput) {
        res.status(400).json({ ok: false, error: '缺少网站地址' });
        return;
      }
      const normalizedInput = /^https?:\/\//i.test(rawUrlInput) ? rawUrlInput : `https://${rawUrlInput}`;
      const targetUrl = (await assertSafePublicHttpUrl(normalizedInput)).toString();
      const parsed = new URL(targetUrl);
      const hostClean = parsed.hostname.replace(/^www\./i, '').toLowerCase();
      const siteOrigin = `${parsed.protocol}//${parsed.host}`;

      const bases: string[] = [];
      if (hostClean.startsWith('api.')) bases.push(`https://${hostClean}`);
      else if (hostClean === 'asmr.one' || /^asmr-\d+\.com$/i.test(hostClean)) bases.push(`https://api.${hostClean}`);
      else bases.push(siteOrigin);
      for (const cand of ['https://api.asmr-200.com', 'https://api.asmr.one', 'https://api.asmr-100.com']) {
        if (!bases.includes(cand)) bases.push(cand);
      }

      const fetchList = async (apiBase: string, endpoint: string) => {
        const r = await safeFetchWithRedirects(
          `${apiBase}${endpoint}`,
          {
            'User-Agent': BROWSER_UA,
            Accept: 'application/json',
            Referer: `${siteOrigin}/`,
          },
          4 * 1024 * 1024
        );
        if (!r.response.ok) return null;
        const parsedJson = JSON.parse(new TextDecoder('utf-8').decode(r.bytes));
        return Array.isArray(parsedJson) ? parsedJson : null;
      };

      for (const base of bases) {
        try {
          const [rawTags, rawCircles, rawVas] = await Promise.all([
            fetchList(base, '/api/tags/').catch(() => null),
            fetchList(base, '/api/circles/').catch(() => null),
            fetchList(base, '/api/vas/').catch(() => null),
          ]);
          if (!rawTags && !rawCircles && !rawVas) continue;

          const mapFacetList = (
            arr: unknown[] | null,
            limit: number,
            isTag: boolean
          ): Array<{ label: string; query: string; count: number }> => {
            if (!arr) return [];
            const out: Array<{ label: string; query: string; count: number }> = [];
            for (const item of arr) {
              if (!item || typeof item !== 'object') continue;
              const rec = item as Record<string, unknown>;
              const rawName = String(rec.name || '').trim();
              if (!rawName) continue;
              const i18n = rec.i18n as Record<string, Record<string, unknown>> | undefined;
              const zhName = isTag ? String(i18n?.['zh-cn']?.name || '').trim() : '';
              const label = zhName || rawName;
              const count = typeof rec.count === 'number' ? rec.count : 0;
              out.push({ label, query: rawName, count });
            }
            out.sort((a, b) => b.count - a.count);
            return out.slice(0, limit);
          };

          res.json({
            ok: true,
            tags: mapFacetList(rawTags, 260, true),
            circles: mapFacetList(rawCircles, 220, false),
            vas: mapFacetList(rawVas, 220, false),
          });
          return;
        } catch {
          // try next mirror
        }
      }

      res.json({ ok: false, tags: [], circles: [], vas: [] });
    } catch (err) {
      res.status(400).json({ ok: false, tags: [], circles: [], vas: [], error: String(err) });
    }
  });

  interface WebMangaSiteWorkPreview {
    id: string;
    url: string;
    title: string;
    author?: string;
    coverUrl: string;
    description?: string;
    siteName?: string;
    tags?: string[];
    statusLabel?: string;
    totalCount?: number;
    unit?: string;
  }

  interface WebMangaSiteNavLink {
    label: string;
    url: string;
  }

  const pickMangaTitleFromText = (rawObj: Record<string, unknown> | undefined): string => {
    if (!rawObj || typeof rawObj !== 'object') return '';
    for (const key of ['zh', 'zh-hk', 'zh-cn', 'ja-ro', 'en', 'ja']) {
      const v = rawObj[key];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    for (const v of Object.values(rawObj)) {
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return '';
  };

  const tryBrowseMangaDexWeb = async (
    opts: { page: number; keyword: string; order: string; singleId?: string }
  ) => {
    const safePage = Math.max(1, Math.min(400, Math.floor(opts.page || 1)));
    const limit = 24;
    const offset = (safePage - 1) * limit;
    const kw = opts.keyword.trim();

    if (opts.singleId) {
      const singleUrl = `https://api.mangadex.org/manga/${encodeURIComponent(
        opts.singleId
      )}?includes[]=cover_art&includes[]=author&includes[]=artist`;
      const r = await safeFetchWithRedirects(
        singleUrl,
        { 'User-Agent': 'AnimeBoard/1.0', Accept: 'application/json' },
        4 * 1024 * 1024
      );
      if (r.response.ok) {
        const parsed = JSON.parse(new TextDecoder('utf-8').decode(r.bytes)) as Record<string, unknown>;
        const item = parsed.data as Record<string, unknown> | undefined;
        if (item && typeof item === 'object') {
          const id = String(item.id || opts.singleId);
          const attrs = (item.attributes || {}) as Record<string, unknown>;
          const rels = Array.isArray(item.relationships) ? (item.relationships as Array<Record<string, unknown>>) : [];
          let coverFile = '';
          const authors: string[] = [];
          for (const rel of rels) {
            const rAttrs = (rel.attributes || {}) as Record<string, unknown>;
            if (rel.type === 'cover_art' && typeof rAttrs.fileName === 'string') {
              coverFile = rAttrs.fileName;
            } else if ((rel.type === 'author' || rel.type === 'artist') && typeof rAttrs.name === 'string') {
              const nm = rAttrs.name.trim();
              if (nm && !authors.includes(nm)) authors.push(nm);
            }
          }
          const title =
            pickMangaTitleFromText(attrs.title as Record<string, unknown>) ||
            (Array.isArray(attrs.altTitles)
              ? attrs.altTitles.map((a) => pickMangaTitleFromText(a as Record<string, unknown>)).find(Boolean) || ''
              : '') ||
            id;
          const desc = pickMangaTitleFromText(attrs.description as Record<string, unknown>);
          const tags = Array.isArray(attrs.tags)
            ? attrs.tags
                .map((tg) => {
                  const tAttrs = (tg as Record<string, unknown>)?.attributes as Record<string, unknown> | undefined;
                  return pickMangaTitleFromText(tAttrs?.name as Record<string, unknown>);
                })
                .filter(Boolean)
                .slice(0, 6)
            : [];
          const stRaw = String(attrs.status || '').toLowerCase();
          const statusLabel = stRaw === 'completed' ? '已完结' : stRaw === 'ongoing' ? '连载中' : undefined;
          const lastChNum = Number(attrs.lastChapter || '');
          const coverUrl = coverFile
            ? `https://uploads.mangadex.org/covers/${encodeURIComponent(id)}/${encodeURIComponent(coverFile)}.512.jpg`
            : '';
          return {
            ok: true,
            siteUrl: 'https://mangadex.org',
            currentUrl: `https://mangadex.org/title/${encodeURIComponent(id)}`,
            siteName: 'MangaDex',
            engine: 'mangadex' as const,
            supportsSearch: true,
            page: 1,
            totalPages: 1,
            totalCount: 1,
            hasNextPage: false,
            works: [
              {
                id,
                url: `https://mangadex.org/title/${encodeURIComponent(id)}`,
                title,
                author: authors.slice(0, 2).join(', ') || undefined,
                coverUrl,
                description: desc || undefined,
                siteName: 'MangaDex',
                tags,
                statusLabel,
                totalCount: Number.isFinite(lastChNum) && lastChNum > 0 ? Math.round(lastChNum) : undefined,
                unit: '话',
              },
            ],
            navLinks: [],
          };
        }
      }
    }

    const allowedOrders = new Set(['latestUploadedChapter', 'followedCount', 'rating', 'createdAt', 'relevance']);
    const safeOrder = allowedOrders.has(opts.order) ? opts.order : 'latestUploadedChapter';
    const orderParam =
      kw && safeOrder === 'latestUploadedChapter'
        ? 'order[relevance]=desc'
        : `order[${safeOrder}]=desc`;

    const queryParts = [
      `limit=${limit}`,
      `offset=${offset}`,
      'includes[]=cover_art',
      'includes[]=author',
      'includes[]=artist',
      'contentRating[]=safe',
      'contentRating[]=suggestive',
      'contentRating[]=erotica',
      orderParam,
    ];
    if (kw) queryParts.push(`title=${encodeURIComponent(kw)}`);

    const endpoint = `https://api.mangadex.org/manga?${queryParts.join('&')}`;
    const r = await safeFetchWithRedirects(
      endpoint,
      { 'User-Agent': 'AnimeBoard/1.0', Accept: 'application/json' },
      6 * 1024 * 1024
    );
    if (!r.response.ok) return null;
    const parsed = JSON.parse(new TextDecoder('utf-8').decode(r.bytes)) as Record<string, unknown>;
    if (!parsed || !Array.isArray(parsed.data)) return null;

    const works: WebMangaSiteWorkPreview[] = [];
    for (const rawItem of parsed.data) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = rawItem as Record<string, unknown>;
      const id = String(item.id || '').trim();
      if (!id) continue;
      const attrs = (item.attributes || {}) as Record<string, unknown>;
      const rels = Array.isArray(item.relationships) ? (item.relationships as Array<Record<string, unknown>>) : [];
      let coverFile = '';
      const authors: string[] = [];
      for (const rel of rels) {
        const rAttrs = (rel.attributes || {}) as Record<string, unknown>;
        if (rel.type === 'cover_art' && typeof rAttrs.fileName === 'string') {
          coverFile = rAttrs.fileName;
        } else if ((rel.type === 'author' || rel.type === 'artist') && typeof rAttrs.name === 'string') {
          const nm = rAttrs.name.trim();
          if (nm && !authors.includes(nm)) authors.push(nm);
        }
      }
      const altTitles = Array.isArray(attrs.altTitles)
        ? (attrs.altTitles as Array<Record<string, unknown>>)
        : [];
      const zhAlt = altTitles
        .map((a) => pickMangaTitleFromText(a))
        .find((t) => /[\u4e00-\u9fff]/.test(t));
      const mainTitle = pickMangaTitleFromText(attrs.title as Record<string, unknown>);
      const title = zhAlt || mainTitle || id;
      const desc = pickMangaTitleFromText(attrs.description as Record<string, unknown>);
      const tags = Array.isArray(attrs.tags)
        ? attrs.tags
            .map((tg) => {
              const tAttrs = (tg as Record<string, unknown>)?.attributes as Record<string, unknown> | undefined;
              return pickMangaTitleFromText(tAttrs?.name as Record<string, unknown>);
            })
            .filter(Boolean)
            .slice(0, 6)
        : [];
      const stRaw = String(attrs.status || '').toLowerCase();
      const statusLabel = stRaw === 'completed' ? '已完结' : stRaw === 'ongoing' ? '连载中' : undefined;
      const lastChNum = Number(attrs.lastChapter || '');
      const coverUrl = coverFile
        ? `https://uploads.mangadex.org/covers/${encodeURIComponent(id)}/${encodeURIComponent(coverFile)}.512.jpg`
        : '';

      works.push({
        id,
        url: `https://mangadex.org/title/${encodeURIComponent(id)}`,
        title,
        author: authors.slice(0, 2).join(', ') || undefined,
        coverUrl,
        description: desc || undefined,
        siteName: 'MangaDex',
        tags,
        statusLabel,
        totalCount: Number.isFinite(lastChNum) && lastChNum > 0 ? Math.round(lastChNum) : undefined,
        unit: '话',
      });
    }

    const totalCount = typeof parsed.total === 'number' ? parsed.total : undefined;
    const totalPages = totalCount ? Math.max(1, Math.min(400, Math.ceil(totalCount / limit))) : undefined;
    const hasNextPage = totalPages ? safePage < totalPages : works.length >= limit;

    return {
      ok: true,
      siteUrl: 'https://mangadex.org',
      currentUrl: kw
        ? `https://mangadex.org/titles?q=${encodeURIComponent(kw)}&page=${safePage}`
        : `https://mangadex.org/titles?page=${safePage}`,
      siteName: 'MangaDex',
      engine: 'mangadex' as const,
      supportsSearch: true,
      page: safePage,
      totalPages,
      totalCount,
      hasNextPage,
      works,
      navLinks: [],
    };
  };

  const extractHtmlMangaWorksWeb = (
    html: string,
    pageUrl: string,
    siteName: string
  ): {
    works: WebMangaSiteWorkPreview[];
    navLinks: WebMangaSiteNavLink[];
    nextPageUrl: string;
    prevPageUrl: string;
    searchFormAction?: { actionUrl: string; paramName: string };
  } => {
    const works: WebMangaSiteWorkPreview[] = [];
    const seenWorkUrls = new Set<string>();
    const parsedPage = new URL(pageUrl);

    const isSkippableHref = (href: string): boolean => {
      if (!href) return true;
      const lower = href.toLowerCase();
      if (
        lower === pageUrl.toLowerCase() ||
        /\.(?:css|js|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot)(\?|$)/i.test(lower) ||
        /\/(?:login|register|signup|signin|logout|account|cart|checkout|privacy|terms|about|contact|rss|feed|faq)\b/i.test(
          lower
        )
      ) {
        return true;
      }
      return false;
    };

    const pickImgFromBlock = (block: string): string => {
      const imgs = block.match(/<img\b[^>]*>/gi) || [];
      for (const tag of imgs) {
        const attrs = parseTagAttributes(tag);
        const srcsetRaw = attrs['data-srcset'] || attrs.srcset || '';
        const srcsetFirst = srcsetRaw ? srcsetRaw.split(',')[0]?.trim().split(/\s+/)[0] || '' : '';
        const rawSrc =
          attrs['data-src'] ||
          attrs['data-original'] ||
          attrs['data-lazy-src'] ||
          attrs['data-cover'] ||
          attrs['data-thumb'] ||
          attrs['data-echo'] ||
          attrs.src ||
          srcsetFirst ||
          '';
        if (/^data:image\/svg/i.test(rawSrc) || /^data:image\/gif;base64,R0lGOD/i.test(rawSrc)) {
          continue;
        }
        const resolved = resolveCandidateUrl(rawSrc, pageUrl);
        if (!resolved) continue;
        const sig = `${resolved} ${attrs.class || ''} ${attrs.alt || ''}`.toLowerCase();
        if (/avatar|logo|icon|favicon|spinner|loading|placeholder|1x1|pixel|emoji|blank|\.svg(\?|$)/i.test(sig)) {
          continue;
        }
        return resolved;
      }
      const bgMatch = block.match(/background-image\s*:\s*url\(\s*['"]?([^'")\s]+)['"]?\s*\)/i);
      if (bgMatch?.[1]) {
        const resolved = resolveCandidateUrl(bgMatch[1], pageUrl);
        if (resolved && !/logo|icon|avatar|spinner|\.svg(\?|$)/i.test(resolved.toLowerCase())) {
          return resolved;
        }
      }
      return '';
    };

    const pickTitleFromBlock = (block: string, anchorTag: string, anchorInner: string): string => {
      const titleClassMatch = block.match(
        /<(?:div|span|p|a|h[1-5])[^>]*class="[^"]*(?:title|glink|name|caption|subject|heading)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span|p|a|h[1-5])>/i
      );
      if (titleClassMatch) {
        const t = cleanText(titleClassMatch[1].replace(/<[^>]+>/g, ' '));
        if (t.length >= 2 && t.length <= 220) return t;
      }
      const hMatch = block.match(/<h[1-5]\b[^>]*>([\s\S]*?)<\/h[1-5]>/i);
      if (hMatch) {
        const t = cleanText(hMatch[1].replace(/<[^>]+>/g, ' '));
        if (t.length >= 2 && t.length <= 220) return t;
      }
      const attrs = parseTagAttributes(anchorTag);
      if (attrs.title && cleanText(attrs.title).length >= 2) {
        return cleanText(attrs.title);
      }
      const imgMatch = block.match(/<img\b[^>]*>/i);
      if (imgMatch) {
        const imgAttrs = parseTagAttributes(imgMatch[0]);
        const alt = cleanText(imgAttrs.alt || imgAttrs.title || '');
        if (alt.length >= 2 && !/^(image|cover|thumb|img|poster)$/i.test(alt)) return alt;
      }
      return cleanText(anchorInner.replace(/<[^>]+>/g, ' '));
    };

    const tryPushBlock = (block: string) => {
      if (works.length >= 60) return;
      const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
      let am: RegExpExecArray | null;
      let bestHref = '';
      let bestTag = '';
      let bestInner = '';
      while ((am = anchorRe.exec(block)) !== null) {
        const fullTag = `<a${am[1]}>`;
        const attrs = parseTagAttributes(fullTag);
        const resolved = resolveCandidateUrl(attrs.href || '', pageUrl);
        if (!resolved || isSkippableHref(resolved)) continue;
        const innerText = cleanText(am[2].replace(/<[^>]+>/g, ' '));
        const hasImg = /<img\b/i.test(am[2]);
        const looksLikeWorkUrl =
          /\/(?:g|manga|comic|book|title|series|album|photos|gallery|work|detail|read|view|id)[/-]/i.test(resolved);
        if (!bestHref || looksLikeWorkUrl || hasImg || (innerText.length > 4 && !/^(更多|详情|阅读|read)$/i.test(innerText))) {
          bestHref = resolved;
          bestTag = fullTag;
          bestInner = am[2];
          if (looksLikeWorkUrl && hasImg) break;
        }
      }
      if (!bestHref || seenWorkUrls.has(bestHref)) return;

      const coverUrl = pickImgFromBlock(block);
      if (!coverUrl) return;

      const title = pickTitleFromBlock(block, bestTag, bestInner);
      if (!title || title.length < 2) return;

      seenWorkUrls.add(bestHref);

      let author: string | undefined;
      const authorMatch = block.match(
        /<(?:span|a|div|p)[^>]*class="[^"]*(?:author|artist|creator|circle|maker|uploader)[^"]*"[^>]*>([\s\S]*?)<\/(?:span|a|div|p)>/i
      );
      if (authorMatch) {
        const aText = cleanText(authorMatch[1].replace(/<[^>]+>/g, ' '));
        if (aText && aText.length <= 60 && aText !== title) author = aText;
      }

      const tags: string[] = [];
      const tagMatches = block.matchAll(
        /<(?:span|a|div)[^>]*class="[^"]*(?:tag|genre|gt|badge|cat)[^"]*"[^>]*>([\s\S]*?)<\/(?:span|a|div)>/gi
      );
      for (const tm of tagMatches) {
        const tg = cleanText(tm[1].replace(/<[^>]+>/g, ' '));
        if (tg && tg.length <= 24 && !tags.includes(tg) && tg !== title) {
          tags.push(tg);
          if (tags.length >= 4) break;
        }
      }

      let totalCount: number | undefined;
      let unit: string | undefined;
      const plainBlock = cleanText(block.replace(/<[^>]+>/g, ' '));
      const countMatch = plainBlock.match(/(\d{1,5})\s*(话|話|章|卷|页|頁|P|pages)\b/i);
      if (countMatch) {
        const n = Number(countMatch[1]);
        if (Number.isFinite(n) && n > 0) {
          totalCount = n;
          const uRaw = countMatch[2].toLowerCase();
          unit = uRaw === 'p' || uRaw === 'pages' || uRaw === '页' || uRaw === '頁' ? '页' : uRaw === '卷' ? '卷' : '话';
        }
      }

      works.push({
        id: `mweb-${works.length + 1}`,
        url: bestHref,
        title: title.slice(0, 180),
        author,
        coverUrl,
        siteName,
        tags,
        totalCount,
        unit,
      });
    };

    const blockContainers = [
      ...(html.match(/<article\b[^>]*>[\s\S]*?<\/article>/gi) || []),
      ...(html.match(/<li\b[^>]*>[\s\S]*?<\/li>/gi) || []),
      ...(html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || []),
      ...(html.match(
        /<div\b[^>]*class="[^"]*(?:manga|comic|book|gallery|thumb|item|card|post|entry|gl1t|gl3t|cover|unit|search_result)[^"]*"[^>]*>[\s\S]*?<\/div>/gi
      ) || []),
    ];
    for (const blk of blockContainers.slice(0, 380)) {
      tryPushBlock(blk);
    }

    if (works.length < 3) {
      const anchorBlocks = html.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || [];
      for (const ab of anchorBlocks.slice(0, 420)) {
        tryPushBlock(ab);
      }
    }

    // Detect GET search form inside HTML so generic comic sites support keyword search
    let searchFormAction: { actionUrl: string; paramName: string } | undefined;
    const formMatches = html.match(/<form\b[^>]*>[\s\S]*?<\/form>/gi) || [];
    for (const fm of formMatches) {
      const fmTagMatch = fm.match(/^<form\b([^>]*)>/i);
      const fmAttrs = fmTagMatch ? parseTagAttributes(`<form${fmTagMatch[1]}>`) : {};
      const method = (fmAttrs.method || 'get').toLowerCase();
      if (method !== 'get') continue;
      const inputMatches = fm.match(/<input\b[^>]*>/gi) || [];
      for (const inp of inputMatches) {
        const iAttrs = parseTagAttributes(inp);
        const iName = (iAttrs.name || '').trim();
        const iType = (iAttrs.type || 'text').toLowerCase();
        if (
          iName &&
          (iType === 'search' || iType === 'text' || !iAttrs.type) &&
          /^(?:q|s|k|kw|wd|key|keyword|search|query|title|name|f_search)$/i.test(iName)
        ) {
          const actionResolved = resolveCandidateUrl(fmAttrs.action || pageUrl, pageUrl) || pageUrl;
          searchFormAction = { actionUrl: actionResolved, paramName: iName };
          break;
        }
      }
      if (searchFormAction) break;
    }

    // Extract pagination & category nav links
    let nextPageUrl = '';
    let prevPageUrl = '';
    const navLinks: WebMangaSiteNavLink[] = [];
    const seenNav = new Set<string>();
    const allAnchors = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
    let nm: RegExpExecArray | null;
    while ((nm = allAnchors.exec(html)) !== null) {
      const tag = `<a${nm[1]}>`;
      const attrs = parseTagAttributes(tag);
      const resolved = resolveCandidateUrl(attrs.href || '', pageUrl);
      if (!resolved || isSkippableHref(resolved)) continue;
      const text = cleanText(nm[2].replace(/<[^>]+>/g, ' '));
      const rel = (attrs.rel || '').toLowerCase();

      if (!nextPageUrl && (rel === 'next' || /^(?:下一页|下一頁|next|›|»|>)$/i.test(text))) {
        nextPageUrl = resolved;
        continue;
      }
      if (!prevPageUrl && (rel === 'prev' || /^(?:上一页|上一頁|prev|previous|‹|«|<)$/i.test(text))) {
        prevPageUrl = resolved;
        continue;
      }

      if (navLinks.length < 16 && text.length >= 2 && text.length <= 22 && !seenWorkUrls.has(resolved)) {
        try {
          const u = new URL(resolved);
          if (u.hostname === parsedPage.hostname && !seenNav.has(resolved)) {
            const pathLower = u.pathname.toLowerCase();
            if (
              pathLower !== '/' &&
              (/(?:cat|category|tag|genre|sort|rank|top|new|hot|manga|comic|doujin|list|page|browse|latest|popular)/i.test(
                resolved
              ) ||
                text.length <= 10)
            ) {
              seenNav.add(resolved);
              navLinks.push({ label: text, url: resolved });
            }
          }
        } catch {
          // ignore
        }
      }
    }

    return { works, navLinks, nextPageUrl, prevPageUrl, searchFormAction };
  };

  app.post('/api/manga-site-browse', async (req, res) => {
    try {
      const rawUrlInput = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      if (!rawUrlInput) {
        res.status(400).json({ ok: false, error: '请输入要浏览的漫画网站地址' });
        return;
      }
      const page = typeof req.body?.page === 'number' ? req.body.page : Number(req.body?.page || 1) || 1;
      const keyword = typeof req.body?.keyword === 'string' ? req.body.keyword.trim() : '';
      const order = typeof req.body?.order === 'string' ? req.body.order.trim() : 'latestUploadedChapter';

      const normalizedInput = /^https?:\/\//i.test(rawUrlInput) ? rawUrlInput : `https://${rawUrlInput}`;
      const targetUrl = (await assertSafePublicHttpUrl(normalizedInput)).toString();
      const parsedTarget = new URL(targetUrl);
      const hostClean = parsedTarget.hostname.replace(/^www\./i, '').toLowerCase();
      const siteOrigin = `${parsedTarget.protocol}//${parsedTarget.host}`;
      const defaultSiteName = hostClean || parsedTarget.hostname;

      if (hostClean === 'mangadex.org' || hostClean === 'api.mangadex.org') {
        const titleUuidMatch = parsedTarget.pathname.match(/\/title\/([0-9a-f-]{20,})/i);
        const mdRes = await tryBrowseMangaDexWeb({
          page,
          keyword,
          order,
          singleId: titleUuidMatch?.[1],
        });
        if (mdRes) {
          res.json(mdRes);
          return;
        }
      }

      let fetchUrl = targetUrl;
      const isEhentai = /(?:^|\.)e-hentai\.org$/i.test(hostClean);
      const isNhentai = /(?:^|\.)nhentai\.(?:net|to|xxx)$/i.test(hostClean);
      const isWnacg = /(?:^|\.)wnacg\.[a-z]+$/i.test(hostClean);
      let usedRemoteSearch = false;

      if (keyword) {
        if (isEhentai) {
          fetchUrl = `https://e-hentai.org/?f_search=${encodeURIComponent(keyword)}&page=${Math.max(0, page - 1)}`;
          usedRemoteSearch = true;
        } else if (isNhentai) {
          fetchUrl = `${siteOrigin}/search/?q=${encodeURIComponent(keyword)}&page=${Math.max(1, page)}`;
          usedRemoteSearch = true;
        } else if (isWnacg) {
          fetchUrl = `${siteOrigin}/search/?q=${encodeURIComponent(keyword)}&p=${Math.max(1, page)}`;
          usedRemoteSearch = true;
        }
      }

      const fetchHtmlPage = async (urlToLoad: string) =>
        safeFetchWithRedirects(
          urlToLoad,
          {
            'User-Agent': BROWSER_UA,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8,en;q=0.7',
          },
          MAX_HTML_BYTES
        );

      let { finalUrl, response, bytes } = await fetchHtmlPage(fetchUrl);

      if (!response.ok) {
        res.status(502).json({
          ok: false,
          siteUrl: siteOrigin,
          currentUrl: finalUrl,
          siteName: defaultSiteName,
          engine: 'html',
          supportsSearch: isEhentai || isNhentai || isWnacg,
          page,
          hasNextPage: false,
          works: [],
          navLinks: [],
          error: `目标漫画站返回状态码 ${response.status}，可能存在访问限制或需配置代理`,
        });
        return;
      }

      let contentType = (response.headers.get('content-type') || '').toLowerCase();
      let textBody = decodeHtmlBytes(bytes, contentType);
      let meta = extractMetadataFromHtml(textBody, finalUrl);
      let siteTitle = meta.siteName || defaultSiteName;
      let extracted = extractHtmlMangaWorksWeb(textBody, finalUrl, siteTitle);

      // If user entered a search keyword on a generic site with a GET search form, execute that search
      if (keyword && !usedRemoteSearch && extracted.searchFormAction) {
        try {
          const searchTarget = new URL(extracted.searchFormAction.actionUrl);
          searchTarget.searchParams.set(extracted.searchFormAction.paramName, keyword);
          const safeSearchUrl = (await assertSafePublicHttpUrl(searchTarget.toString())).toString();
          const sr = await fetchHtmlPage(safeSearchUrl);
          if (sr.response.ok) {
            finalUrl = sr.finalUrl;
            contentType = (sr.response.headers.get('content-type') || '').toLowerCase();
            textBody = decodeHtmlBytes(sr.bytes, contentType);
            meta = extractMetadataFromHtml(textBody, finalUrl);
            siteTitle = meta.siteName || defaultSiteName;
            extracted = extractHtmlMangaWorksWeb(textBody, finalUrl, siteTitle);
            usedRemoteSearch = true;
          }
        } catch {
          // fallback to local filter below
        }
      }

      let filteredWorks = extracted.works;
      if (keyword && !usedRemoteSearch) {
        const kwLower = keyword.toLowerCase();
        filteredWorks = extracted.works.filter((w) =>
          [w.title, w.author || '', ...(w.tags || [])].join(' ').toLowerCase().includes(kwLower)
        );
      }

      res.json({
        ok: true,
        siteUrl: siteOrigin,
        currentUrl: finalUrl,
        siteName: siteTitle,
        engine: 'html',
        supportsSearch: Boolean(isEhentai || isNhentai || isWnacg || extracted.searchFormAction),
        page,
        hasNextPage: Boolean(extracted.nextPageUrl),
        nextPageUrl: extracted.nextPageUrl || undefined,
        prevPageUrl: extracted.prevPageUrl || undefined,
        works: filteredWorks,
        navLinks: extracted.navLinks,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '浏览目标漫画网站失败';
      res.status(400).json({ ok: false, error: msg });
    }
  });

  app.post('/api/manga-download-inspect', async (req, res) => {
    try {
      const rawUrlInput = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      if (!rawUrlInput) {
        res.status(400).json({ ok: false, error: '请输入要解析下载的漫画网页或章节地址' });
        return;
      }
      const normalizedInput = /^https?:\/\//i.test(rawUrlInput) ? rawUrlInput : `https://${rawUrlInput}`;
      const targetUrl = (await assertSafePublicHttpUrl(normalizedInput)).toString();
      const parsedTarget = new URL(targetUrl);
      const hostClean = parsedTarget.hostname.replace(/^www\./i, '').toLowerCase();

      if (hostClean === 'mangadex.org') {
        const segs = parsedTarget.pathname.split('/').filter(Boolean);
        if (segs[0] === 'chapter' && segs[1]) {
          const r = await fetch(`https://api.mangadex.org/at-home/server/${encodeURIComponent(segs[1])}`, {
            headers: { 'User-Agent': 'AnimeBoard/1.0', Accept: 'application/json' },
          });
          if (r.ok) {
            const json = (await r.json()) as { baseUrl?: string; chapter?: { hash?: string; data?: string[] } };
            const base = (json.baseUrl || 'https://uploads.mangadex.org').replace(/\/+$/, '');
            const hash = json.chapter?.hash || '';
            const dataArr = Array.isArray(json.chapter?.data) ? json.chapter.data : [];
            if (hash && dataArr.length > 0) {
              res.json({
                ok: true,
                url: targetUrl,
                title: `Chapter ${segs[1]}`,
                engine: 'mangadex',
                chapters: [],
                images: dataArr.map((f) => `${base}/data/${hash}/${f}`),
                error: '',
              });
              return;
            }
          }
        }
        if (segs[0] === 'title' && segs[1]) {
          const r = await fetch(
            `https://api.mangadex.org/manga/${encodeURIComponent(
              segs[1]
            )}/feed?limit=120&order[volume]=asc&order[chapter]=asc&contentRating[]=safe&contentRating[]=suggestive&contentRating[]=erotica`,
            { headers: { 'User-Agent': 'AnimeBoard/1.0', Accept: 'application/json' } }
          );
          if (r.ok) {
            const json = (await r.json()) as {
              data?: Array<{
                id?: string;
                attributes?: {
                  chapter?: string;
                  volume?: string;
                  title?: string;
                  translatedLanguage?: string;
                  pages?: number;
                };
              }>;
            };
            const chapters = (json.data || [])
              .filter((x) => x.id)
              .map((x) => {
                const a = x.attributes || {};
                const parts: string[] = [];
                if (a.volume) parts.push(`Vol.${a.volume}`);
                parts.push(a.chapter ? `Ch.${a.chapter}` : '单篇');
                if (a.title) parts.push(a.title.trim());
                const label = parts.join(' ');
                return {
                  id: String(x.id),
                  title: label,
                  label,
                  url: `https://mangadex.org/chapter/${x.id}`,
                  lang: a.translatedLanguage || undefined,
                  pagesCount: typeof a.pages === 'number' ? a.pages : undefined,
                };
              });
            res.json({
              ok: true,
              url: targetUrl,
              title: `MangaDex #${segs[1]}`,
              engine: 'mangadex',
              chapters,
              images: [],
              error: '',
            });
            return;
          }
        }
      }

      const { finalUrl, response, bytes } = await safeFetchWithRedirects(
        targetUrl,
        {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,ja;q=0.8,en;q=0.7',
        },
        MAX_HTML_BYTES
      );
      if (!response.ok) {
        res.status(502).json({
          ok: false,
          url: finalUrl,
          title: '',
          engine: 'html',
          chapters: [],
          images: [],
          error: `目标网页返回状态码 ${response.status}（如遇防爬/登录，请在浏览器纯净窗中点右下角「打包CBZ」）`,
        });
        return;
      }

      const html = decodeHtmlBytes(bytes, (response.headers.get('content-type') || '').toLowerCase());
      const meta = extractMetadataFromHtml(html, finalUrl);
      const images: string[] = [];
      const seenImg = new Set<string>();
      const badSig = /avatar|logo|icon|favicon|spinner|loading|placeholder|1x1|pixel|emoji|badge|banner|\.svg(\?|$)/i;
      const pushImg = (raw: string, extra = '') => {
        if (images.length >= 250 || !raw || /^data:/i.test(raw)) return;
        const resolved = resolveCandidateUrl(raw.replace(/\\\//g, '/'), finalUrl);
        if (!resolved || badSig.test(`${resolved} ${extra}`) || seenImg.has(resolved)) return;
        seenImg.add(resolved);
        images.push(resolved);
      };

      const imgRe = /<img\b([^>]*)>/gi;
      let im: RegExpExecArray | null;
      while ((im = imgRe.exec(html)) !== null) {
        const attrs = parseTagAttributes(`<img${im[1]}>`);
        const extra = `${attrs.class || ''} ${attrs.alt || ''}`;
        for (const k of ['data-src', 'data-original', 'data-lazy-src', 'data-url', 'src']) {
          if (attrs[k]) pushImg(attrs[k], extra);
        }
      }

      const jsUrlRe = /https?:\\?\/\\?\/[^"'\s<>\\]+\.(?:jpe?g|png|webp)(?:\?[^"'\s<>\\]*)?/gi;
      let jm: RegExpExecArray | null;
      while ((jm = jsUrlRe.exec(html)) !== null) {
        pushImg(jm[0]);
      }

      const chapters: Array<{ id: string; title: string; label: string; url: string }> = [];
      const seenChap = new Set<string>();
      let nextPageUrl: string | undefined;
      const aRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
      let am: RegExpExecArray | null;
      while ((am = aRe.exec(html)) !== null) {
        const attrs = parseTagAttributes(`<a${am[1]}>`);
        const resolved = resolveCandidateUrl(attrs.href || '', finalUrl);
        if (
          !resolved ||
          !/^https?:\/\//i.test(resolved) ||
          /\/(?:login|register|signup|signin|logout|privacy|terms|about|contact)\b/i.test(resolved)
        ) {
          continue;
        }
        if (/\.(?:jpe?g|png|webp)(?:\?|$)/i.test(resolved)) {
          pushImg(resolved);
          continue;
        }
        const text = cleanText(am[2].replace(/<[^>]+>/g, ' '));
        const rel = (attrs.rel || '').toLowerCase();
        if (!nextPageUrl && (rel === 'next' || /^(?:下一页|下一頁|next|›|»)$/i.test(text))) {
          nextPageUrl = resolved;
          continue;
        }
        if (chapters.length < 200 && !seenChap.has(resolved) && text.length >= 1 && text.length <= 100) {
          if (
            /\/(?:chapter|ep|read|view|comic-)/i.test(resolved) ||
            /(?:话|話|章|卷|ch\.|chapter|vol\.|ep\.)/i.test(text)
          ) {
            seenChap.add(resolved);
            chapters.push({
              id: `ch-${chapters.length + 1}`,
              title: text,
              label: text,
              url: resolved,
            });
          }
        }
      }

      res.json({
        ok: true,
        url: finalUrl,
        title: meta.title || '',
        engine: 'html',
        chapters,
        images,
        nextPageUrl,
        error: '',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '解析漫画下载资源失败';
      res.status(400).json({ ok: false, error: msg });
    }
  });

  app.post('/api/manga-download-image', async (req, res) => {
    try {
      const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      const rawRef = typeof req.body?.referer === 'string' ? req.body.referer.trim() : '';
      const targetUrl = (await assertSafePublicHttpUrl(rawUrl)).toString();
      let refHeader = new URL(targetUrl).origin;
      if (rawRef) {
        try {
          refHeader = (await assertSafePublicHttpUrl(rawRef)).toString();
        } catch {
          // keep origin
        }
      }
      const { response, bytes } = await safeFetchWithRedirects(
        targetUrl,
        {
          'User-Agent': BROWSER_UA,
          Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
          Referer: refHeader,
        },
        20 * 1024 * 1024
      );
      if (!response.ok || bytes.length < 128) {
        res.status(502).end();
        return;
      }
      const ct = response.headers.get('content-type') || 'image/jpeg';
      res.status(200);
      res.setHeader('Content-Type', ct);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(Buffer.from(bytes));
    } catch {
      if (!res.headersSent) res.status(400).end();
    }
  });

  app.get('/api/asmr-media-proxy', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const rawRef = typeof req.query.ref === 'string' ? req.query.ref : '';
    const isDownload = req.query.download === '1';
    const customFilename = typeof req.query.filename === 'string' ? req.query.filename.trim() : '';

    try {
      let currentUrl = (await assertSafePublicHttpUrl(rawUrl)).toString();
      let refererHeader = new URL(currentUrl).origin;
      if (rawRef) {
        try {
          refererHeader = (await assertSafePublicHttpUrl(rawRef)).toString();
        } catch {
          // keep origin referer
        }
      }

      const reqHeaders: Record<string, string> = {
        'User-Agent': BROWSER_UA,
        Accept: '*/*',
        Referer: refererHeader,
      };
      if (!isDownload && typeof req.headers.range === 'string' && /^bytes=\d*-\d*$/i.test(req.headers.range)) {
        reqHeaders.Range = req.headers.range;
      }

      let upstream: Response | null = null;
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30000);
        const r = await fetch(currentUrl, {
          method: 'GET',
          headers: reqHeaders,
          redirect: 'manual',
          signal: controller.signal,
        }).finally(() => clearTimeout(timer));

        if (r.status >= 300 && r.status < 400) {
          const loc = r.headers.get('location');
          if (!loc) throw new Error('重定向无效');
          currentUrl = (await assertSafePublicHttpUrl(new URL(loc, currentUrl).toString())).toString();
          continue;
        }
        upstream = r;
        break;
      }

      if (!upstream || (!upstream.ok && upstream.status !== 206)) {
        res.status(502).end();
        return;
      }

      const ct = upstream.headers.get('content-type') || 'application/octet-stream';
      const cr = upstream.headers.get('content-range');
      const cl = upstream.headers.get('content-length');
      const ar = upstream.headers.get('accept-ranges');

      res.status(upstream.status);
      res.setHeader('Content-Type', ct);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (cr) res.setHeader('Content-Range', cr);
      if (cl) res.setHeader('Content-Length', cl);
      if (ar) res.setHeader('Accept-Ranges', ar);
      if (isDownload) {
        const safeName = (customFilename || path.basename(new URL(currentUrl).pathname) || 'asmr_track.mp3').replace(
          /["\r\n\\/]/g,
          '_'
        );
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`);
      }

      if (!upstream.body) {
        res.end();
        return;
      }
      const reader = upstream.body.getReader();
      req.on('close', () => {
        void reader.cancel().catch(() => undefined);
      });
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          if (!res.write(Buffer.from(value))) {
            await new Promise<void>((resolve) => res.once('drain', resolve));
          }
        }
      }
      res.end();
    } catch {
      if (!res.headersSent) {
        res.status(400).end();
      } else {
        res.end();
      }
    }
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
