import { getTauriInvoke } from './links';

const COVERS_IDB_NAME = 'anime_tracker_covers_db';
const COVERS_STORE = 'covers';

interface StoredCoverRecord {
  id: string;
  blob: Blob;
  mime: string;
  updatedAt: number;
}

const objectUrlCache = new Map<string, string>();
const inFlightLoads = new Map<string, Promise<string | null>>();
const upgradedToWebpIds = new Set<string>();

const MAX_WEBP_COVER_DIM = 1280;
const WEBP_COVER_QUALITY = 0.84;
const MAX_PASSTHROUGH_WEBP_BYTES = 450 * 1024;

let coversIdbPromise: Promise<IDBDatabase | null> | null = null;

function openCoversIdb(): Promise<IDBDatabase | null> {
  if (coversIdbPromise) return coversIdbPromise;
  coversIdbPromise = new Promise((resolve) => {
    try {
      if (!window.indexedDB) return resolve(null);
      const req = indexedDB.open(COVERS_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(COVERS_STORE)) {
          req.result.createObjectStore(COVERS_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return coversIdbPromise;
}

function idbPutCover(record: StoredCoverRecord): Promise<boolean> {
  return openCoversIdb().then(
    (db) =>
      new Promise((resolve) => {
        if (!db) return resolve(false);
        try {
          const tx = db.transaction(COVERS_STORE, 'readwrite');
          tx.objectStore(COVERS_STORE).put(record);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch {
          resolve(false);
        }
      })
  );
}

function idbGetCover(id: string): Promise<StoredCoverRecord | null> {
  return openCoversIdb().then(
    (db) =>
      new Promise((resolve) => {
        if (!db) return resolve(null);
        try {
          const req = db.transaction(COVERS_STORE, 'readonly').objectStore(COVERS_STORE).get(id);
          req.onsuccess = () => resolve((req.result as StoredCoverRecord) || null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      })
  );
}

function idbDeleteCover(id: string): Promise<void> {
  return openCoversIdb().then(
    (db) =>
      new Promise((resolve) => {
        if (!db) return resolve();
        try {
          const tx = db.transaction(COVERS_STORE, 'readwrite');
          tx.objectStore(COVERS_STORE).delete(id);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      })
  );
}

export function getAllLocalCoverIds(): Promise<string[]> {
  return openCoversIdb().then(
    (db) =>
      new Promise((resolve) => {
        if (!db) return resolve([]);
        try {
          const req = db.transaction(COVERS_STORE, 'readonly').objectStore(COVERS_STORE).getAllKeys();
          req.onsuccess = () => {
            const keys = Array.isArray(req.result) ? req.result.map(String) : [];
            resolve(keys);
          };
          req.onerror = () => resolve([]);
        } catch {
          resolve([]);
        }
      })
  );
}

export async function clearAllLocalCovers(): Promise<void> {
  for (const url of objectUrlCache.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  objectUrlCache.clear();
  upgradedToWebpIds.clear();
  if (typeof window === 'undefined' || !window.indexedDB) return;
  await new Promise<void>((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(COVERS_IDB_NAME);
      req.onsuccess = () => {
        coversIdbPromise = null;
        resolve();
      };
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

function extFromMime(mime: string): string {
  const m = mime.toLowerCase();
  if (m.includes('webp')) return 'webp';
  if (m.includes('png')) return 'png';
  if (m.includes('gif')) return 'gif';
  if (m.includes('avif')) return 'avif';
  return 'jpg';
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('blob read failed'));
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('invalid data url'));
    };
    reader.readAsDataURL(blob);
  });
}

export function isDataImageUrl(src?: string): boolean {
  return /^data:image\//i.test(String(src || '').trim());
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const trimmed = String(dataUrl || '').trim();
    const match = trimmed.match(/^data:([^;,]+)(?:;[^;,]+)*;base64,([\s\S]+)$/i);
    if (!match) return null;
    const mime = match[1].toLowerCase();
    const cleanedB64 = match[2].replace(/\s+/g, '');
    const bin = atob(cleanedB64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

export async function convertBlobToWebp(
  blob: Blob,
  maxDim = MAX_WEBP_COVER_DIM,
  quality = WEBP_COVER_QUALITY
): Promise<Blob> {
  if (!blob || blob.size === 0) return blob;
  const mime = (blob.type || '').toLowerCase();
  if (mime === 'image/gif') return blob;
  if (mime === 'image/webp' && blob.size <= MAX_PASSTHROUGH_WEBP_BYTES) return blob;
  if (typeof document === 'undefined') return blob;

  return new Promise((resolve) => {
    let tempUrl = '';
    try {
      tempUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          if (!w || !h) {
            URL.revokeObjectURL(tempUrl);
            resolve(blob);
            return;
          }
          const scale = Math.min(1, maxDim / Math.max(w, h));
          const targetW = Math.max(1, Math.round(w * scale));
          const targetH = Math.max(1, Math.round(h * scale));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            URL.revokeObjectURL(tempUrl);
            resolve(blob);
            return;
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);
          canvas.toBlob(
            (out) => {
              URL.revokeObjectURL(tempUrl);
              if (out && out.size > 0 && out.type === 'image/webp') {
                if (mime === 'image/webp' && out.size >= blob.size) {
                  resolve(blob);
                } else {
                  resolve(out);
                }
              } else {
                resolve(blob);
              }
            },
            'image/webp',
            quality
          );
        } catch {
          URL.revokeObjectURL(tempUrl);
          resolve(blob);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(tempUrl);
        resolve(blob);
      };
      img.src = tempUrl;
    } catch {
      if (tempUrl) URL.revokeObjectURL(tempUrl);
      resolve(blob);
    }
  });
}

function shouldConvertBlobToWebp(blob: Blob): boolean {
  const mime = (blob.type || '').toLowerCase();
  if (mime === 'image/gif') return false;
  if (mime === 'image/webp') return blob.size > MAX_PASSTHROUGH_WEBP_BYTES;
  return true;
}

export function invalidateLocalCoverCache(coverId: string): void {
  const existing = objectUrlCache.get(coverId);
  if (existing) {
    try {
      URL.revokeObjectURL(existing);
    } catch {
      // ignore
    }
    objectUrlCache.delete(coverId);
  }
}

export function setMemoryCoverBlob(coverId: string, blob: Blob): string {
  invalidateLocalCoverCache(coverId);
  const url = URL.createObjectURL(blob);
  objectUrlCache.set(coverId, url);
  return url;
}

async function persistCoverBlobInternal(coverId: string, blob: Blob): Promise<boolean> {
  const mime = blob.type || 'image/webp';
  const okIdb = await idbPutCover({ id: coverId, blob, mime, updatedAt: Date.now() });
  setMemoryCoverBlob(coverId, blob);
  if (mime === 'image/webp' && blob.size <= MAX_PASSTHROUGH_WEBP_BYTES) {
    upgradedToWebpIds.add(coverId);
  }

  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      const buf = new Uint8Array(await blob.arrayBuffer());
      await invoke('cmd_save_manga_cover', {
        coverId,
        data: Array.from(buf),
        ext: extFromMime(mime),
      });
      return true;
    } catch {
      return okIdb;
    }
  }

  try {
    const dataUrl = await blobToDataUrl(blob);
    const res = await fetch('/api/manga-covers/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ coverId, dataUrl }),
    });
    return res.ok || okIdb;
  } catch {
    return okIdb;
  }
}

export async function saveLocalCoverBlob(coverId: string, rawBlob: Blob): Promise<boolean> {
  const blob = shouldConvertBlobToWebp(rawBlob) ? await convertBlobToWebp(rawBlob) : rawBlob;
  return persistCoverBlobInternal(coverId, blob);
}

export async function saveLocalCoverFromDataUrl(coverId: string, dataUrl: string): Promise<boolean> {
  const blob = dataUrlToBlob(dataUrl);
  if (!blob) return false;
  return saveLocalCoverBlob(coverId, blob);
}

export async function cacheRemoteCoverLocally(
  coverId: string,
  remoteUrl: string,
  pageUrl = '',
  forceRefresh = false
): Promise<boolean> {
  if (!/^https?:\/\//i.test(remoteUrl)) return false;
  if (forceRefresh) {
    invalidateLocalCoverCache(coverId);
    upgradedToWebpIds.delete(coverId);
  }

  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      const payload = (await invoke('cmd_cache_remote_manga_cover', {
        coverId,
        imageUrl: remoteUrl,
        pageUrl,
        saveRawToDisk: false,
      })) as { mime: string; data: number[] } | null;
      if (payload && Array.isArray(payload.data) && payload.data.length > 0) {
        const rawBlob = new Blob([new Uint8Array(payload.data)], {
          type: payload.mime || 'image/jpeg',
        });
        return await saveLocalCoverBlob(coverId, rawBlob);
      }
    } catch {
      // fall through to browser fetch fallback
    }
  } else {
    try {
      const refPart = /^https?:\/\//i.test(pageUrl) ? `&ref=${encodeURIComponent(pageUrl)}` : '';
      const proxyRes = await fetch(
        `/api/image-proxy?url=${encodeURIComponent(remoteUrl)}${refPart}`
      );
      if (proxyRes.ok) {
        const rawBlob = await proxyRes.blob();
        if (rawBlob.size > 0 && rawBlob.type.startsWith('image/') && !rawBlob.type.includes('svg')) {
          return await saveLocalCoverBlob(coverId, rawBlob);
        }
      }
    } catch {
      // fall through to server save / direct fetch
    }

    try {
      const saveRes = await fetch('/api/manga-covers/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ coverId, imageUrl: remoteUrl, pageUrl }),
      });
      if (saveRes.ok) {
        const imgRes = await fetch(`/api/manga-covers/${encodeURIComponent(coverId)}?t=${Date.now()}`);
        if (imgRes.ok) {
          const rawBlob = await imgRes.blob();
          if (rawBlob.size > 0 && rawBlob.type.startsWith('image/')) {
            return await saveLocalCoverBlob(coverId, rawBlob);
          }
        }
      }
    } catch {
      // fall through to direct fetch attempt
    }
  }

  try {
    const res = await fetch(remoteUrl, { mode: 'cors' });
    if (!res.ok) return false;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/') || blob.type.includes('svg') || blob.size === 0) {
      return false;
    }
    return await saveLocalCoverBlob(coverId, blob);
  } catch {
    return false;
  }
}

async function ensureBlobIsWebpStored(coverId: string, blob: Blob): Promise<Blob> {
  if (!shouldConvertBlobToWebp(blob) || upgradedToWebpIds.has(coverId)) {
    upgradedToWebpIds.add(coverId);
    return blob;
  }
  upgradedToWebpIds.add(coverId);
  const converted = await convertBlobToWebp(blob);
  if (converted !== blob && converted.type === 'image/webp') {
    await persistCoverBlobInternal(coverId, converted);
    return converted;
  }
  return blob;
}

export async function loadLocalCoverUrl(coverId: string): Promise<string | null> {
  if (!coverId) return null;
  const cached = objectUrlCache.get(coverId);
  if (cached) return cached;

  const pending = inFlightLoads.get(coverId);
  if (pending) return pending;

  const job = (async (): Promise<string | null> => {
    const rec = await idbGetCover(coverId);
    if (rec && rec.blob && rec.blob.size > 0) {
      const finalBlob = await ensureBlobIsWebpStored(coverId, rec.blob);
      return setMemoryCoverBlob(coverId, finalBlob);
    }

    const invoke = getTauriInvoke();
    if (invoke) {
      try {
        const payload = (await invoke('cmd_load_manga_cover', { coverId })) as
          | { mime: string; data: number[] }
          | null;
        if (payload && Array.isArray(payload.data) && payload.data.length > 0) {
          const rawBlob = new Blob([new Uint8Array(payload.data)], {
            type: payload.mime || 'image/jpeg',
          });
          if (shouldConvertBlobToWebp(rawBlob)) {
            const finalBlob = await ensureBlobIsWebpStored(coverId, rawBlob);
            return setMemoryCoverBlob(coverId, finalBlob);
          }
          await idbPutCover({ id: coverId, blob: rawBlob, mime: rawBlob.type, updatedAt: Date.now() });
          return setMemoryCoverBlob(coverId, rawBlob);
        }
      } catch {
        // ignore Tauri disk read error
      }
      return null;
    }

    try {
      const res = await fetch(`/api/manga-covers/${encodeURIComponent(coverId)}`);
      if (res.ok) {
        const rawBlob = await res.blob();
        if (rawBlob.size > 0 && rawBlob.type.startsWith('image/')) {
          if (shouldConvertBlobToWebp(rawBlob)) {
            const finalBlob = await ensureBlobIsWebpStored(coverId, rawBlob);
            return setMemoryCoverBlob(coverId, finalBlob);
          }
          await idbPutCover({ id: coverId, blob: rawBlob, mime: rawBlob.type, updatedAt: Date.now() });
          return setMemoryCoverBlob(coverId, rawBlob);
        }
      }
    } catch {
      // ignore offline/server error
    }
    return null;
  })();

  inFlightLoads.set(coverId, job);
  try {
    return await job;
  } finally {
    inFlightLoads.delete(coverId);
  }
}

export async function migrateExistingCoversToWebp(coverIds: string[]): Promise<number> {
  let convertedCount = 0;
  for (const coverId of coverIds) {
    if (!coverId || upgradedToWebpIds.has(coverId)) continue;
    const rec = await idbGetCover(coverId);
    if (rec && rec.blob && rec.blob.size > 0) {
      if (shouldConvertBlobToWebp(rec.blob)) {
        const prevType = rec.blob.type;
        const out = await ensureBlobIsWebpStored(coverId, rec.blob);
        if (out.type === 'image/webp' && (prevType !== 'image/webp' || out.size < rec.blob.size)) {
          convertedCount++;
        }
      } else {
        upgradedToWebpIds.add(coverId);
      }
      continue;
    }
    const url = await loadLocalCoverUrl(coverId);
    if (url) convertedCount++;
  }
  return convertedCount;
}

export async function deleteLocalCover(coverId?: string): Promise<void> {
  if (!coverId) return;
  invalidateLocalCoverCache(coverId);
  await idbDeleteCover(coverId);

  const invoke = getTauriInvoke();
  if (invoke) {
    try {
      await invoke('cmd_delete_manga_cover', { coverId });
    } catch {
      // ignore
    }
    return;
  }

  try {
    await fetch(`/api/manga-covers/${encodeURIComponent(coverId)}`, { method: 'DELETE' });
  } catch {
    // ignore
  }
}
