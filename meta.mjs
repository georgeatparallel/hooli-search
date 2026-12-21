// Lightweight, privacy-safe page metadata & favicon prefetcher.
// - Cookie-free (credentials: "omit"), no third-party favicon APIs.
// - Blocks loopback / private / link-local IPs to prevent SSRF.
// - Reads only the first ~32 KB of HTML (<head>) with a tight timeout.
// - Keeps an in-memory LRU cache (RAM only, cleared on restart).

const META_CACHE_MAX = 400;
const META_TTL_MS = 60 * 60 * 1000;
const MEDIA_CACHE_MAX = 300;
const MEDIA_TTL_MS = 60 * 60 * 1000;
const HEAD_MAX_BYTES = 36 * 1024;
const MEDIA_MAX_BYTES = 250 * 1024;

const metaCache = new Map();
const metaInFlight = new Map();
const mediaCache = new Map();

export function isBlockedHost(hostname) {
  const h = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!h || h === "localhost" || h.endsWith(".local") || h === "::1" || h === "0.0.0.0") return true;
  if (h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80")) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

export function validatePublicHttpUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (isBlockedHost(u.hostname)) return null;
    return u.href;
  } catch {
    return null;
  }
}

function lruGet(map, key) {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return null;
  }
  map.delete(key);
  map.set(key, entry);
  return entry.value;
}

function lruSet(map, max, ttl, key, value) {
  if (map.size >= max) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, { value, expiresAt: Date.now() + ttl });
}

function decodeEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();
}

function parseAttr(tag, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = tag.match(re);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? "") : "";
}

function resolvePublic(baseUrl, candidate) {
  if (!candidate) return null;
  try {
    const resolved = new URL(candidate, baseUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return null;
    if (isBlockedHost(resolved.hostname)) return null;
    return resolved.href;
  } catch {
    return null;
  }
}

export function fallbackSiteName(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.replace(/^www\./, "");
    const parts = host.split(".");
    // A shared suffix like gov.uk or com.au doesn't identify the publisher.
    if (parts.length > 2 && /\.(ac|co|com|edu|gov|net|org)\.[a-z]{2}$/.test(host)) {
      return parts.slice(-3).join(".");
    }
    const core = parts.length >= 2 ? parts[parts.length - 2] : parts[0];
    if (!core) return host;
    if (core.length <= 2) return core.toUpperCase();
    return core.charAt(0).toUpperCase() + core.slice(1);
  } catch {
    return "";
  }
}

function parseHeadHtml(html, pageUrl) {
  const headSlice = html.slice(0, HEAD_MAX_BYTES);
  let siteName = "";
  let imageUrl = null;
  let faviconUrl = null;
  let faviconScore = -1;

  // <meta ...> tags for og:site_name, application-name, og:image, twitter:image
  const metaTags = headSlice.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const prop = (parseAttr(tag, "property") || parseAttr(tag, "name")).toLowerCase();
    const content = parseAttr(tag, "content");
    if (!prop || !content) continue;
    if (!siteName && (prop === "og:site_name" || prop === "application-name")) {
      siteName = content.slice(0, 48);
    }
    if (!imageUrl && (prop === "og:image" || prop === "og:image:secure_url" || prop === "twitter:image")) {
      const resolved = resolvePublic(pageUrl, content);
      if (resolved && !/\.svg(?:$|\?)/i.test(resolved)) imageUrl = resolved;
    }
  }

  // <link rel="icon" ...> tags — prefer PNG/SVG/shortcut icon, then apple-touch-icon
  const linkTags = headSlice.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    const rel = parseAttr(tag, "rel").toLowerCase();
    if (!rel || !/\bicon\b/.test(rel)) continue;
    const href = parseAttr(tag, "href");
    const resolved = resolvePublic(pageUrl, href);
    if (!resolved) continue;
    const type = parseAttr(tag, "type").toLowerCase();
    const sizes = parseAttr(tag, "sizes").toLowerCase();
    let score = 1;
    if (rel === "icon" || rel === "shortcut icon") score = 4;
    else if (rel.includes("apple-touch-icon")) score = 3;
    if (type.includes("png") || /\.png(?:$|\?)/i.test(resolved)) score += 2;
    else if (type.includes("svg") || /\.svg(?:$|\?)/i.test(resolved)) score += 1;
    if (/\b(32x32|48x48|64x64|96x96|128x128|180x180)\b/.test(sizes)) score += 2;
    if (score > faviconScore) {
      faviconScore = score;
      faviconUrl = resolved;
    }
  }

  if (!faviconUrl) {
    try {
      const u = new URL(pageUrl);
      faviconUrl = `${u.origin}/favicon.ico`;
    } catch {
      faviconUrl = null;
    }
  }

  return {
    siteName: siteName || fallbackSiteName(pageUrl),
    faviconUrl,
    imageUrl,
  };
}

async function readUpTo(resp, maxBytes) {
  if (!resp.body) return Buffer.alloc(0);
  const reader = resp.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        const remaining = maxBytes - total;
        chunks.push(value.byteLength > remaining ? value.subarray(0, remaining) : value);
        total += value.byteLength;
      }
    }
  } catch {
    // partial read is fine
  } finally {
    reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks);
}

export async function fetchSinglePageMeta(rawUrl, timeoutMs = 2200) {
  const safeUrl = validatePublicHttpUrl(rawUrl);
  if (!safeUrl) return null;

  const cached = lruGet(metaCache, safeUrl);
  if (cached) return cached;

  if (metaInFlight.has(safeUrl)) return metaInFlight.get(safeUrl);

  const task = (async () => {
    const defaultMeta = {
      siteName: fallbackSiteName(safeUrl),
      faviconUrl: `${new URL(safeUrl).origin}/favicon.ico`,
      imageUrl: null,
    };
    try {
      const resp = await fetch(safeUrl, {
        method: "GET",
        credentials: "omit",
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
        },
      });
      const finalUrl = validatePublicHttpUrl(resp.url) || safeUrl;
      const ctype = (resp.headers.get("content-type") || "").toLowerCase();
      if (!resp.ok || !ctype.includes("text/html")) {
        lruSet(metaCache, META_CACHE_MAX, META_TTL_MS, safeUrl, defaultMeta);
        return defaultMeta;
      }
      const buf = await readUpTo(resp, HEAD_MAX_BYTES);
      const parsed = parseHeadHtml(buf.toString("utf8"), finalUrl);
      lruSet(metaCache, META_CACHE_MAX, META_TTL_MS, safeUrl, parsed);
      return parsed;
    } catch {
      lruSet(metaCache, META_CACHE_MAX, 5 * 60 * 1000, safeUrl, defaultMeta);
      return defaultMeta;
    } finally {
      metaInFlight.delete(safeUrl);
    }
  })();

  metaInFlight.set(safeUrl, task);
  return task;
}

/**
 * Kick off parallel prefetches for a list of result URLs.
 * Waits up to `budgetMs` so fast/cached pages render with favicons immediately,
 * while slow pages keep finishing in the background for async hydration.
 */
export async function prefetchBatchMeta(urls, { budgetMs = 450 } = {}) {
  const unique = [...new Set(urls.map(validatePublicHttpUrl).filter(Boolean))];
  const tasks = unique.map((u) => fetchSinglePageMeta(u));

  if (budgetMs > 0 && tasks.length) {
    await Promise.race([
      Promise.allSettled(tasks),
      new Promise((resolve) => setTimeout(resolve, budgetMs)),
    ]);
  }

  const out = new Map();
  let pending = 0;
  for (const u of unique) {
    const hit = lruGet(metaCache, u);
    if (hit) {
      out.set(u, hit);
    } else {
      pending++;
    }
  }
  return { meta: out, pending };
}

export async function fetchMediaBytes(rawUrl, timeoutMs = 2500) {
  const safeUrl = validatePublicHttpUrl(rawUrl);
  if (!safeUrl) return null;

  const cached = lruGet(mediaCache, safeUrl);
  if (cached !== null) return cached;

  try {
    const resp = await fetch(safeUrl, {
      method: "GET",
      credentials: "omit",
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
        Accept: "image/avif,image/webp,image/png,image/svg+xml,image/x-icon,image/*;q=0.8,*/*;q=0.1",
      },
    });
    if (!resp.ok || !validatePublicHttpUrl(resp.url)) {
      lruSet(mediaCache, MEDIA_CACHE_MAX, 10 * 60 * 1000, safeUrl, false);
      return false;
    }
    const ctype = (resp.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!ctype.startsWith("image/") && !ctype.includes("icon") && !ctype.includes("octet-stream")) {
      lruSet(mediaCache, MEDIA_CACHE_MAX, 10 * 60 * 1000, safeUrl, false);
      return false;
    }
    const buf = await readUpTo(resp, MEDIA_MAX_BYTES);
    if (!buf.length) {
      lruSet(mediaCache, MEDIA_CACHE_MAX, 10 * 60 * 1000, safeUrl, false);
      return false;
    }
    const resolvedType = ctype.startsWith("image/") ? ctype : "image/x-icon";
    const payload = { contentType: resolvedType, body: buf };
    lruSet(mediaCache, MEDIA_CACHE_MAX, MEDIA_TTL_MS, safeUrl, payload);
    return payload;
  } catch {
    lruSet(mediaCache, MEDIA_CACHE_MAX, 10 * 60 * 1000, safeUrl, false);
    return false;
  }
}
