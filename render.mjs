// Clean Google-inspired HTML renderer for Hooli Search.
// - Prefetched favicons, site names, and og:image thumbnails (with async hydration)
// - Bolded query terms in snippets + inline underlined "Read more" opening the link directly
// - Zero-waste pagination for Parallel Web and Image Search

import { PARALLEL_ICON, PARALLEL_LOGO } from "./logos.mjs";
import { fallbackSiteName } from "./meta.mjs";

export { PARALLEL_ICON, PARALLEL_LOGO };

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHref(url) {
  try {
    const u = new URL(url);
    if (u.protocol === "http:" || u.protocol === "https:") return u.href;
  } catch {
    // ignore
  }
  return null;
}

export function formatBreadcrumb(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const origin = `${u.protocol}//${u.hostname}`;
    const segs = u.pathname
      .split("/")
      .filter(Boolean)
      .slice(0, 3);
    const trail = segs.length ? " › " + segs.join(" › ") : "";
    const full = origin + trail;
    return full.length > 56 ? full.slice(0, 53) + "…" : full;
  } catch {
    return String(rawUrl || "");
  }
}

export function formatHost(rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "");
  } catch {
    return String(rawUrl || "");
  }
}

export function formatDate(rawDate) {
  if (!rawDate) return "";
  const d = new Date(rawDate);
  if (Number.isNaN(d.getTime())) return String(rawDate).slice(0, 16);
  const day = d.getDate();
  const month = d.toLocaleDateString("en-US", { month: "short" });
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

function stripMarkdownNoise(raw) {
  return String(raw || "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1$2")
    .replace(/(?:^|\s)#{1,6}\s+/g, " ")
    .replace(/^>+\s*/gm, "")
    .replace(/^[-*•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isBoilerplateLine(line) {
  const t = line.trim();
  if (!t) return true;
  if (t.length < 18 && /^(tl;dr|summary|overview|contents|table of contents|advertisement|share|menu|skip to content|read more|\.{2,}|…|—+)$/i.test(t)) return true;
  if (/^\|.*\|/.test(t) || /\|[\s-]{2,}\|/.test(t)) return true;
  if (/^https?:\/\/\S+$/.test(t)) return true;
  if (t.length < 90 && /\b\d+\s*min\s+read\b/i.test(t)) return true;
  if (t.length < 48 && /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{4}/i.test(t)) return true;
  return false;
}

function highlightQueryTerms(escapedText, query) {
  const stop = new Set(["the", "and", "for", "with", "that", "this", "from", "into", "what", "how", "are", "was", "your"]);
  const words = [...new Set(
    String(query || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !stop.has(w)),
  )].slice(0, 8);
  if (!words.length) return escapedText;
  const pattern = words
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  return escapedText.replace(new RegExp(`\\b(${pattern})\\b`, "gi"), "<strong>$1</strong>");
}

export function buildSnippetText(result) {
  const excerpts = Array.isArray(result.excerpts) ? result.excerpts.filter(Boolean) : [];
  const rawJoined = excerpts.join("\n\n").trim();
  if (!rawJoined) return "";

  const cleanLines = [];
  for (const block of excerpts) {
    for (const rawLine of String(block).replace(/\r\n/g, "\n").split("\n")) {
      if (isBoilerplateLine(rawLine)) continue;
      const cleaned = stripMarkdownNoise(rawLine);
      if (cleaned.length < 20) continue;
      if (result.title && cleaned.toLowerCase() === result.title.trim().toLowerCase()) continue;
      cleanLines.push(cleaned);
    }
  }

  let snippet = cleanLines.join(" ").replace(/\s+/g, " ").trim();
  if (!snippet) snippet = stripMarkdownNoise(rawJoined);

  const limit = 195;
  if (snippet.length > limit) {
    snippet = snippet.slice(0, limit).replace(/\s+\S*$/, "").replace(/[,;:\-–.]+$/, "");
  }
  return snippet;
}

function mediaProxyUrl(raw) {
  return `/api/media?u=${encodeURIComponent(raw)}`;
}

export function renderResultCard(result, { query = "", shared = false, compact = false } = {}) {
  const safeUrl = safeHref(result.url) || "#";
  const crumb = formatBreadcrumb(result.url);
  const dateStr = formatDate(result.publishDate);
  const snippet = buildSnippetText(result);
  const highlighted = snippet ? highlightQueryTerms(escapeHtml(snippet), query) : "";

  const meta = result.meta || null;
  const siteName = meta?.siteName || fallbackSiteName(result.url) || formatHost(result.url);
  const letter = (siteName[0] || formatHost(result.url)[0] || "•").toUpperCase();
  const faviconSrc = meta?.faviconUrl ? mediaProxyUrl(meta.faviconUrl) : "";
  const thumbSrc = !compact && meta?.imageUrl ? mediaProxyUrl(meta.imageUrl) : "";
  const needsHydrate = !meta && safeUrl !== "#";

  return `
<article class="result-card${compact ? " compact" : ""}" data-source="${escapeHtml(result.source)}" data-key="${escapeHtml(result.key || "")}"${needsHydrate ? ` data-hydrate-url="${escapeHtml(safeUrl)}"` : ""}>
  <div class="result-main">
    <div class="result-site">
      <a class="result-favicon" href="${escapeHtml(safeUrl)}" rel="noopener noreferrer" tabindex="-1" aria-hidden="true">
        <span class="favicon-letter">${escapeHtml(letter)}</span>
        ${faviconSrc ? `<img class="favicon-img" src="${escapeHtml(faviconSrc)}" alt="" width="18" height="18" loading="lazy">` : ""}
      </a>
      <div class="result-site-text">
        <a class="result-site-name" href="${escapeHtml(safeUrl)}" rel="noopener noreferrer">${escapeHtml(siteName)}</a>
        <div class="result-crumb">
          <span title="${escapeHtml(safeUrl)}">${escapeHtml(crumb)}</span>
          ${shared ? `<span class="meta-dot">·</span><span class="shared-tag">Shared</span>` : ""}
        </div>
      </div>
    </div>
    <h2 class="result-title"><a href="${escapeHtml(safeUrl)}" rel="noopener noreferrer">${escapeHtml(result.title)}</a></h2>
    ${highlighted ? `<p class="result-snippet">${dateStr ? `<span class="snippet-date">${escapeHtml(dateStr)} — </span>` : ""}${highlighted} … <a class="read-more" href="${escapeHtml(safeUrl)}" rel="noopener noreferrer">Read more</a></p>` : ""}
  </div>
  ${!compact ? `<a class="result-thumb-link${thumbSrc ? "" : " is-empty"}" href="${escapeHtml(safeUrl)}" rel="noopener noreferrer" tabindex="-1" aria-hidden="true">${thumbSrc ? `<img class="result-thumb" src="${escapeHtml(thumbSrc)}" alt="" loading="lazy">` : ""}</a>` : ""}
</article>`;
}

function renderPagination({ query, tab = "web", page = 1, totalPages = null, knownPages = 1, hasNext = false }) {
  if (page <= 1 && !hasNext) return "";

  const hrefFor = (p) => {
    const params = new URLSearchParams({ q: query });
    if (tab === "images") params.set("t", "images");
    if (p > 1) params.set("page", String(p));
    return `/search?${params.toString()}`;
  };

  const maxShown = totalPages
    ? totalPages
    : Math.max(knownPages, page + (hasNext ? 1 : 0));

  const nums = [];
  for (let p = 1; p <= maxShown; p++) {
    if (p === page) {
      nums.push(`<span class="page-link active" aria-current="page">${p}</span>`);
    } else {
      nums.push(`<a class="page-link" href="${hrefFor(p)}">${p}</a>`);
    }
  }

  return `
<nav class="pagination" aria-label="Pagination">
  ${page > 1 ? `<a class="page-link page-nav" href="${hrefFor(page - 1)}">Previous</a>` : ""}
  <div class="page-nums">${nums.join("")}</div>
  ${hasNext ? `<a class="page-link page-nav" href="${hrefFor(page + 1)}">Next</a>` : ""}
</nav>`;
}

const SEARCH_FOOTER = `<footer class="anon-footer">Search powered by Parallel</footer>`;

function accountControl({ signedIn, organization, localUrl } = {}) {
  const lifetime = process.platform === "darwin"
    ? "macOS Keychain keeps you signed in across restarts. Sign in again after 30 days of inactivity."
    : "You stay signed in until the server restarts or after 30 days of inactivity.";
  const title = signedIn ? "Parallel account" : "Sign in with Parallel";
  const message = signedIn
    ? "Parallel searches and AI Mode web tools use your account. Sign out to return to anonymous search."
    : "Get higher rate limits and up to 20 images per request. Parallel charges your account for searches and AI Mode web tools after any included free usage.";
  return `
    <button class="account-button" type="button" aria-haspopup="dialog" aria-label="${title}" title="${title}" data-signed-in="${!!signedIn}">
      ${PARALLEL_ICON}<span>${title}</span>
    </button>
    <dialog class="account-dialog" aria-labelledby="account-title" aria-describedby="account-details">
      ${PARALLEL_ICON}
      <h2 id="account-title">${title}</h2>
      ${organization ? `<strong>${escapeHtml(organization)}</strong>` : ""}
      <p id="account-details">${message}</p>
      ${!signedIn && !localUrl ? `<p>${lifetime}</p>` : ""}
      ${localUrl ? "<p>To sign in, open Hooli at its local address.</p>" : ""}
      <p role="alert" hidden></p>
      <div class="account-actions">
        <form method="dialog"><button type="submit" autofocus>${signedIn ? "Close" : "Cancel"}</button></form>
        ${localUrl
          ? `<a class="account-action" href="${escapeHtml(localUrl)}">Open local Hooli</a>`
          : `<button type="button" class="account-action" data-action="${signedIn ? "logout" : "login"}">${signedIn ? "Sign out" : "Continue to Parallel"}</button>`}
      </div>
    </dialog>`;
}

export function vendorIcon() {
  return "/favicon.png?v=3";
}

export function documentStart({ title, icon = "/favicon.png?v=3", bodyClass = "" }) {
  const safe = escapeHtml(title);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <title>${safe}</title>
  <link rel="preload" href="/fonts/google-sans-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="icon" href="${escapeHtml(icon)}">
  <link rel="stylesheet" href="/styles.css">
</head>
<body${bodyClass ? ` class="${escapeHtml(bodyClass)}"` : ""}>
`;
}

export function renderSearchStart(query, tab, accountUI) {
  const status = tab === "images" ? "Finding images…" : tab === "ai" ? "Opening AI Mode…" : "Searching…";
  return documentStart({ title: query, bodyClass: "page-" + tab }) + renderTopbar({ query, tab, accountUI }) + `
<script>${GLOBAL_UI_SCRIPT}${KEYBOARD_SCRIPT}</script>
<div class="search-loading" role="status">
  <span>${status}</span>
  <div class="placeholder-lines" aria-hidden="true"><i></i><i></i><i></i></div>
</div>`;
}

export function documentEnd(body, script = "") {
  return `${body}
<script>${script}</script>
</body>
</html>`;
}

const FIELD_X = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4.25 4.25l7.5 7.5M11.75 4.25l-7.5 7.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;

const POPUP_X = `<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M2.25 2.25l7.5 7.5M9.75 2.25l-7.5 7.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;

const OUTBOUND_ICON = `<svg class="menu-outbound" viewBox="0 0 14 14" width="13" height="13" aria-hidden="true"><path d="M5.25 2.75h6v6M11.25 2.75L4 10" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const PLUS_ICON = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 3.25v9.5M3.25 8h9.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;

const STOP_ICON = `<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1.5" fill="currentColor"/></svg>`;

const COPY_ICON = `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="5.25" y="5.25" width="8" height="8.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.35"/><path d="M10.75 5.25V3.75a1.5 1.5 0 0 0-1.5-1.5h-5a1.5 1.5 0 0 0-1.5 1.5v6a1.5 1.5 0 0 0 1.5 1.5h1" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>`;

const SHARE_ICON = `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M8 2.5v7M5.25 5.25 8 2.5l2.75 2.75M3.5 9.25v2.75a1.5 1.5 0 0 0 1.5 1.5h6a1.5 1.5 0 0 0 1.5-1.5V9.25" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const CHECK_ICON = `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M3.25 8.5 6.5 11.75 12.75 4.75" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const FILE_ICON = `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M4.25 2.25h4.8l2.7 2.7v8.8a1 1 0 0 1-1 1h-6.5a1 1 0 0 1-1-1V3.25a1 1 0 0 1 1-1Z" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/><path d="M9 2.25v2.8h2.75" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/></svg>`;

const SIDEBAR_ICON = `<svg viewBox="0 0 16 16" width="17" height="17" aria-hidden="true"><rect x="1.75" y="2.5" width="12.5" height="11" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.35"/><path d="M5.75 2.5v11" fill="none" stroke="currentColor" stroke-width="1.35"/></svg>`;

const SPARKLE_ICON = `<svg class="sparkle-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 1.5L9.55 6.45L14.5 8L9.55 9.55L8 14.5L6.45 9.55L1.5 8L6.45 6.45L8 1.5Z" fill="currentColor"/></svg>`;

const SEND_BUTTON = `<button type="submit" class="ai-send" aria-label="Send follow-up" title="Send follow-up">
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 20V4m-7 7 7-7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
</button>`;

function searchFieldButtons(filled) {
  return `<button type="button" class="search-clear" aria-label="Clear search"${filled ? "" : " hidden"}>${FIELD_X}</button><button class="search-submit" type="submit" aria-label="Search" title="Search"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5" stroke-linecap="round"/></svg></button>`;
}

function renderTopbar({ query = "", tab = "web", accountUI }) {
  const qEnc = encodeURIComponent(query);
  const isAi = tab === "ai";
  const isImages = tab === "images";
  const isSearch = tab === "web";

  return `
<header class="topbar">
  <div class="topbar-inner">
    <div class="search-row">
      <a class="logo-link" href="/" aria-label="Hooli"><img class="mark" src="/brand/hooli.png" alt="Hooli"></a>
      <form class="search-form" action="/search" method="GET">
        <input id="q" class="search-input" aria-label="Search" type="text" inputmode="search" name="q" value="${escapeHtml(query)}" placeholder="Search" autocomplete="off" spellcheck="false">
        ${isImages ? '<input type="hidden" name="t" value="images">' : ""}
        ${isAi ? '<input type="hidden" name="t" value="ai">' : ""}
        ${searchFieldButtons(Boolean(query))}
      </form>
      <div class="tools">
        ${accountControl(accountUI)}
        <div class="menu">
          <button type="button" class="hamburger" aria-label="Menu" aria-haspopup="true" aria-expanded="false">
            <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M2.5 4.25h11M2.5 8h11M2.5 11.75h11" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
          </button>
          <div class="menu-panel" role="menu">
            <a class="menu-item" role="menuitem" href="${query ? `https://duckduckgo.com/?q=${qEnc}` : "https://duckduckgo.com/"}" rel="noopener noreferrer">
              <span>DuckDuckGo</span>
              ${OUTBOUND_ICON}
            </a>
            <a class="menu-item" role="menuitem" href="${query ? `https://www.startpage.com/sp/search?query=${qEnc}` : "https://www.startpage.com/"}" rel="noopener noreferrer">
              <span>Startpage</span>
              ${OUTBOUND_ICON}
            </a>
            <a class="menu-item" role="menuitem" href="${query ? `https://search.brave.com/search?q=${qEnc}` : "https://search.brave.com/"}" rel="noopener noreferrer">
              <span>Brave</span>
              ${OUTBOUND_ICON}
            </a>
          </div>
        </div>
      </div>
    </div>
    ${query ? `
    <nav class="mode-bar" aria-label="Search views">
      <button type="button" class="ai-sidebar-toggle" id="ai-sidebar-toggle" aria-label="Recent chats" title="Recent chats" aria-expanded="false" aria-controls="ai-history-drawer">${SIDEBAR_ICON}</button>
      <a class="mode-tab mode-tab-ai${isAi ? " active" : ""}"${isAi ? ' aria-current="page"' : ""} href="/search?q=${qEnc}&t=ai">${SPARKLE_ICON}<span>AI Mode</span></a>
      <a class="mode-tab${isSearch ? " active" : ""}"${isSearch ? ' aria-current="page"' : ""} href="/search?q=${qEnc}">Search</a>
      <a class="mode-tab${isImages ? " active" : ""}"${isImages ? ' aria-current="page"' : ""} href="/search?q=${qEnc}&t=images">Images</a>
    </nav>` : ""}
  </div>
</header>${query ? `
<div class="ai-history-backdrop" id="ai-history-backdrop" hidden></div>
<aside inert class="ai-history-drawer" id="ai-history-drawer" aria-label="Recent chats" aria-hidden="true">
  <div class="ai-history-head">
    <span class="ai-history-title">Recent <span class="ai-history-count" id="ai-history-count"></span></span>
    <button type="button" class="ai-history-clear" id="ai-history-close" aria-label="Close recent chats">${FIELD_X}</button>
    <button type="button" class="ai-history-clear" id="ai-history-clear">Clear</button>
  </div>
  <div class="ai-history-list" id="ai-history-list"></div>
</aside>` : ""}`;
}

const GLOBAL_UI_SCRIPT = `
(() => {
  const account = document.querySelector(".account-button");
  const dialog = document.querySelector(".account-dialog");
  const action = dialog.querySelector("button.account-action");
  account.addEventListener("click", () => dialog.showModal());
  const notice = document.getElementById("account-notice");
  if (notice && location.hash) {
    const messages = {
      "#login-storage-error": "Couldn’t save your sign-in. Check access to macOS Keychain and try again.",
      "#login-error": "Sign-in failed or expired. Please try again.",
      "#login-canceled": "Sign-in canceled.",
      "#logout-storage-error": "Signed out of this browser. Hooli couldn’t clear Keychain. Revoke access in Parallel’s connected apps.",
      "#revocation-error": "Signed out locally. Parallel couldn’t confirm revocation. Check your connected apps.",
      "#signed-out": "Signed out. Searches are anonymous again.",
      "#signed-in": "Signed in with Parallel. Searches now use your account.",
    };
    const key = location.hash;
    if (messages[key]) {
      history.replaceState(null, "", "/");
      if ((key === "#signed-in" && account.dataset.signedIn === "false") ||
          (key === "#signed-out" && account.dataset.signedIn === "true")) {
        notice.textContent = "Reload Hooli to check your sign-in status.";
      } else {
        notice.textContent = messages[key];
      }
      notice.hidden = false;
      if (key === "#signed-in" || key === "#signed-out") setTimeout(() => { notice.hidden = true; }, 6000);
    }
  }
  action?.addEventListener("click", async () => {
    const error = dialog.querySelector("[role=alert]");
    const label = action.textContent;
    error.hidden = true;
    action.disabled = true;
    action.textContent = action.dataset.action === "login" ? "Connecting…" : "Signing out…";
    try {
      const response = await fetch("/auth/" + action.dataset.action, {
        method: "POST", headers: { "X-Hooli-Auth": "1" }, redirect: "error",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (action.dataset.action === "logout") {
        location.replace(result.next);
      } else if (dialog.open) {
        location.assign(result.next);
      }
    } catch (err) {
      error.textContent = err.message || "Couldn’t reach Parallel. Please try again.";
      error.hidden = false;
    } finally {
      action.disabled = false;
      action.textContent = label;
    }
  });
  const menu = document.querySelector(".menu");
  const burger = document.querySelector(".hamburger");
  if (menu && burger) {
    const open = (value) => burger.setAttribute("aria-expanded", value ? "true" : "false");
    burger.addEventListener("click", () => open(burger.getAttribute("aria-expanded") !== "true"));
    document.addEventListener("click", (event) => {
      if (!menu.contains(event.target)) open(false);
    });
    menu.addEventListener("focusout", (event) => {
      if (!menu.contains(event.relatedTarget)) open(false);
    });
    menu.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        open(false);
        burger.focus();
      }
    });
  }
  document.querySelectorAll(".search-form").forEach((form) => {
    const input = form.querySelector(".search-input");
    const clear = form.querySelector(".search-clear");
    if (!input || !clear) return;
    form.addEventListener("submit", (event) => {
      input.value = input.value.trim();
      if (!input.value) {
        event.preventDefault();
        input.focus();
      }
    });
    let lastCleared = null;
    let canRedoClear = false;
    const sync = () => {
      const filled = input.value.trim().length > 0;
      clear.hidden = !filled;
    };
    input.addEventListener("input", () => {
      if (input.value !== "") {
        lastCleared = null;
        canRedoClear = false;
      }
      sync();
    });
    clear.addEventListener("click", () => {
      if (input.value) lastCleared = input.value;
      canRedoClear = false;
      input.focus();
      input.setSelectionRange(0, input.value.length);
      if (!document.execCommand("delete")) {
        input.value = "";
      }
      if (input.value !== "") input.value = "";
      sync();
    });
    input.addEventListener("keydown", (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || e.altKey || e.key.toLowerCase() !== "z") return;
      if (!e.shiftKey && input.value === "" && lastCleared) {
        e.preventDefault();
        const restored = lastCleared;
        input.value = restored;
        input.setSelectionRange(restored.length, restored.length);
        canRedoClear = true;
        sync();
      } else if (e.shiftKey && canRedoClear && lastCleared && input.value === lastCleared) {
        e.preventDefault();
        input.value = "";
        canRedoClear = false;
        sync();
      }
    });
    sync();
  });

  // Global Recent AI Threads sidebar drawer (available on all tabs)
  const sidebarToggle = document.getElementById("ai-sidebar-toggle");
  const historyDrawer = document.getElementById("ai-history-drawer");
  const historyBackdrop = document.getElementById("ai-history-backdrop");
  const historyList = document.getElementById("ai-history-list");
  const historyCount = document.getElementById("ai-history-count");
  const historyClear = document.getElementById("ai-history-clear");
  if (sidebarToggle && historyDrawer && historyList) {
    const IDX_KEY = "hooli.ai.thread.index";
    const MAX_T = 10;
    const relTime = (ts) => {
      if (!ts) return "";
      const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
      if (diff < 60) return "just now";
      if (diff < 3600) return Math.floor(diff / 60) + "m ago";
      if (diff < 86400) return Math.floor(diff / 3600) + "h ago";
      return Math.floor(diff / 86400) + "d ago";
    };
    const readAll = () => {
      try {
        const idx = JSON.parse(localStorage.getItem(IDX_KEY) || "[]");
        if (!Array.isArray(idx)) return [];
        const out = [];
        const keep = [];
        for (const k of idx) {
          if (keep.length >= MAX_T) { localStorage.removeItem(k); continue; }
          try {
            const raw = localStorage.getItem(k);
            if (!raw) continue;
            const parsed = JSON.parse(raw);
            if (parsed && parsed.query && Array.isArray(parsed.turns) && parsed.turns.length) {
              out.push({ key: k, ...parsed });
              keep.push(k);
            }
          } catch {}
        }
        if (keep.length !== idx.length) localStorage.setItem(IDX_KEY, JSON.stringify(keep));
        return out;
      } catch { return []; }
    };
    const removeOne = (key) => {
      try {
        localStorage.removeItem(key);
        const idx = JSON.parse(localStorage.getItem(IDX_KEY) || "[]");
        if (Array.isArray(idx)) localStorage.setItem(IDX_KEY, JSON.stringify(idx.filter((x) => x !== key)));
      } catch {}
    };
    const clearAll = () => {
      try {
        const idx = JSON.parse(localStorage.getItem(IDX_KEY) || "[]");
        if (Array.isArray(idx)) for (const k of idx) localStorage.removeItem(k);
        localStorage.removeItem(IDX_KEY);
      } catch {}
    };
    const renderHistory = () => {
      const items = readAll();
      if (historyCount) historyCount.textContent = items.length ? items.length + " / " + MAX_T : "";
      if (historyClear) historyClear.hidden = items.length === 0;
      if (!items.length) {
        historyList.innerHTML = '<p class="ai-history-empty">No recent threads yet.</p>';
        return;
      }
      const urlP = new URLSearchParams(location.search);
      const curQ = (urlP.get("q") || "").trim().toLowerCase();
      const activeKey = "hooli.ai.thread:parallel:" + curQ;
      historyList.innerHTML = "";
      for (const item of items) {
        const row = document.createElement("div");
        row.className = "ai-history-row" + (item.key === activeKey ? " is-active" : "");
        const link = document.createElement("a");
        link.className = "ai-history-link";
        link.href = "/search?q=" + encodeURIComponent(item.query) + "&t=ai";
        const qSpan = document.createElement("span");
        qSpan.className = "ai-history-q";
        qSpan.textContent = item.query;
        const metaSpan = document.createElement("span");
        metaSpan.className = "ai-history-meta";
        const nTurns = item.turns.length;
        const parts = [nTurns + " turn" + (nTurns === 1 ? "" : "s")];
        const rt = relTime(item.ts);
        if (rt) parts.push(rt);
        metaSpan.textContent = parts.join(" · ");
        link.append(qSpan, metaSpan);
        const del = document.createElement("button");
        del.type = "button";
        del.className = "ai-history-del";
        del.setAttribute("aria-label", "Delete thread " + item.query);
        del.title = "Remove";
        del.textContent = "×";
        del.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          removeOne(item.key);
          renderHistory();
        });
        row.append(link, del);
        historyList.appendChild(row);
      }
    };
    const setOpen = (open) => {
      historyDrawer.inert = !open;
      historyDrawer.classList.toggle("is-open", open);
      historyDrawer.setAttribute("aria-hidden", open ? "false" : "true");
      sidebarToggle.setAttribute("aria-expanded", open ? "true" : "false");
      sidebarToggle.classList.toggle("is-open", open);
      if (historyBackdrop) historyBackdrop.hidden = !open;
      if (open) {
        renderHistory();
        historyDrawer.querySelector("a, button:not([hidden])")?.focus();
      } else {
        sidebarToggle.focus();
      }
    };
    document.getElementById("ai-history-close").addEventListener("click", () => setOpen(false));
    sidebarToggle.addEventListener("click", () => setOpen(!historyDrawer.classList.contains("is-open")));
    if (historyBackdrop) historyBackdrop.addEventListener("click", () => setOpen(false));
    if (historyClear) historyClear.addEventListener("click", () => { clearAll(); renderHistory(); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && historyDrawer.classList.contains("is-open")) setOpen(false);
    });
    window.addEventListener("hooli:threads-updated", renderHistory);
  }
})();
`;

const HYDRATE_META_SCRIPT = `
function hydrateMeta(root) {
  const wireImg = (img, hideParent) => {
    if (!img) return;
    const onLoad = () => {
      img.classList.add("is-loaded");
      if (hideParent && img.parentElement) img.parentElement.classList.add("is-loaded");
    };
    const onErr = () => {
      if (hideParent && img.parentElement) img.parentElement.classList.add("is-empty");
      img.remove();
    };
    img.addEventListener("load", onLoad, { once: true });
    img.addEventListener("error", onErr, { once: true });
    if (img.hasAttribute("src") && img.complete) {
      if (img.naturalWidth > 0) onLoad();
      else onErr();
    }
  };
  root.querySelectorAll(".favicon-img").forEach((img) => wireImg(img, false));
  root.querySelectorAll(".result-thumb").forEach((img) => wireImg(img, true));

  const pending = [...root.querySelectorAll("[data-hydrate-url]")];
  if (!pending.length) return;
  const params = new URLSearchParams();
  pending.forEach((el) => params.append("u", el.getAttribute("data-hydrate-url")));
  fetch("/api/meta?" + params.toString())
    .then((r) => (r.ok ? r.json() : null))
    .then((payload) => {
      if (!payload || !payload.items) return;
      for (const el of pending) {
        const u = el.getAttribute("data-hydrate-url");
        const m = payload.items[u];
        if (!m) continue;
        if (m.siteName) {
          const nameEl = el.querySelector(".result-site-name");
          if (nameEl) nameEl.textContent = m.siteName;
        }
        if (m.faviconUrl) {
          const box = el.querySelector(".result-favicon");
          if (box && !box.querySelector(".favicon-img")) {
            const img = document.createElement("img");
            img.className = "favicon-img";
            img.width = 18;
            img.height = 18;
            img.alt = "";
            wireImg(img, false);
            img.src = "/api/media?u=" + encodeURIComponent(m.faviconUrl);
            box.appendChild(img);
          }
        }
        if (m.imageUrl) {
          const thumbLink = el.querySelector(".result-thumb-link");
          if (thumbLink && !thumbLink.querySelector(".result-thumb")) {
            const img = document.createElement("img");
            img.className = "result-thumb";
            img.alt = "";
            thumbLink.classList.remove("is-empty");
            wireImg(img, true);
            img.src = "/api/media?u=" + encodeURIComponent(m.imageUrl);
            thumbLink.appendChild(img);
          }
        }
      }
    })
    .catch(() => {});
}
hydrateMeta(document);
`;

const AI_MARKDOWN_JS = String.raw`
  // Paint complete words together and keep finished blocks mounted as new text arrives.
  const answerStream = (element, getSources) => {
    element.setAttribute("aria-busy", "true");
    const template = document.createElement("template");
    let timer;
    let pending = "";
    const paint = (text) => {
      template.innerHTML = renderMd(text, getSources());
      const next = template.content;
      let current = element.firstChild;
      while (current && current.isEqualNode(next.firstChild)) {
        current = current.nextSibling;
        next.firstChild.remove();
      }
      while (current) {
        const obsolete = current;
        current = current.nextSibling;
        obsolete.remove();
      }
      element.append(next);
    };
    return {
      update(text) {
        pending = text;
        if (timer) return;
        timer = setTimeout(() => {
          timer = null;
          const visible = pending
            .replace(/\[[^\]\n]*$|\]\(https?:[^)\n]*$/, "")
            .replace(/(?:^|\s)\S{1,40}$/, "")
            .trimEnd();
          if (!visible) return;
          const unfinishedBold = visible.split("**").length % 2 === 0;
          paint(unfinishedBold ? visible + "**" : visible);
        }, 70);
      },
      finish(text) {
        clearTimeout(timer);
        if (text) paint(text);
        element.setAttribute("aria-busy", "false");
      },
    };
  };
` + `
  const esc = (s) => String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  const safeUrl = (raw) => {
    try {
      const u = new URL(raw);
      return (u.protocol === "http:" || u.protocol === "https:") ? u.href : null;
    } catch { return null; }
  };

  const renderTurnSources = (asideEl, listEl, items) => {
    if (!asideEl || !listEl) return;
    if (!items || !items.length) {
      asideEl.hidden = true;
      listEl.innerHTML = "";
      return;
    }
    asideEl.hidden = false;
    const cardsHtml = items.map((s) => {
      const href = safeUrl(s.url) || "#";
      const letter = (s.siteName || s.host || "•")[0].toUpperCase();
      const thumb = s.imageUrl
        ? '<img class="ai-source-thumb" src="' + esc(s.imageUrl) + '" alt="" loading="lazy" onerror="this.remove()">'
        : "";
      return (
        '<a class="ai-source-card" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' +
          '<div class="ai-source-body">' +
            '<div class="ai-source-top">' +
              '<span class="result-favicon ai-source-fav">' +
                '<span class="favicon-letter">' + esc(letter) + "</span>" +
                (s.faviconUrl ? '<img class="favicon-img is-loaded" src="' + esc(s.faviconUrl) + '" alt="" loading="lazy" width="14" height="14" onerror="this.remove()">' : "") +
              "</span>" +
              '<span class="ai-source-site">' + esc(s.siteName || s.host) + "</span>" +
            "</div>" +
            '<div class="ai-source-title">' + esc(s.title) + "</div>" +
            (s.snippet ? '<div class="ai-source-snip">' + esc(s.snippet) + "</div>" : "") +
          "</div>" +
          thumb +
        "</a>"
      );
    }).join("");
    listEl.innerHTML = cardsHtml;
    if (items.length <= 3) return;
    const toggle = document.createElement("button");
    toggle.className = "ai-sources-toggle";
    toggle.type = "button";
    const setExpanded = (expanded) => {
      toggle.setAttribute("aria-expanded", String(expanded));
      toggle.textContent = expanded ? "Show fewer sources" : "Show all " + items.length + " sources";
      asideEl.scrollTop = 0;
    };
    setExpanded(false);
    toggle.addEventListener("click", () => setExpanded(toggle.getAttribute("aria-expanded") !== "true"));
    listEl.append(toggle);
  };

  const renderFavStack = (el, items) => {
    if (!el) return;
    const list = (items || []).filter(Boolean);
    if (!list.length) { el.innerHTML = ""; return; }
    const shown = list.slice(0, 3);
    const imgs = shown.map((s) => {
      const letter = (s.siteName || s.host || "•")[0].toUpperCase();
      const icon = s.faviconUrl
        ? '<img src="' + esc(s.faviconUrl) + '" alt="" loading="lazy" onerror="this.remove()">'
        : "";
      return '<span class="ai-fav-dot">' + esc(letter) + icon + '</span>';
    }).join("");
    const extra = list.length > 3 ? '<span class="ai-fav-extra">+' + (list.length - 3) + "</span>" : "";
    el.innerHTML = imgs + extra;
  };

  const renderInline = (line, sources) => {
    // Keep sentence punctuation next to the text, ahead of citation chips.
    line = line.replace(/\\s*((?:\\[\\d+(?:,\\s*\\d+)*\\]\\s*)+)([.,;!?])/g, "$2 $1");
    const codes = [];
    let out = esc(line).replace(/\`([^\`]+)\`/g, (_, c) => {
      const i = codes.push("<code>" + c + "</code>") - 1;
      return "\\u0000C" + i + "\\u0000";
    });
    out = out.replace(/\\[([^\\]]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)/g, (_, label, url) => {
      const href = safeUrl(url.replace(/&amp;/g, "&"));
      return href ? '<a href="' + esc(href) + '" rel="noopener noreferrer">' + label + "</a>" : label;
    });
    out = out.replace(/\\*\\*([^*]+)\\*\\*/g, "<strong>$1</strong>");
    out = out.replace(/(^|[\\s(])\\*([^*\\n]+)\\*(?=[\\s).,!?:;]|$)/g, "$1<em>$2</em>");
    out = out.replace(/(?:\\[\\d{1,2}(?:\\s*,\\s*\\d{1,2})*\\]\\s*)+/g, (m) => {
      const nums = [...new Set(m.match(/\\d{1,2}/g) || [])];
      const found = nums.map((num) => sources.find((s) => String(s.index) === num)).filter(Boolean);
      if (!found.length) return m;
      const primary = found[0];
      const href = safeUrl(primary.url);
      if (!href) return m;
      const site = primary.siteName || primary.host || "";
      const name = site.length > 20 ? primary.host || site : site;
      const extra = found.length > 1 ? '<span class="cite-more">+' + (found.length - 1) + "</span>" : "";
      const fav = primary.faviconUrl
        ? '<img class="cite-fav" src="' + esc(primary.faviconUrl) + '" alt="" width="12" height="12" onerror="this.remove()">'
        : "";
      const tip = found.map((s) => s.title).join(" · ");
      const tail = /\\s+$/.test(m) ? " " : "";
      return '<a class="cite-pill" href="' + esc(href) + '" target="_blank" rel="noopener noreferrer" title="' + esc(tip) + '">' + fav + "<span>" + esc(name) + "</span>" + extra + "</a>" + tail;
    });
    out = out.replace(/\\u0000C(\\d+)\\u0000/g, (_, i) => codes[Number(i)] || "");
    return out;
  };

  const splitTableRow = (line) => {
    const s = line.trim().replace(/^\\|/, "").replace(/\\|$/, "");
    return s.split("|").map((c) => c.trim());
  };
  const isTableSep = (line) => {
    const s = line.trim();
    if (!s.includes("|") || !s.includes("-")) return false;
    const cells = splitTableRow(s);
    return cells.length >= 1 && cells.every((c) => /^:?-{3,}:?$/.test(c));
  };
  const parseAligns = (line) => splitTableRow(line).map((c) => {
    if (c.startsWith(":") && c.endsWith(":")) return "center";
    if (c.endsWith(":")) return "right";
    return "left";
  });

  const renderMd = (text, sources) => {
    const lines = String(text || "").replace(/\\r\\n/g, "\\n").split("\\n");
    const html = [];
    let inUl = false;
    let inOl = false;
    let inCode = false;
    let codeBuf = [];
    let para = [];
    const flushPara = () => {
      if (!para.length) return;
      html.push("<p>" + renderInline(para.join(" "), sources) + "</p>");
      para = [];
    };
    const closeLists = () => {
      if (inUl) { html.push("</ul>"); inUl = false; }
      if (inOl) { html.push("</ol>"); inOl = false; }
    };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.trim().startsWith("\`\`\`")) {
        flushPara();
        closeLists();
        if (inCode) {
          html.push("<pre><code>" + esc(codeBuf.join("\\n")) + "</code></pre>");
          codeBuf = [];
          inCode = false;
        } else {
          inCode = true;
        }
        continue;
      }
      if (inCode) { codeBuf.push(line); continue; }
      const t = line.trim();
      if (!t) { flushPara(); closeLists(); continue; }
      if (t.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        flushPara();
        closeLists();
        const headers = splitTableRow(t);
        const aligns = parseAligns(lines[i + 1]);
        const headHtml = headers.map((cell, ci) => {
          const al = aligns[ci] || "left";
          return '<th class="align-' + al + '">' + renderInline(cell, sources) + "</th>";
        }).join("");
        const bodyRows = [];
        i += 2;
        while (i < lines.length) {
          const rt = lines[i].trim();
          if (!rt || !rt.includes("|") || rt.startsWith("\`\`\`")) { i--; break; }
          const cells = splitTableRow(rt);
          const rowHtml = headers.map((_, ci) => {
            const al = aligns[ci] || "left";
            return '<td class="align-' + al + '">' + renderInline(cells[ci] ?? "", sources) + "</td>";
          }).join("");
          bodyRows.push("<tr>" + rowHtml + "</tr>");
          i++;
        }
        html.push(
          '<div class="ai-table-wrap"><table><thead><tr>' + headHtml + "</tr></thead>" +
          (bodyRows.length ? "<tbody>" + bodyRows.join("") + "</tbody>" : "") +
          "</table></div>"
        );
        continue;
      }
      const h = t.match(/^(#{1,4})\\s+(.+)$/);
      if (h) {
        flushPara();
        closeLists();
        const lvl = Math.min(h[1].length + 2, 6);
        html.push("<h" + lvl + ">" + renderInline(h[2], sources) + "</h" + lvl + ">");
        continue;
      }
      const ul = t.match(/^[-*•]\\s+(.+)$/);
      if (ul) {
        flushPara();
        if (inOl) { html.push("</ol>"); inOl = false; }
        if (!inUl) { html.push("<ul>"); inUl = true; }
        html.push("<li>" + renderInline(ul[1], sources) + "</li>");
        continue;
      }
      const ol = t.match(/^\\d+\\.\\s+(.+)$/);
      if (ol) {
        flushPara();
        if (inUl) { html.push("</ul>"); inUl = false; }
        if (!inOl) { html.push("<ol>"); inOl = true; }
        html.push("<li>" + renderInline(ol[1], sources) + "</li>");
        continue;
      }
      closeLists();
      para.push(t);
    }
    flushPara();
    closeLists();
    if (inCode && codeBuf.length) html.push("<pre><code>" + esc(codeBuf.join("\\n")) + "</code></pre>");
    return html.join("\\n");
  };
`;

const AI_THREAD_STORE_JS = `
  const THREAD_INDEX_KEY = "hooli.ai.thread.index";
  const MAX_SAVED_THREADS = 10;
  const threadKey = (eng, q) => "hooli.ai.thread:" + eng + ":" + String(q || "").trim().toLowerCase();
  const loadThread = (eng, q) => {
    try {
      const raw = localStorage.getItem(threadKey(eng, q));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && Array.isArray(parsed.turns) && parsed.turns.length ? parsed : null;
    } catch { return null; }
  };
  const listThreads = () => {
    try {
      let idx = JSON.parse(localStorage.getItem(THREAD_INDEX_KEY) || "[]");
      if (!Array.isArray(idx)) return [];
      const out = [];
      const validKeys = [];
      for (const k of idx) {
        if (validKeys.length >= MAX_SAVED_THREADS) {
          localStorage.removeItem(k);
          continue;
        }
        try {
          const raw = localStorage.getItem(k);
          if (!raw) continue;
          const parsed = JSON.parse(raw);
          if (parsed && parsed.query && Array.isArray(parsed.turns) && parsed.turns.length) {
            out.push({ key: k, ...parsed });
            validKeys.push(k);
          }
        } catch {}
      }
      if (validKeys.length !== idx.length) {
        localStorage.setItem(THREAD_INDEX_KEY, JSON.stringify(validKeys));
      }
      return out;
    } catch { return []; }
  };
  const deleteThread = (key) => {
    try {
      localStorage.removeItem(key);
      const idx = JSON.parse(localStorage.getItem(THREAD_INDEX_KEY) || "[]");
      if (Array.isArray(idx)) {
        localStorage.setItem(THREAD_INDEX_KEY, JSON.stringify(idx.filter((x) => x !== key)));
      }
    } catch {}
  };
  const clearAllThreads = () => {
    try {
      const idx = JSON.parse(localStorage.getItem(THREAD_INDEX_KEY) || "[]");
      if (Array.isArray(idx)) {
        for (const k of idx) localStorage.removeItem(k);
      }
      localStorage.removeItem(THREAD_INDEX_KEY);
    } catch {}
  };
  const saveThread = (eng, q, payload) => {
    const k = threadKey(eng, q);
    // Keep storage light: omit large base64 user image blobs when persisting
    const light = {
      ...payload,
      turns: (payload.turns || []).map((t) => ({
        question: t.question,
        answer: t.answer,
        sources: t.sources || [],
        images: t.images || [],
        foot: t.foot || "",
        atts: Array.isArray(t.atts) ? t.atts : [],
      })),
      ts: Date.now(),
    };
    try {
      let idx = [];
      try { idx = JSON.parse(localStorage.getItem(THREAD_INDEX_KEY) || "[]"); } catch {}
      idx = [k, ...idx.filter((x) => x !== k)];
      while (idx.length > MAX_SAVED_THREADS) {
        const old = idx.pop();
        if (old) localStorage.removeItem(old);
      }
      localStorage.setItem(k, JSON.stringify(light));
      localStorage.setItem(THREAD_INDEX_KEY, JSON.stringify(idx));
    } catch {
      // Storage quota full — evict oldest thread and retry once
      try {
        const idx = JSON.parse(localStorage.getItem(THREAD_INDEX_KEY) || "[]");
        const old = idx.pop();
        if (old) localStorage.removeItem(old);
        localStorage.setItem(THREAD_INDEX_KEY, JSON.stringify(idx));
        localStorage.setItem(k, JSON.stringify(light));
      } catch {}
    }
  };
`;

const KEYBOARD_SCRIPT = `
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const tag = (document.activeElement && document.activeElement.tagName) || "";
    if (!document.querySelector("dialog[open]") && !["INPUT", "TEXTAREA", "SELECT"].includes(tag)) {
      e.preventDefault();
      const input = document.getElementById("q");
      if (input) { input.focus(); input.select(); }
    }
  }
});`;

export function renderHomePage(accountUI = {}) {
  const body = `
<div class="home-account">${accountControl(accountUI)}</div>
<div id="account-notice" role="status" hidden></div>
<main class="home-wrap">
  <div class="home-card">
    <a class="logo-link home-logo" href="/" aria-label="Hooli"><img class="home-mark" src="/brand/hooli.png" alt="Hooli"></a>
    <form class="search-form home-form" action="/search" method="GET">
      <input id="q" class="search-input" aria-label="Search" type="text" inputmode="search" name="q" placeholder="Search the web…" autofocus autocomplete="off" spellcheck="false">
      ${searchFieldButtons(false)}
    </form>

  </div>
</main>`;
  return documentStart({ title: "Hooli" }) + documentEnd(body, GLOBAL_UI_SCRIPT + KEYBOARD_SCRIPT);
}

export function renderSingleSearchPage({ query, data, error }) {
  const engine = "parallel";

  let contentHtml = "";
  if (error) {
    contentHtml = `
<div class="error-box">
  <strong>Parallel search couldn't complete</strong>
  <p>${escapeHtml(error)}</p><button class="ai-see-more" onclick="location.reload()">Try again</button>
</div>`;
  } else {
    const results = data?.results || [];
    const page = data?.page || 1;
    const mark = PARALLEL_LOGO;
    const vendorName = "Parallel";
    const stats = `
<div class="stats-row">
  <span class="stats-meta">
    <span class="vendor" aria-label="${vendorName}">${mark}</span>
    <span class="meta-dot">·</span>
    <span>${results.length} result${results.length === 1 ? "" : "s"}</span>
    ${page > 1 ? `<span class="meta-dot">·</span><span>Page ${page}</span>` : ""}
  </span>
</div>`;

    const cards = results.length
      ? results.map((r) => renderResultCard(r, { query })).join("\n")
      : `<div class="error-box"><strong>No more results returned</strong><p>Try returning to an earlier page or rephrasing your query.</p></div>`;

    const pagination = renderPagination({
      query,
      tab: "web",
      page,
      totalPages: data?.totalPages ?? null,
      knownPages: data?.knownPages ?? page,
      hasNext: Boolean(data?.hasNext),
    });

    const qEnc = encodeURIComponent(query);
    const aiModeHref = `/search?q=${qEnc}&t=ai`;
    const overviewHtml = page === 1 && results.length
      ? `
<section class="ai-overview" id="ai-overview" aria-label="AI Overview">
  <div class="ai-overview-grid">
    <div class="ai-overview-main">
      <div class="ai-overview-head">
        ${SPARKLE_ICON}
        <span class="ai-overview-label">AI Overview</span>
        <span class="ai-overview-meta" id="ai-overview-meta" role="status">Reading sources…</span>
        <a class="ai-overview-open" href="${aiModeHref}">Open in AI Mode</a>
      </div>
      <div class="ai-overview-wrap" id="ai-overview-wrap">
        <div aria-busy="true" class="ai-overview-body ai-answer" id="ai-overview-body">
          <div class="placeholder-lines" aria-hidden="true"><i></i><i></i><i></i></div>
        </div>
        <div class="ai-overview-fade" aria-hidden="true"></div>
      </div>
      <div class="ai-overview-expand-row" id="ai-overview-expand-row" hidden>
        <button type="button" class="ai-see-more" id="ai-overview-expand" aria-controls="ai-overview-wrap" aria-expanded="false">Show more</button>
      </div>
      <div class="ai-turn-actions" id="ai-overview-actions" hidden>
        <button type="button" class="ai-action-btn" id="ai-overview-copy" aria-label="Copy answer" title="Copy">${COPY_ICON}</button>
        <button type="button" class="ai-action-btn" id="ai-overview-share" aria-label="Share answer" title="Share">${SHARE_ICON}</button>
        <span class="ai-fav-stack" id="ai-overview-favs"></span>
      </div>
      <form class="ai-composer ai-overview-composer" id="ai-overview-followup" autocomplete="off">
        <div class="ai-att-preview" id="ai-overview-att-preview" hidden></div>
        <textarea class="ai-followup-input" id="ai-overview-input" rows="1" placeholder="Ask anything" aria-label="Ask a follow-up in AI Mode"></textarea>
        <div class="ai-composer-bar">
          ${SEND_BUTTON}
          <input type="file" id="ai-overview-file-input" multiple hidden>
          <button type="button" class="ai-attach-btn" id="ai-overview-attach-btn" title="Add images or files" aria-label="Add images or files">${PLUS_ICON}</button>
        </div>
      </form>
    </div>
    <aside class="ai-overview-sources" id="ai-overview-sources" aria-label="Overview sources" hidden>
      <div class="ai-sources-list" id="ai-overview-sources-list"></div>
    </aside>
  </div>
</section>`
      : "";

    contentHtml = `${stats}${overviewHtml}<section id="results-list">${cards}</section>${pagination}`;
  }

  const overviewScript = (!error && (data?.page || 1) === 1 && (data?.results || []).length)
    ? `
(() => {
  const box = document.getElementById("ai-overview");
  const wrapEl = document.getElementById("ai-overview-wrap");
  const bodyEl = document.getElementById("ai-overview-body");
  const metaEl = document.getElementById("ai-overview-meta");
  const expandRow = document.getElementById("ai-overview-expand-row");
  const expandBtn = document.getElementById("ai-overview-expand");
  const sourcesBox = document.getElementById("ai-overview-sources");
  const sourcesList = document.getElementById("ai-overview-sources-list");
  const actionsBar = document.getElementById("ai-overview-actions");
  const copyBtn = document.getElementById("ai-overview-copy");
  const shareBtn = document.getElementById("ai-overview-share");
  const favsEl = document.getElementById("ai-overview-favs");
  const followForm = document.getElementById("ai-overview-followup");
  const followInput = document.getElementById("ai-overview-input");
  const ovAttachBtn = document.getElementById("ai-overview-attach-btn");
  const ovFileInput = document.getElementById("ai-overview-file-input");
  const ovAttPreview = document.getElementById("ai-overview-att-preview");
  if (!box || !bodyEl) return;
  ${AI_MARKDOWN_JS}
  ${AI_THREAD_STORE_JS}

  const COPY_SVG = ${JSON.stringify(COPY_ICON)};
  const SHARE_SVG = ${JSON.stringify(SHARE_ICON)};
  const CHECK_SVG = ${JSON.stringify(CHECK_ICON)};
  const FILE_SVG = ${JSON.stringify(FILE_ICON)};
  const PENDING_ATTS_KEY = "hooli.ai.pendingAtts";
  const MODEL_KEY = "hooli.ai.model";
  const query = ${JSON.stringify(query).replace(/</g, "\\u003c")};
  const engine = ${JSON.stringify(engine)};
  const aiModeHref = ${JSON.stringify(`/search?q=${encodeURIComponent(query)}&t=ai`)};

  let ovPendingAtts = [];
  const fmtBytes = (n) => {
    if (!n || n < 1024) return (n || 0) + " B";
    if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + " KB";
    return (n / (1024 * 1024)).toFixed(1) + " MB";
  };
  const fileExtLabel = (name, mime) => {
    const m = String(name || "").match(/\\.([A-Za-z0-9]{1,6})$/);
    if (m) return m[1].toUpperCase();
    if (mime && mime.includes("/")) return mime.split("/")[1].toUpperCase().slice(0, 6);
    return "FILE";
  };
  const renderOvAttachments = () => {
    if (!ovAttPreview) return;
    ovAttPreview.innerHTML = "";
    ovAttPreview.hidden = ovPendingAtts.length === 0;
    ovPendingAtts.forEach((att, idx) => {
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "ai-att-rm";
      rm.setAttribute("aria-label", "Remove " + att.name);
      rm.textContent = "×";
      rm.addEventListener("click", () => {
        ovPendingAtts.splice(idx, 1);
        renderOvAttachments();
      });
      if (att.kind === "image") {
        const chip = document.createElement("div");
        chip.className = "ai-att-chip";
        const img = document.createElement("img");
        img.src = att.dataUrl;
        img.alt = att.name;
        chip.append(img, rm);
        ovAttPreview.appendChild(chip);
      } else {
        const card = document.createElement("div");
        card.className = "ai-att-file";
        card.innerHTML =
          '<span class="ai-att-file-ico">' + FILE_SVG + "</span>" +
          '<span class="ai-att-file-meta">' +
            '<span class="ai-att-file-name">' + esc(att.name) + "</span>" +
            '<span class="ai-att-file-sub">' + esc(att.ext + " · " + fmtBytes(att.size)) + "</span>" +
          "</span>";
        card.appendChild(rm);
        ovAttPreview.appendChild(card);
      }
    });
  };
  const addOvFiles = (files) => {
    for (const file of Array.from(files || [])) {
      if (ovPendingAtts.length >= 4) break;
      if (file.size > 6 * 1024 * 1024) continue;
      const isImg = Boolean(file.type && file.type.startsWith("image/"));
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string" && ovPendingAtts.length < 4) {
          ovPendingAtts.push({
            name: file.name || (isImg ? "image.png" : "file.txt"),
            mime: file.type || "",
            size: file.size || 0,
            kind: isImg ? "image" : "file",
            ext: fileExtLabel(file.name, file.type),
            dataUrl: reader.result,
          });
          renderOvAttachments();
        }
      };
      reader.readAsDataURL(file);
    }
  };
  if (ovAttachBtn && ovFileInput) {
    ovAttachBtn.addEventListener("click", () => ovFileInput.click());
    ovFileInput.addEventListener("change", () => {
      addOvFiles(ovFileInput.files);
      ovFileInput.value = "";
    });
  }

  let currentAnswer = "";
  let currentSources = [];

  const flashBtn = (btn, origSvg) => {
    btn.innerHTML = CHECK_SVG;
    setTimeout(() => { btn.innerHTML = origSvg; }, 1400);
  };

  const copyText = async (txt) => {
    try { await navigator.clipboard.writeText(txt); return true; } catch { return false; }
  };

  if (copyBtn) {
    copyBtn.addEventListener("click", async () => {
      if (!currentAnswer) return;
      if (await copyText(currentAnswer)) flashBtn(copyBtn, COPY_SVG);
    });
  }
  if (shareBtn) {
    shareBtn.addEventListener("click", async () => {
      if (!currentAnswer) return;
      const srcLines = currentSources.slice(0, 5).map((s) => "- " + (s.title || s.host) + ": " + s.url).join("\\n");
      const text = query + "\\n\\n" + currentAnswer + (srcLines ? "\\n\\nSources:\\n" + srcLines : "");
      if (navigator.share) {
        try { await navigator.share({ title: query, text }); return; } catch {}
      }
      if (await copyText(text)) flashBtn(shareBtn, SHARE_SVG);
    });
  }

  const syncClamp = () => {
    const expanded = wrapEl.classList.contains("is-expanded");
    const clamped = !expanded && wrapEl.scrollHeight > wrapEl.clientHeight + 2;
    wrapEl.classList.toggle("is-clamped", clamped);
    expandRow.hidden = !expanded && !clamped;
  };
  new ResizeObserver(syncClamp).observe(bodyEl);
  window.addEventListener("resize", syncClamp);
  expandBtn.addEventListener("click", () => {
    const expanded = wrapEl.classList.toggle("is-expanded");
    expandBtn.setAttribute("aria-expanded", String(expanded));
    expandBtn.textContent = expanded ? "Show less" : "Show more";
    syncClamp();
    if (!expanded && box.getBoundingClientRect().top < 0) box.scrollIntoView();
  });

  if (followForm && followInput) {
    followInput.addEventListener("input", () => {
      followInput.style.height = "auto";
      followInput.style.height = Math.min(followInput.scrollHeight, 120) + "px";
    });
    followInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        followForm.requestSubmit();
      }
    });
    followInput.addEventListener("paste", (e) => {
      const files = [...(e.clipboardData?.items || [])]
        .filter((it) => it.kind === "file")
        .map((it) => it.getAsFile())
        .filter(Boolean);
      if (files.length) addOvFiles(files);
    });
    followForm.addEventListener("dragover", (e) => { e.preventDefault(); followForm.classList.add("is-dragover"); });
    followForm.addEventListener("dragleave", () => followForm.classList.remove("is-dragover"));
    followForm.addEventListener("drop", (e) => {
      e.preventDefault();
      followForm.classList.remove("is-dragover");
      if (e.dataTransfer?.files?.length) addOvFiles(e.dataTransfer.files);
    });
    followForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const next = followInput.value.trim();
      const hasAtts = ovPendingAtts.length > 0;
      if (!next && !hasAtts) {
        followInput.focus();
        return;
      }
      if (hasAtts) {
        try { sessionStorage.setItem(PENDING_ATTS_KEY, JSON.stringify(ovPendingAtts)); } catch {}
      }
      const params = [];
      if (next) params.push("follow=" + encodeURIComponent(next));
      if (hasAtts) params.push("hasAtts=1");
      window.location.href = aiModeHref + (params.length ? "&" + params.join("&") : "");
    });
  }

  // Reuse saved thread if this query was already generated (avoids wasted tokens on refresh / back)
  const existing = loadThread(engine, query);
  if (existing && existing.turns[0] && existing.turns[0].answer) {
    const first = existing.turns[0];
    const srcs = first.sources || existing.sources || [];
    currentAnswer = first.answer;
    currentSources = srcs;
    bodyEl.innerHTML = renderMd(first.answer, srcs);
    bodyEl.setAttribute("aria-busy", "false");
    renderTurnSources(sourcesBox, sourcesList, srcs);
    renderFavStack(favsEl, srcs);
    if (actionsBar) actionsBar.hidden = false;
    syncClamp();
    if (metaEl) {
      const shortModel = String(existing.model || "").split("/").pop();
      const extra = existing.turns.length > 1 ? " · " + existing.turns.length + " turns" : "";
      metaEl.textContent = (shortModel ? shortModel + " · " : "") + "saved" + extra;
    }
    return;
  }

  let rawAnswer = "";
  let sources = [];
  const stream = answerStream(bodyEl, () => sources);
  let completed = false;

  let savedModel = "";
  try { savedModel = localStorage.getItem(MODEL_KEY) || ""; } catch {}

  const controller = new AbortController();
  window.addEventListener("pagehide", (event) => { if (!event.persisted) controller.abort(); });

  (async () => {
    try {
      const resp = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Hooli-Signed-In": document.querySelector(".account-button").dataset.signedIn },
        signal: controller.signal,
        body: JSON.stringify({ query, history: [], model: savedModel, engine, search: true, overview: true }),
      });
      if (!resp.ok || !resp.body) throw new Error("Unavailable");
      const reader = resp.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      while (true) {
        const { value, done: rDone } = await reader.read();
        if (rDone) break;
        buf += dec.decode(value, { stream: true });
        let sep;
        while ((sep = buf.indexOf("\\n\\n")) !== -1) {
          const block = buf.slice(0, sep);
          buf = buf.slice(sep + 2);
          let evtName = "message";
          let dataLine = "";
          for (const line of block.split(/\\r?\\n/)) {
            if (line.startsWith("event:")) evtName = line.slice(6).trim();
            else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
          }
          if (!dataLine) continue;
          let payload;
          try { payload = JSON.parse(dataLine); } catch { continue; }
          if (evtName === "sources") {
            sources = payload.items || [];
            currentSources = sources;
            renderTurnSources(sourcesBox, sourcesList, sources);
            metaEl.textContent = "Writing overview…";
            renderFavStack(favsEl, sources);
          } else if (evtName === "delta") {
            rawAnswer += payload.text || "";
            currentAnswer = rawAnswer;
            stream.update(rawAnswer);
          } else if (evtName === "done") {
            if (!rawAnswer.trim()) throw new Error("Empty overview");
            stream.finish(rawAnswer);
            completed = true;
            const modelUsed = payload.model || savedModel;
            const elapsedMs = payload.elapsedMs || 0;
            const shortModel = String(modelUsed).split("/").pop();
            const foot = shortModel + " · " + (elapsedMs / 1000).toFixed(1) + "s";
            if (metaEl) metaEl.textContent = foot;
            if (actionsBar && rawAnswer.trim()) actionsBar.hidden = false;
            syncClamp();
            if (rawAnswer.trim() && !loadThread(engine, query)) {
              saveThread(engine, query, {
                query,
                engine,
                model: modelUsed,
                sources,
                turns: [{ question: query, answer: rawAnswer, sources, images: [], foot }],
                history: [
                  { role: "user", text: query },
                  { role: "assistant", text: rawAnswer },
                ],
              });
            }
          } else if (evtName === "error") {
            throw new Error(payload.error || "Error");
          }
        }
      }
      if (!completed) throw new Error("Incomplete overview");
    } catch (err) {
      stream.finish(rawAnswer);
      metaEl.textContent = "Overview interrupted";
      if (err.name === "AbortError") return;
      if (!rawAnswer.trim()) {
        bodyEl.textContent = "The overview couldn’t load. Web results are available below.";
      }
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "ai-see-more";
      retry.textContent = "Retry overview";
      retry.addEventListener("click", () => location.reload());
      wrapEl.after(retry);
    }
  })();
})();`
    : "";

  const body = `
<main class="container">
  ${contentHtml}
</main>
${SEARCH_FOOTER}`;

  return { body, script: HYDRATE_META_SCRIPT + overviewScript, title: query, icon: vendorIcon() };
}

export function renderImagesPage({ query, data, error, signedIn = false }) {

  let contentHtml = "";
  if (error) {
    contentHtml = `<div class="error-box"><strong>Image search failed</strong><p>${escapeHtml(error)}</p><button class="ai-see-more" onclick="location.reload()">Try again</button></div>`;
  } else {
    const items = data?.results || [];
    const page = data?.page || 1;
    const imagePage = (p) => "/search?t=images&q=" + encodeURIComponent(query) + "&page=" + p;
    const more = data.hasNext
      ? `<a class="ai-see-more" id="more-images" href="${imagePage(page + 1)}">Show more images</a>`
      : "";

    contentHtml = `
<div class="stats-row">
  <span class="stats-meta">
    <span class="vendor" aria-label="Parallel">${PARALLEL_LOGO}</span>
    <span class="meta-dot">·</span>
    <span id="image-count">${items.length} image${items.length === 1 ? "" : "s"}</span>
    ${page > 1 ? `<span class="meta-dot">·</span><span>Page ${page}</span>` : ""}
  </span>
</div>
${page > 1 ? `<a class="page-link" href="${imagePage(page - 1)}">Previous images</a>` : ""}
<section class="image-grid" data-page="${page}" data-auto-load="${page === 1 && !signedIn}">
  ${items.map((img) => {
    const pageHref = safeHref(img.sourcePageUrl) || "";
    const imgSrc = safeHref(img.imageUrl) || "";
    const host = formatHost(pageHref || imgSrc);
    const meta = img.meta || null;
    const siteName = meta?.siteName || fallbackSiteName(pageHref || imgSrc) || host;
    const letter = (siteName[0] || host[0] || "•").toUpperCase();
    const faviconSrc = meta?.faviconUrl ? mediaProxyUrl(meta.faviconUrl) : "";
    const needsHydrate = !meta && pageHref;
    return `
  <button type="button" class="image-card"${needsHydrate ? ` data-hydrate-url="${escapeHtml(pageHref)}"` : ""} data-title="${escapeHtml(img.title)}" data-page="${escapeHtml(pageHref)}" data-image="${escapeHtml(imgSrc)}" data-host="${escapeHtml(host)}" data-width="${escapeHtml(img.width || "")}" data-height="${escapeHtml(img.height || "")}">
    <img class="image-thumb" ${img.width > 0 && img.height > 0 ? `width="${Number(img.width)}" height="${Number(img.height)}"` : ""} src="${escapeHtml(imgSrc)}" alt="" loading="lazy" referrerpolicy="no-referrer">
    <div class="image-caption">
      <div class="image-title">${escapeHtml(img.title)}</div>
      <div class="image-source">
        <span class="result-favicon image-favicon" aria-hidden="true">
          <span class="favicon-letter">${escapeHtml(letter)}</span>
          ${faviconSrc ? `<img class="favicon-img" src="${escapeHtml(faviconSrc)}" alt="" width="14" height="14" loading="lazy">` : ""}
        </span>
        <span class="result-site-name image-site-name">${escapeHtml(siteName)}</span>
      </div>
    </div>
  </button>`;
  }).join("\n")}
</section>
<div class="image-more">
  <span role="status" id="image-status">${items.length ? "" : "No more images found."}</span>
  ${more}
</div>
<dialog class="image-popup" id="image-popup" aria-labelledby="image-popup-title">
  <div class="image-popup-bar">
    <button class="icon-btn" type="button" id="previous-image" aria-label="Previous image">←</button>
    <button class="icon-btn" type="button" id="next-image" aria-label="Next image">→</button>
    <form method="dialog"><button class="image-popup-close" type="submit" aria-label="Close">${POPUP_X}</button></form>
  </div>
  <div class="image-popup-frame"><img id="image-popup-img" alt="" referrerpolicy="no-referrer"></div>
  <div class="image-popup-meta">
    <h2 class="image-popup-title" id="image-popup-title"></h2>
    <a id="image-popup-page" rel="noopener noreferrer"></a>
    <a id="image-popup-file" rel="noopener noreferrer"></a>
    <p class="image-popup-size" id="image-popup-size" hidden></p>
  </div>
</dialog>`;
  }

  const body = `
<main class="container-wide">
  ${contentHtml}
</main>
${SEARCH_FOOTER}`;

  return { body, script: HYDRATE_META_SCRIPT + IMAGE_POPUP_SCRIPT, title: query, icon: vendorIcon() };
}

const IMAGE_POPUP_SCRIPT = `
(() => {
  const dialog = document.getElementById("image-popup");
  if (!dialog) return;
  const picture = document.getElementById("image-popup-img");
  const title = document.getElementById("image-popup-title");
  const page = document.getElementById("image-popup-page");
  const file = document.getElementById("image-popup-file");
  const size = document.getElementById("image-popup-size");
  const gallery = document.querySelector(".image-grid");
  const more = document.getElementById("more-images");
  const status = document.getElementById("image-status");
  const count = document.getElementById("image-count");
  const cards = () => [...document.querySelectorAll(".image-card")];
  const seen = new Set(cards().map((card) => card.dataset.image));
  let selected;
  const updateCount = () => {
    const n = cards().length;
    count.textContent = n + (n === 1 ? " image" : " images");
    if (!n) status.textContent = "No images available. Try a different search.";
  };
  const wireImages = (grid) => {
    for (const card of grid.querySelectorAll(".image-card")) {
      const thumb = card.querySelector(".image-thumb");
      const failed = () => {
        card.remove();
        updateCount();
      };
      if (thumb.complete && !thumb.naturalWidth) failed();
      else thumb.addEventListener("error", failed, { once: true });
      card.addEventListener("click", () => show(card));
    }
  };
  const show = (card) => {
    selected = card;
    const image = card.dataset.image;
    const source = card.dataset.page || image;
    picture.src = image;
    picture.alt = card.dataset.title || "";
    title.textContent = card.dataset.title || "Image";
    page.href = source;
    page.textContent = card.dataset.host || source;
    file.href = image;
    file.textContent = "Open original";
    size.hidden = !card.dataset.width || !card.dataset.height;
    size.textContent = card.dataset.width + " × " + card.dataset.height;
    if (!dialog.open) dialog.showModal();
  };
  const step = (direction) => {
    const list = cards();
    if (list.length) show(list[(list.indexOf(selected) + direction + list.length) % list.length]);
  };
  document.getElementById("previous-image").onclick = () => step(-1);
  document.getElementById("next-image").onclick = () => step(1);
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") step(-1);
    if (event.key === "ArrowRight") step(1);
  });
  wireImages(gallery);
  const loadMore = async () => {
    if (more.hidden) return;
    more.hidden = true;
    status.textContent = "Loading more images…";
    try {
      const response = await fetch(more.href, {
        headers: { "X-Hooli-Signed-In": document.querySelector(".account-button").dataset.signedIn },
      });
      if (!response.ok) throw new Error();
      const doc = new DOMParser().parseFromString(await response.text(), "text/html");
      const grid = doc.querySelector(".image-grid");
      if (!grid) throw new Error();
      for (const card of grid.querySelectorAll(".image-card")) {
        if (seen.has(card.dataset.image)) card.remove();
        else seen.add(card.dataset.image);
      }
      const next = doc.getElementById("more-images");
      if (next) {
        more.href = next.getAttribute("href");
        more.hidden = false;
        more.textContent = "Show more images";
      }
      status.textContent = grid.childElementCount ? "" : "No more images found.";
      if (grid.childElementCount) {
        status.parentElement.before(grid);
        hydrateMeta(grid);
        wireImages(grid);
        updateCount();
      }
    } catch {
      status.textContent = "Couldn’t load more images.";
      more.textContent = "Try again";
      more.hidden = false;
    }
  };
  if (more) {
    more.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      loadMore();
    });
    if (gallery.dataset.autoLoad === "true") loadMore();
  }
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
})();
`;

function renderModelOptions(models, defaultModel) {
  const byProvider = new Map();
  for (const m of models || []) {
    if (!byProvider.has(m.provider)) byProvider.set(m.provider, []);
    byProvider.get(m.provider).push(m);
  }
  const groups = [];
  for (const [provider, list] of byProvider.entries()) {
    const opts = list
      .map((m) => `<option value="${escapeHtml(m.id)}"${m.id === defaultModel ? " selected" : ""}>${escapeHtml(m.model)}</option>`)
      .join("");
    groups.push(`<optgroup label="${escapeHtml(provider)}">${opts}</optgroup>`);
  }
  return groups.join("");
}

export function renderAiModePage({ query, harnessName = "pi", models = [], defaultModel = "", modelError = null }) {
  const engine = "parallel";
  const mark = PARALLEL_LOGO;
  const vendorName = "Parallel";

  const modelPicker = models.length
    ? `<select id="ai-model" class="ai-model-select" aria-label="Model">${renderModelOptions(models, defaultModel)}</select>`
    : `<select id="ai-model" class="ai-model-select" aria-label="Model" disabled><option>No models found</option></select>`;

  const aiFooter = `<footer class="anon-footer">AI Mode uses your local ${escapeHtml(harnessName)} harness and ${vendorName} web tools. Built-in shell and file tools are disabled.</footer>`;

  const body = `
<main class="container-wide ai-container">
  <div class="stats-row ai-bar">
    <span class="stats-meta">
      <span class="vendor" aria-label="${vendorName}">${mark}</span>
      <span class="meta-dot">·</span>
      <span id="ai-status">${modelError ? escapeHtml(modelError) : "Searching…"}</span>
    </span>
    <div class="ai-controls">
      <span class="ai-harness-tag">${escapeHtml(harnessName)}</span>
      ${modelPicker}
      <button type="button" class="ai-refresh-btn" id="ai-refresh-models" title="Reload models from ${escapeHtml(harnessName)}" aria-label="Reload models">↻</button>
    </div>
  </div>
  <div class="ai-layout">
    <div class="ai-thread" id="ai-thread"></div>
    <div class="ai-composer-shell">
      <form class="ai-composer" id="ai-composer">
        <div class="ai-att-preview" id="ai-att-preview" hidden></div>
        <textarea aria-label="Ask a follow-up" id="ai-followup" class="ai-followup-input" rows="1" placeholder="Ask anything" autocomplete="off" spellcheck="true"></textarea>
        <div class="ai-composer-bar">
          ${SEND_BUTTON}
          <input type="file" id="ai-file-input" multiple hidden>
          <button type="button" class="ai-attach-btn" id="ai-attach-btn" aria-label="Add images or files" title="Add images or files">${PLUS_ICON}</button>
          <button type="button" class="ai-stop-btn" id="ai-stop-btn" aria-label="Stop generating" title="Stop" hidden>${STOP_ICON}</button>
        </div>
      </form>
    </div>
  </div>
  <dialog class="image-popup" id="image-popup">
    <div class="image-popup-bar">
      <form method="dialog"><button class="image-popup-close" type="submit" aria-label="Close">${POPUP_X}</button></form>
    </div>
    <div class="image-popup-frame"><img id="image-popup-img" alt="" referrerpolicy="no-referrer"></div>
    <div class="image-popup-meta">
      <h2 class="image-popup-title" id="image-popup-title"></h2>
      <a id="image-popup-page" rel="noopener noreferrer"></a>
      <a id="image-popup-file" rel="noopener noreferrer"></a>
      <p class="image-popup-size" id="image-popup-size" hidden></p>
    </div>
  </dialog>
</main>
${aiFooter}`;

  const config = JSON.stringify({
    query,
    engine,
    defaultModel,
    modelError,
  }).replace(/</g, "\\u003c");

  const script = `
(() => {
  const cfg = ${config};
  const thread = document.getElementById("ai-thread");
  const statusEl = document.getElementById("ai-status");
  const modelSelect = document.getElementById("ai-model");
  const refreshBtn = document.getElementById("ai-refresh-models");
  const composer = document.getElementById("ai-composer");
  const followupInput = document.getElementById("ai-followup");
  const stopBtn = document.getElementById("ai-stop-btn");
  const attachBtn = document.getElementById("ai-attach-btn");
  const fileInput = document.getElementById("ai-file-input");
  const attPreview = document.getElementById("ai-att-preview");

  const COPY_SVG = ${JSON.stringify(COPY_ICON)};
  const SHARE_SVG = ${JSON.stringify(SHARE_ICON)};
  const CHECK_SVG = ${JSON.stringify(CHECK_ICON)};
  const FILE_SVG = ${JSON.stringify(FILE_ICON)};
  const PENDING_ATTS_KEY = "hooli.ai.pendingAtts";
  const STORAGE_KEY = "hooli.ai.model";
  const history = [];
  const savedTurns = [];
  let pendingAttachments = [];
  let activeSources = [];
  let activeAbort = null;
  ${AI_MARKDOWN_JS}
  ${AI_THREAD_STORE_JS}

  // Restore saved model if present in user's Pi catalog
  if (modelSelect) {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && [...modelSelect.options].some((o) => o.value === saved)) {
        modelSelect.value = saved;
      }
    } catch {}
    modelSelect.addEventListener("change", () => {
      try { localStorage.setItem(STORAGE_KEY, modelSelect.value); } catch {}
    });
  }

  if (refreshBtn && modelSelect) {
    refreshBtn.addEventListener("click", async () => {
      refreshBtn.disabled = true;
      try {
        const resp = await fetch("/api/ai/models?refresh=1");
        const data = await resp.json();
        if (!resp.ok || !Array.isArray(data.models)) throw new Error(data.error || "Reload failed");
        const prev = modelSelect.value;
        const grouped = new Map();
        for (const m of data.models) {
          if (!grouped.has(m.provider)) grouped.set(m.provider, []);
          grouped.get(m.provider).push(m);
        }
        modelSelect.innerHTML = "";
        for (const [prov, list] of grouped.entries()) {
          const og = document.createElement("optgroup");
          og.label = prov;
          for (const m of list) {
            const opt = document.createElement("option");
            opt.value = m.id;
            opt.textContent = m.model;
            og.appendChild(opt);
          }
          modelSelect.appendChild(og);
        }
        modelSelect.disabled = false;
        const pick = data.models.some((m) => m.id === prev) ? prev : data.defaultModel;
        if (pick) modelSelect.value = pick;
      } catch (err) {
        if (statusEl) statusEl.textContent = err.message || "Could not reload models";
      } finally {
        refreshBtn.disabled = false;
      }
    });
  }

  const copyText = async (txt) => {
    try { await navigator.clipboard.writeText(txt); return true; } catch { return false; }
  };

  const buildTurnActions = (getQuestion, getAnswer, getSources) => {
    const bar = document.createElement("div");
    bar.className = "ai-turn-actions";
    bar.hidden = true;

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "ai-action-btn";
    copyBtn.setAttribute("aria-label", "Copy answer");
    copyBtn.title = "Copy";
    copyBtn.innerHTML = COPY_SVG;
    copyBtn.addEventListener("click", async () => {
      const ans = getAnswer();
      if (!ans) return;
      if (await copyText(ans)) {
        copyBtn.innerHTML = CHECK_SVG;
        setTimeout(() => { copyBtn.innerHTML = COPY_SVG; }, 1400);
      }
    });

    const shareBtn = document.createElement("button");
    shareBtn.type = "button";
    shareBtn.className = "ai-action-btn";
    shareBtn.setAttribute("aria-label", "Share answer");
    shareBtn.title = "Share";
    shareBtn.innerHTML = SHARE_SVG;
    shareBtn.addEventListener("click", async () => {
      const ans = getAnswer();
      if (!ans) return;
      const q = getQuestion();
      const srcs = getSources() || [];
      const srcLines = srcs.slice(0, 5).map((s) => "- " + (s.title || s.host) + ": " + s.url).join("\\n");
      const text = q + "\\n\\n" + ans + (srcLines ? "\\n\\nSources:\\n" + srcLines : "");
      if (navigator.share) {
        try { await navigator.share({ title: q, text }); return; } catch {}
      }
      if (await copyText(text)) {
        shareBtn.innerHTML = CHECK_SVG;
        setTimeout(() => { shareBtn.innerHTML = SHARE_SVG; }, 1400);
      }
    });

    const favs = document.createElement("span");
    favs.className = "ai-fav-stack";

    const foot = document.createElement("span");
    foot.className = "ai-turn-foot";

    bar.append(copyBtn, shareBtn, favs, foot);
    return { bar, favs, foot };
  };

  const dialog = document.getElementById("image-popup");
  const openImagePopup = (im) => {
    if (!dialog) return;
    const picture = document.getElementById("image-popup-img");
    const title = document.getElementById("image-popup-title");
    const page = document.getElementById("image-popup-page");
    const file = document.getElementById("image-popup-file");
    const size = document.getElementById("image-popup-size");
    const image = safeUrl(im.imageUrl) || "";
    const source = safeUrl(im.sourcePageUrl) || image;
    picture.src = image;
    picture.alt = im.title || "";
    title.textContent = im.title || "Image";
    page.href = source;
    page.textContent = im.host || source;
    file.href = image;
    file.textContent = "Open original";
    const dims = im.width && im.height ? im.width + " × " + im.height : "";
    size.textContent = dims;
    size.hidden = !dims;
    dialog.showModal();
  };
  if (dialog) {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  }

  const renderInlineImages = (container, items) => {
    if (!items || !items.length) return;
    container.hidden = false;
    for (const im of items) {
      const src = safeUrl(im.imageUrl);
      if (!src) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ai-inline-img-btn";
      btn.title = im.title || "View image";
      const img = document.createElement("img");
      img.className = "ai-inline-img";
      img.src = src;
      img.alt = im.title || "";
      img.loading = "lazy";
      img.referrerPolicy = "no-referrer";
      img.addEventListener("error", () => btn.remove(), { once: true });
      btn.appendChild(img);
      btn.addEventListener("click", () => openImagePopup(im));
      container.appendChild(btn);
    }
  };

  const setBusy = (busy) => {
    if (!stopBtn) return;
    stopBtn.hidden = !busy;
    composer.querySelector(".ai-send").hidden = busy;
  };
  if (stopBtn) {
    stopBtn.addEventListener("click", () => {
      if (activeAbort) activeAbort.abort();
    });
  }

  const fmtBytes = (n) => {
    if (!n || n < 1024) return (n || 0) + " B";
    if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + " KB";
    return (n / (1024 * 1024)).toFixed(1) + " MB";
  };
  const fileExtLabel = (name, mime) => {
    const m = String(name || "").match(/\\.([A-Za-z0-9]{1,6})$/);
    if (m) return m[1].toUpperCase();
    if (mime && mime.includes("/")) return mime.split("/")[1].toUpperCase().slice(0, 6);
    return "FILE";
  };

  const renderPendingAttachments = () => {
    if (!attPreview) return;
    attPreview.innerHTML = "";
    attPreview.hidden = pendingAttachments.length === 0;
    pendingAttachments.forEach((att, idx) => {
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "ai-att-rm";
      rm.setAttribute("aria-label", "Remove " + (att.name || "attachment"));
      rm.textContent = "×";
      rm.addEventListener("click", () => {
        pendingAttachments.splice(idx, 1);
        renderPendingAttachments();
      });
      if (att.kind === "image") {
        const chip = document.createElement("div");
        chip.className = "ai-att-chip";
        const img = document.createElement("img");
        img.src = att.dataUrl;
        img.alt = att.name || "Attached image";
        chip.append(img, rm);
        attPreview.appendChild(chip);
      } else {
        const card = document.createElement("div");
        card.className = "ai-att-file";
        card.innerHTML =
          '<span class="ai-att-file-ico">' + FILE_SVG + "</span>" +
          '<span class="ai-att-file-meta">' +
            '<span class="ai-att-file-name">' + esc(att.name || "file") + "</span>" +
            '<span class="ai-att-file-sub">' + esc((att.ext || "FILE") + " · " + fmtBytes(att.size)) + "</span>" +
          "</span>";
        card.appendChild(rm);
        attPreview.appendChild(card);
      }
    });
  };

  const addFiles = (files) => {
    for (const file of Array.from(files || [])) {
      if (pendingAttachments.length >= 4) break;
      if (file.size > 6 * 1024 * 1024) continue;
      const isImg = Boolean(file.type && file.type.startsWith("image/"));
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string" && pendingAttachments.length < 4) {
          pendingAttachments.push({
            name: file.name || (isImg ? "image.png" : "file.txt"),
            mime: file.type || "",
            size: file.size || 0,
            kind: isImg ? "image" : "file",
            ext: fileExtLabel(file.name, file.type),
            dataUrl: reader.result,
          });
          renderPendingAttachments();
        }
      };
      reader.readAsDataURL(file);
    }
  };

  if (attachBtn && fileInput) {
    attachBtn.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => {
      addFiles(fileInput.files);
      fileInput.value = "";
    });
  }

  const autoGrow = () => {
    if (!followupInput) return;
    followupInput.style.height = "auto";
    followupInput.style.height = Math.min(followupInput.scrollHeight, 120) + "px";
  };

  if (followupInput) {
    followupInput.addEventListener("input", autoGrow);
    followupInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        composer?.requestSubmit();
      }
    });
    followupInput.addEventListener("paste", (e) => {
      const files = [...(e.clipboardData?.items || [])]
        .filter((it) => it.kind === "file")
        .map((it) => it.getAsFile())
        .filter(Boolean);
      if (files.length) addFiles(files);
    });
  }
  if (composer) {
    composer.addEventListener("dragover", (e) => { e.preventDefault(); composer.classList.add("is-dragover"); });
    composer.addEventListener("dragleave", () => composer.classList.remove("is-dragover"));
    composer.addEventListener("drop", (e) => {
      e.preventDefault();
      composer.classList.remove("is-dragover");
      if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
    });
  }

  const persist = (modelId) => {
    if (!savedTurns.length) return;
    saveThread(cfg.engine, cfg.query, {
      query: cfg.query,
      engine: cfg.engine,
      model: modelId || (modelSelect ? modelSelect.value : cfg.defaultModel),
      sources: activeSources,
      turns: savedTurns,
      history,
    });
    try { window.dispatchEvent(new Event("hooli:threads-updated")); } catch {}
  };

  const createTurnShell = (question, isFirst, attachments = []) => {
    const turnEl = document.createElement("article");
    turnEl.className = "ai-turn";

    const mainCol = document.createElement("div");
    mainCol.className = "ai-turn-main";

    const qEl = document.createElement(isFirst ? "h1" : "h2");
    qEl.className = isFirst ? "ai-question ai-question-first" : "ai-question";
    qEl.textContent = question || "Attached image";

    let userAttEl = null;
    if (attachments.length) {
      userAttEl = document.createElement("div");
      userAttEl.className = "ai-user-atts";
      for (const att of attachments) {
        if (att.kind === "image" && att.dataUrl) {
          const img = document.createElement("img");
          img.src = att.dataUrl;
          img.alt = att.name || "Attached image";
          userAttEl.appendChild(img);
        } else {
          const pill = document.createElement("span");
          pill.className = "ai-user-file-chip";
          pill.innerHTML =
            '<span class="ai-att-file-ico">' + FILE_SVG + "</span>" +
            '<span class="ai-user-file-name">' + esc(att.name || "file") + "</span>" +
            (att.size ? '<span class="ai-user-file-sub">' + esc(fmtBytes(att.size)) + "</span>" : "");
          userAttEl.appendChild(pill);
        }
      }
    }

    const toolEl = document.createElement("div");
    toolEl.className = "ai-tool-activity";
    toolEl.hidden = true;

    const imgsEl = document.createElement("div");
    imgsEl.className = "ai-inline-images";
    imgsEl.hidden = true;

    const ansEl = document.createElement("div");
    ansEl.className = "ai-answer";

    const sideCol = document.createElement("aside");
    sideCol.className = "ai-turn-sources";
    sideCol.setAttribute("aria-label", "Turn sources");
    sideCol.hidden = true;

    const sideList = document.createElement("div");
    sideList.className = "ai-sources-list";
    sideCol.appendChild(sideList);

    if (userAttEl) mainCol.append(qEl, userAttEl, toolEl, imgsEl, ansEl);
    else mainCol.append(qEl, toolEl, imgsEl, ansEl);

    turnEl.append(mainCol, sideCol);
    return { turnEl, mainCol, toolEl, imgsEl, ansEl, sideCol, sideList };
  };

  const runTurn = async (question, isFirst, attachments = []) => {
    if (activeAbort) activeAbort.abort();
    const controller = new AbortController();
    activeAbort = controller;
    setBusy(true);

    let rawAnswer = "";
    let turnSources = [];
    let turnImages = [];
    let turnFoot = "";
    const displayQ = question || (attachments.length === 1 ? attachments[0].name : "Attached files");

    const { turnEl, mainCol, toolEl, imgsEl, ansEl, sideCol, sideList } = createTurnShell(displayQ, isFirst, attachments);
    ansEl.innerHTML = isFirst
      ? '<p class="ai-thinking">Searching Parallel…</p>'
      : '<p class="ai-thinking">Thinking…</p>';

    const { bar: actionsBar, favs: favsEl, foot: footEl } = buildTurnActions(
      () => displayQ,
      () => rawAnswer,
      () => (turnSources.length ? turnSources : activeSources),
    );
    mainCol.appendChild(actionsBar);
    thread.appendChild(turnEl);
    if (!isFirst) turnEl.scrollIntoView({ behavior: "smooth", block: "start" });

    const stream = answerStream(ansEl, () => turnSources.length ? turnSources : activeSources);
    const chosenModel = modelSelect ? modelSelect.value : cfg.defaultModel;

    try {
      const resp = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Hooli-Signed-In": document.querySelector(".account-button").dataset.signedIn },
        signal: controller.signal,
        body: JSON.stringify({
          query: question,
          history,
          model: chosenModel,
          engine: cfg.engine,
          search: isFirst,
          attachments: attachments.map((a) => ({
            name: a.name,
            mime: a.mime,
            size: a.size,
            kind: a.kind,
            dataUrl: a.dataUrl,
          })),
        }),
      });
      if (!resp.ok || !resp.body) {
        const errJson = await resp.json().catch(() => ({}));
        throw new Error(errJson.error || ("HTTP " + resp.status));
      }

      const reader = resp.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let evtName = "message";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let sep;
        while ((sep = buf.indexOf("\\n\\n")) !== -1) {
          const block = buf.slice(0, sep);
          buf = buf.slice(sep + 2);
          evtName = "message";
          let dataLine = "";
          for (const line of block.split(/\\r?\\n/)) {
            if (line.startsWith("event:")) evtName = line.slice(6).trim();
            else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
          }
          if (!dataLine) continue;
          let payload;
          try { payload = JSON.parse(dataLine); } catch { continue; }

          if (evtName === "tool") {
            if (payload.phase === "start") {
              toolEl.hidden = false;
              toolEl.textContent = payload.tool === "web_fetch"
                ? "Reading via Parallel" + (payload.url ? ": " + payload.url.replace(/^https?:\\/\\//, "").slice(0, 56) : "…")
                : payload.tool === "image_search"
                  ? "Searching Parallel images" + (payload.query ? ": “" + payload.query + "”" : "…")
                  : "Searching Parallel" + (payload.query ? ": “" + payload.query + "”" : "…");
            } else if (payload.phase === "end") {
              toolEl.hidden = true;
            }
          } else if (evtName === "images") {
            const items = payload.items || [];
            turnImages = turnImages.concat(items);
            renderInlineImages(imgsEl, items);
            if (statusEl) statusEl.textContent = items.length + " images · " + payload.elapsedMs + " ms";
            thread.scrollTo({ top: thread.scrollHeight, behavior: "smooth" });
          } else if (evtName === "sources") {
            turnSources = payload.items || [];
            activeSources = turnSources;
            renderTurnSources(sideCol, sideList, turnSources);
            renderFavStack(favsEl, turnSources);
            if (!isFirst && turnEl.getBoundingClientRect().top > thread.getBoundingClientRect().top) {
              turnEl.scrollIntoView({ block: "start" });
            }
            if (statusEl) {
              statusEl.textContent = turnSources.length + " sources · " + payload.elapsedMs + " ms" + (payload.cached ? " · cached" : "");
            }
            if (!rawAnswer) ansEl.innerHTML = '<p class="ai-thinking">Synthesizing answer…</p>';
          } else if (evtName === "delta") {
            rawAnswer += payload.text || "";
            stream.update(rawAnswer);
          } else if (evtName === "error") {
            throw new Error(payload.error || "AI Mode error");
          } else if (evtName === "done") {
            if (!rawAnswer.trim() && !turnImages.length) throw new Error("No answer was returned. Please try again.");
            stream.finish(rawAnswer);
            if (!rawAnswer.trim()) ansEl.replaceChildren();
            const sec = ((payload.elapsedMs || 0) / 1000).toFixed(1) + "s";
            const shortModel = String(payload.model || chosenModel).split("/").pop();
            turnFoot = shortModel + " · " + sec;
            footEl.textContent = turnFoot;
            if (rawAnswer.trim()) {
              renderFavStack(favsEl, turnSources);
              actionsBar.hidden = false;
            }
          }
        }
      }

      if (!turnFoot) throw new Error("The response was interrupted. Please try again.");
      if (rawAnswer.trim() || turnImages.length) {
        history.push({ role: "user", text: displayQ }, { role: "assistant", text: rawAnswer });
        savedTurns.push({
          question: displayQ,
          answer: rawAnswer,
          sources: turnSources,
          images: turnImages,
          foot: turnFoot,
          atts: attachments.map((a) => ({ name: a.name, kind: a.kind, size: a.size, ext: a.ext })),
        });
        persist(chosenModel);
      }
    } catch (err) {
      stream.finish(rawAnswer);
      if (err.name === "AbortError") {
        if (!rawAnswer) ansEl.textContent = "";
        footEl.textContent = "Stopped";
        actionsBar.hidden = false;
      } else {
        if (!rawAnswer) ansEl.replaceChildren();
        ansEl.insertAdjacentHTML("beforeend", '<div class="error-box"><strong>AI Mode could not complete</strong><p>' + esc(err.message || err) + "</p></div>");
      }
    } finally {
      toolEl.hidden = true;
      if (activeAbort === controller) {
        activeAbort = null;
        setBusy(false);
      }
    }
  };

  if (composer && followupInput) {
    composer.addEventListener("submit", (e) => {
      e.preventDefault();
      if (activeAbort) return;
      const nextQ = followupInput.value.trim();
      const atts = pendingAttachments.slice();
      if (!nextQ && !atts.length) return;
      followupInput.value = "";
      autoGrow();
      pendingAttachments = [];
      renderPendingAttachments();
      runTurn(nextQ, false, atts);
    });
  }

  const tryRestoreThread = () => {
    const saved = loadThread(cfg.engine, cfg.query);
    if (!saved) return false;
    activeSources = Array.isArray(saved.sources) ? saved.sources : [];
    saved.turns.forEach((t, idx) => {
      const q = t.question || cfg.query;
      const tSrcs = Array.isArray(t.sources) ? t.sources : (idx === 0 ? activeSources : []);
      const { turnEl, mainCol, imgsEl, ansEl, sideCol, sideList } = createTurnShell(q, idx === 0, Array.isArray(t.atts) ? t.atts : []);
      if (Array.isArray(t.images) && t.images.length) renderInlineImages(imgsEl, t.images);
      ansEl.innerHTML = renderMd(t.answer || "", tSrcs.length ? tSrcs : activeSources);
      renderTurnSources(sideCol, sideList, tSrcs);
      const { bar: actionsBar, favs: favsEl, foot: footEl } = buildTurnActions(
        () => q,
        () => t.answer || "",
        () => (tSrcs.length ? tSrcs : activeSources),
      );
      renderFavStack(favsEl, tSrcs);
      footEl.textContent = t.foot || "";
      actionsBar.hidden = false;
      mainCol.appendChild(actionsBar);
      thread.appendChild(turnEl);
      savedTurns.push(t);
    });
    if (Array.isArray(saved.history)) {
      for (const m of saved.history) history.push(m);
    } else {
      for (const t of saved.turns) {
        history.push({ role: "user", text: t.question }, { role: "assistant", text: t.answer });
      }
    }
    if (statusEl) {
      statusEl.textContent = activeSources.length + " sources · " + saved.turns.length + " turn" + (saved.turns.length === 1 ? "" : "s") + " saved";
    }
    if (matchMedia("(max-width: 960px)").matches && saved.turns.length > 1) {
      thread.lastElementChild?.scrollIntoView({ block: "start" });
    } else {
      thread.scrollTop = thread.scrollHeight;
    }
    if (followupInput && matchMedia("(pointer: fine)").matches) followupInput.focus({ preventScroll: true });
    return true;
  };

  if (!cfg.modelError && cfg.query) {
    const urlParams = new URLSearchParams(window.location.search);
    const followQuery = (urlParams.get("follow") || "").trim();
    const hasPendingAtts = urlParams.get("hasAtts") === "1";
    let handoffAtts = [];
    if (hasPendingAtts) {
      try {
        const raw = sessionStorage.getItem(PENDING_ATTS_KEY);
        if (raw) handoffAtts = JSON.parse(raw) || [];
        sessionStorage.removeItem(PENDING_ATTS_KEY);
      } catch {}
    }
    if (followQuery || hasPendingAtts) {
      urlParams.delete("follow");
      urlParams.delete("hasAtts");
      const cleanUrl = window.location.pathname + (urlParams.toString() ? "?" + urlParams.toString() : "");
      try { window.history.replaceState(null, "", cleanUrl); } catch {}
    }
    const restored = tryRestoreThread();
    if (!restored) {
      runTurn(cfg.query, true).then(() => {
        if (followQuery || handoffAtts.length) runTurn(followQuery, false, handoffAtts);
      });
    } else if (followQuery || handoffAtts.length) {
      runTurn(followQuery, false, handoffAtts);
    }
  } else if (cfg.modelError && thread) {
    thread.innerHTML = '<div class="error-box"><strong>Pi harness unavailable</strong><p>' + esc(cfg.modelError) + "</p></div>";
  }
})();`;

  return { body, script, title: query, icon: vendorIcon() };
}
