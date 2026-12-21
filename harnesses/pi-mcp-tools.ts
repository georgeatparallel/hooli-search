// Anonymous Parallel MCP tools extension for Hooli's local Pi harness.
// Routes all web_search, web_fetch, and image_search calls back through Hooli's
// local loopback server (sharing the RAM cache and running cookie-free,
// unauthenticated Parallel MCP requests). Built-in coding/shell/file tools stay disabled.

import { Type } from "@earendil-works/pi-ai";
import { defineTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { searchParallel, searchParallelImages, fetchParallel } from "../mcp.mjs";
import { validatePublicHttpUrl } from "../meta.mjs";

const serverUrl = process.env.HOOLI_SERVER_URL || "";
const internalToken = process.env.HOOLI_INTERNAL_TOKEN || "";

async function callLocalMcp(payload: Record<string, unknown>) {
  if (!serverUrl || !internalToken) return null;
  const resp = await fetch(`${serverUrl}/api/internal/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-hooli-token": internalToken,
    },
    body: JSON.stringify(payload),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.error || `Local MCP bridge failed (${resp.status})`);
  }
  return data;
}

const webSearchTool = defineTool({
  name: "web_search",
  label: "Web Search (Parallel)",
  description: "Run an anonymous web search using Parallel's free MCP. Use concise queries when you need fresh facts or follow-up information not already covered in <web_sources>.",
  parameters: Type.Object({
    query: Type.String({ description: "Search query (concise keywords or natural-language question)" }),
  }),

  async execute(_toolCallId, params) {
    const query = String(params.query || "").trim();
    if (!query) {
      return { content: [{ type: "text", text: "Error: empty query" }], details: { results: [] } };
    }

    const bridged = await callLocalMcp({ tool: "web_search", query });
    const data = bridged || (await searchParallel(query));

    const results = (data.results || []).slice(0, 8).map((r: any) => ({
      url: r.url,
      title: r.title,
      publishDate: r.publishDate || null,
      excerpts: (r.excerpts || []).slice(0, 2).map((e: any) => String(e).slice(0, 1000)),
    }));

    const formatted = results
      .map((r: any, i: number) => `[${i + 1}] ${r.title}\nURL: ${r.url}\n${r.excerpts.join("\n")}`)
      .join("\n\n");

    return {
      content: [{ type: "text", text: formatted || "No results found." }],
      details: {
        query,
        elapsedMs: data.elapsedMs || 0,
        results,
      },
    };
  },
});

const webFetchTool = defineTool({
  name: "web_fetch",
  label: "Web Fetch (Parallel)",
  description: "Extract clean page content from a public http/https URL using Parallel's free MCP when search excerpts are insufficient.",
  parameters: Type.Object({
    url: Type.String({ description: "Public http/https URL to read" }),
    objective: Type.Optional(Type.String({ description: "What specific information to extract from the page" })),
  }),

  async execute(_toolCallId, params) {
    const safeUrl = validatePublicHttpUrl(params.url || "");
    if (!safeUrl) {
      return { content: [{ type: "text", text: "Error: only public http/https URLs are allowed." }], details: { error: "blocked_url" } };
    }

    const bridged = await callLocalMcp({ tool: "web_fetch", url: safeUrl, objective: params.objective || null });
    const data = bridged || (await fetchParallel(safeUrl, { objective: params.objective || null, fullContent: false }));

    const body = String(data.content || "").slice(0, 10_000);
    return {
      content: [{ type: "text", text: `Title: ${data.title || safeUrl}\nURL: ${safeUrl}\n\n${body}` }],
      details: {
        url: safeUrl,
        title: data.title || safeUrl,
        elapsedMs: data.elapsedMs || 0,
      },
    };
  },
});

const imageSearchTool = defineTool({
  name: "image_search",
  label: "Image Search (Parallel)",
  description: "Search the web for images using Parallel's anonymous free image_search MCP. Use whenever the user asks for images, photos, pictures, or visual references. Returned images render inline automatically in the chat UI — do not paste raw image URLs into your reply.",
  parameters: Type.Object({
    query: Type.String({ description: "Concise image search query (e.g. 'golden retriever puppy', 'Tokyo Tower night')" }),
  }),

  async execute(_toolCallId, params) {
    const query = String(params.query || "").trim();
    if (!query) {
      return { content: [{ type: "text", text: "Error: empty image query" }], details: { images: [] } };
    }

    const bridged = await callLocalMcp({ tool: "image_search", query });
    const data = bridged || (await searchParallelImages(query));
    const images = (data.images || data.results || []).slice(0, 8).map((im: any) => ({
      title: im.title || "Image",
      imageUrl: im.imageUrl,
      sourcePageUrl: im.sourcePageUrl || im.imageUrl,
      width: im.width || null,
      height: im.height || null,
    }));

    const summary = images.length
      ? `Found ${images.length} images for "${query}" (already displayed inline to the user):\n` +
        images.map((im: any, i: number) => `${i + 1}. ${im.title} (${im.sourcePageUrl})`).join("\n")
      : `No images found for "${query}".`;

    return {
      content: [{ type: "text", text: summary }],
      details: {
        query,
        elapsedMs: data.elapsedMs || 0,
        images,
      },
    };
  },
});

export default function (pi: ExtensionAPI) {
  pi.registerTool(webSearchTool);
  pi.registerTool(webFetchTool);
  pi.registerTool(imageSearchTool);
}
