// Unauthenticated, cookie-free MCP client for Parallel.
// Hard privacy invariants:
//   - Never reads PARALLEL_API_KEY, ~/.parallel, or any local credentials.
//   - Never sends Authorization, x-api-key, or Cookie headers.
//   - Requests a fresh Mcp-Session-Id per tool call so queries are not linked into a session.

const PARALLEL_MCP_URL = "https://mcp.parallel.ai/mcp";
const PROTOCOL_VERSION = "2025-03-26";
const DEFAULT_TIMEOUT_MS = 20_000;

const BASE_HEADERS = Object.freeze({
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
});

function parseMcpResponseBody(rawText, contentType = "") {
  const trimmed = rawText.trim();
  if (!trimmed) throw new Error("Empty MCP response body");

  if (contentType.includes("application/json") || trimmed.startsWith("{")) {
    return JSON.parse(trimmed);
  }

  let lastPayload = null;
  const lines = rawText.split(/\r?\n/);
  let dataBuffer = [];

  const flush = () => {
    if (!dataBuffer.length) return;
    const joined = dataBuffer.join("\n").trim();
    dataBuffer = [];
    if (!joined || joined === "[DONE]") return;
    try {
      const parsed = JSON.parse(joined);
      if (parsed && (parsed.result !== undefined || parsed.error !== undefined)) {
        lastPayload = parsed;
      }
    } catch {
      // Ignore non-JSON SSE comments/keepalives
    }
  };

  for (const line of lines) {
    if (line === "") {
      flush();
    } else if (line.startsWith("data:")) {
      dataBuffer.push(line.slice(5).trimStart());
    }
  }
  flush();

  if (!lastPayload) {
    throw new Error("Could not parse JSON-RPC payload from MCP stream");
  }
  return lastPayload;
}

async function callAnonymousMcpTool(endpointUrl, toolName, args, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const startedAt = performance.now();

  const initResp = await fetch(endpointUrl, {
    method: "POST",
    headers: BASE_HEADERS,
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "hooli-search", version: "1.0.0" },
      },
    }),
  });

  if (!initResp.ok) {
    const snippet = (await initResp.text().catch(() => "")).slice(0, 200);
    throw new Error(`MCP initialize failed (${initResp.status})${snippet ? `: ${snippet}` : ""}`);
  }

  const sessionId = initResp.headers.get("mcp-session-id");
  await initResp.text().catch(() => {});

  const callHeaders = sessionId
    ? { ...BASE_HEADERS, "Mcp-Session-Id": sessionId }
    : BASE_HEADERS;

  const callResp = await fetch(endpointUrl, {
    method: "POST",
    headers: callHeaders,
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: toolName,
        arguments: args,
      },
    }),
  });

  const bodyText = await callResp.text();
  if (!callResp.ok) {
    throw new Error(`MCP tool ${toolName} failed (${callResp.status}): ${bodyText.slice(0, 240)}`);
  }

  const rpc = parseMcpResponseBody(bodyText, callResp.headers.get("content-type") || "");
  if (rpc.error) {
    throw new Error(rpc.error.message || `MCP error ${rpc.error.code || ""}`.trim());
  }

  const result = rpc.result;
  if (result?.isError) {
    const errText = result?.content?.map((c) => c.text).filter(Boolean).join("\n") || "Tool returned an error";
    throw new Error(errText.slice(0, 300));
  }

  const text = result?.content?.map((c) => c.text).filter(Boolean).join("\n") || "";
  const elapsedMs = Math.round(performance.now() - startedAt);
  return { text, elapsedMs };
}

/**
 * Parallel's search_queries rules:
 * - Concise keyword queries
 * - May use `site:bare-domain.com` (no URL path after domain)
 * - Never quoted phrases
 */
export function buildParallelQueries(rawQuery) {
  const cleaned = rawQuery
    .trim()
    .replace(/["“”]/g, "")
    .replace(/site:https?:\/\//gi, "site:")
    .replace(/\bsite:([^\s/]+)\/[^\s]*/gi, "site:$1")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return [];

  const words = cleaned.split(" ");
  if (words.length <= 7) return [cleaned];

  const stopWords = new Set([
    "what", "is", "are", "the", "a", "an", "how", "to", "do", "does", "can", "i",
    "in", "on", "of", "for", "with", "that", "this", "it", "my", "me", "please",
    "about", "between", "should", "would", "could", "why", "when", "where", "who",
  ]);
  const keywords = words.filter((w) => !stopWords.has(w.toLowerCase()));
  const compact = (keywords.length >= 2 ? keywords : words).slice(0, 6).join(" ");
  return compact && compact !== cleaned ? [compact, words.slice(0, 10).join(" ")] : [words.slice(0, 10).join(" ")];
}

export function normalizeUrlKey(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    let path = u.pathname.replace(/\/+$/, "") || "/";
    const kept = [];
    for (const [k, v] of u.searchParams.entries()) {
      if (/^(utm_|fbclid|gclid|ref|source|mc_cid|mc_eid)/i.test(k)) continue;
      kept.push(`${k}=${v}`);
    }
    kept.sort();
    return `${host}${path}${kept.length ? "?" + kept.join("&") : ""}`;
  } catch {
    return String(rawUrl || "").trim().toLowerCase();
  }
}

export async function searchParallel(query, { excludeDomains = [], page = 1 } = {}) {
  const baseQueries = buildParallelQueries(query);
  const trimmed = query.trim();
  const excluded = excludeDomains.slice(0, 12);
  const objective = excluded.length
    ? `Find additional results about ${trimmed} from different websites (page ${page}), excluding ${excluded.join(", ")}.`
    : trimmed;
  const searchQueries = excluded.length && baseQueries.length === 1
    ? [baseQueries[0], `${baseQueries[0]} overview`]
    : (baseQueries.length ? baseQueries : [trimmed]);

  const { text, elapsedMs } = await callAnonymousMcpTool(PARALLEL_MCP_URL, "web_search", {
    objective,
    search_queries: searchQueries,
  });

  const parsed = JSON.parse(text);
  const results = (parsed.results || []).map((r) => ({
    source: "parallel",
    url: r.url || "",
    key: normalizeUrlKey(r.url || ""),
    title: r.title || r.url || "Untitled",
    publishDate: r.publish_date || null,
    excerpts: Array.isArray(r.excerpts) ? r.excerpts.filter(Boolean) : [],
  }));

  return {
    source: "parallel",
    query: trimmed,
    elapsedMs,
    warnings: parsed.warnings || [],
    results,
  };
}

export async function searchParallelImages(query, { excludeDomains = [], page = 1 } = {}) {
  const baseQueries = buildParallelQueries(query);
  const trimmed = query.trim();
  const excluded = excludeDomains.slice(0, 12);
  const objective = excluded.length
    ? `Find different images of ${trimmed} (page ${page}), preferring new sources and excluding ${excluded.join(", ")}.`
    : trimmed;
  const searchQueries = excluded.length && baseQueries.length === 1
    ? [baseQueries[0], `${baseQueries[0]} photo`]
    : (baseQueries.length ? baseQueries : [trimmed]);

  const { text, elapsedMs } = await callAnonymousMcpTool(PARALLEL_MCP_URL, "image_search", {
    objective,
    search_queries: searchQueries,
    mode: "fast",
  });

  const parsed = JSON.parse(text);
  const results = (parsed.results || [])
    .filter((r) => r.image_url)
    .map((r) => ({
      source: "parallel",
      title: r.title || "Image",
      imageUrl: r.image_url,
      sourcePageUrl: r.source_page_url || r.image_url,
      width: r.width || null,
      height: r.height || null,
    }));

  return {
    source: "parallel",
    query: trimmed,
    elapsedMs,
    results,
  };
}

export async function fetchParallel(url, { objective = null, fullContent = false } = {}) {
  const args = {
    urls: [url],
    full_content: Boolean(fullContent),
    allow_live_fetch: true,
  };
  if (objective && objective.trim()) {
    args.objective = objective.trim().slice(0, 200);
  }

  const { text, elapsedMs } = await callAnonymousMcpTool(PARALLEL_MCP_URL, "web_fetch", args, 30_000);
  const parsed = JSON.parse(text);
  const item = (parsed.results || [])[0];
  if (!item) {
    const errMsg = parsed.errors?.[0]?.message || parsed.errors?.[0]?.error || "Parallel could not extract this URL.";
    throw new Error(String(errMsg));
  }

  const content = fullContent && item.full_content
    ? item.full_content
    : Array.isArray(item.excerpts) && item.excerpts.length
      ? item.excerpts.join("\n\n---\n\n")
      : item.full_content || "";

  return {
    source: "parallel",
    url: item.url || url,
    title: item.title || url,
    publishDate: item.publish_date || null,
    fullContent: Boolean(fullContent),
    elapsedMs,
    content,
  };
}
