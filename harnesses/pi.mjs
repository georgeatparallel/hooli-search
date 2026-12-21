// Local Pi harness for Hooli AI Mode.
// Spawns `pi --mode json -p` with tools, extensions, skills, MCP, and sessions disabled
// so it starts fast (~200ms), uses 0 MB idle RAM, cannot touch local files, and never
// accesses authenticated Parallel CLI credentials.

import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MCP_TOOLS_EXT = path.join(HERE, "pi-mcp-tools.ts");
const ULTRAFAST_MODEL = (process.env.HOOLI_ULTRAFAST_MODEL || "").trim();
const ULTRAFAST_ID = ULTRAFAST_MODEL ? ULTRAFAST_MODEL + ":ultrafast" : null;
const SERVICE_TIER_EXT = path.join(
  process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), ".pi/agent"),
  "npm/node_modules/pi-service-tier/service-tier.ts",
);
const MODELS_TTL_MS = 5 * 60 * 1000;
let modelsCache = null;

function resolvePiBin() {
  if (process.env.HOOLI_PI_BIN && fs.existsSync(process.env.HOOLI_PI_BIN)) {
    return process.env.HOOLI_PI_BIN;
  }
  const candidates = [
    path.join(os.homedir(), ".pi/agent/bin/pi"),
    "/opt/homebrew/bin/pi",
    "/usr/local/bin/pi",
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return "pi";
}

function buildChildEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  // Never expose Parallel credentials to the LLM child process
  delete env.PARALLEL_API_KEY;

  const extraBins = [
    path.dirname(process.execPath),
    path.join(os.homedir(), ".pi/agent/bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
  ];
  const current = (env.PATH || "").split(":").filter(Boolean);
  env.PATH = [...new Set([...extraBins, ...current])].join(":");
  return env;
}

function parseListModelsOutput(stdout) {
  const lines = String(stdout || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const models = [];
  for (const line of lines) {
    if (/^provider\s+model\b/i.test(line)) continue;
    const cols = line.split(/\s+/);
    if (cols.length < 2) continue;
    const [provider, model, context = "", maxOut = "", thinking = "", images = ""] = cols;
    if (!provider || !model || provider.startsWith("-")) continue;
    models.push({
      id: `${provider}/${model}`,
      provider,
      model,
      label: model,
      context,
      maxOut,
      thinking: thinking === "yes",
      images: images === "yes",
    });
  }
  return models;
}

export async function listModels({ refresh = false } = {}) {
  if (!refresh && modelsCache && Date.now() < modelsCache.expiresAt) {
    return modelsCache.models;
  }

  const piBin = resolvePiBin();
  const stdout = await new Promise((resolve, reject) => {
    execFile(piBin, ["--list-models"], { env: buildChildEnv(), timeout: 10_000 }, (err, out, stderr) => {
      if (err) {
        return reject(new Error(stderr?.trim() || err.message || "Failed to list Pi models"));
      }
      resolve(out);
    });
  });

  const models = parseListModelsOutput(stdout);
  const index = models.findIndex((m) => m.id === ULTRAFAST_MODEL && m.provider === "openai-codex");
  if (index !== -1 && fs.existsSync(SERVICE_TIER_EXT)) {
    const base = models[index];
    models.splice(index + 1, 0, {
      ...base,
      id: ULTRAFAST_ID,
      label: base.label + " (Ultrafast)",
    });
  }
  modelsCache = { models, expiresAt: Date.now() + MODELS_TTL_MS };
  return models;
}

export function pickDefaultModel(models) {
  if (!models?.length) return "";
  const envOverride = (process.env.HOOLI_AI_MODEL || "").trim();
  if (envOverride) {
    const exact = models.find((m) => m.id === envOverride || m.model === envOverride);
    if (exact) return exact.id;
  }

  // Prefer Gemini 3.5 Flash-Lite for fastest TTFT (~840ms), zero hidden thinking tokens, and lowest Vertex cost
  const preferences = [
    (m) => m.id === "google-vertex/gemini-3.5-flash-lite",
    (m) => /flash-lite/i.test(m.id),
    (m) => /helium/i.test(m.id),
    (m) => m.id === "google-vertex/gemini-3.8-flash",
    (m) => /flash/i.test(m.id),
    (m) => /hydrogen/i.test(m.id),
  ];

  for (const match of preferences) {
    const found = models.find(match);
    if (found) return found.id;
  }
  return models[0].id;
}

export function streamTurn({
  model,
  engine = "parallel",
  enableTools = true,
  attachments = [],
  serverUrl = "",
  internalToken = "",
  systemPrompt,
  prompt,
  signal,
  onToolStart,
  onToolEnd,
  onDelta,
  onDone,
  onError,
}) {
  const piBin = resolvePiBin();
  const activeEngine = "parallel";
  const ultrafast = model === ULTRAFAST_ID;
  const args = [
    "--mode", "json",
    "-p",
    "--model", ultrafast ? ULTRAFAST_MODEL : model,
    "--thinking", "off",
    enableTools ? "--no-builtin-tools" : "--no-tools",
    "--no-extensions",
    "--no-skills",
    "--no-prompt-templates",
    "--no-themes",
    "--no-context-files",
    "--no-mcp",
    "--no-session",
  ];
  if (ultrafast) {
    if (!fs.existsSync(SERVICE_TIER_EXT)) {
      onError?.("Pi's service-tier extension is missing. Reload models and choose another model.");
      return;
    }
    args.push("-e", SERVICE_TIER_EXT, "--service-tier=openai-codex:ultrafast");
  }
  if (enableTools && fs.existsSync(MCP_TOOLS_EXT)) {
    args.push("-e", MCP_TOOLS_EXT);
  }
  args.push("--system-prompt", systemPrompt);
  const safePrompt = String(prompt || "").startsWith("-") ? `\n${prompt}` : String(prompt || "");
  for (const filePath of attachments || []) {
    if (filePath && fs.existsSync(filePath)) args.push(`@${filePath}`);
  }
  args.push(safePrompt);

  const startedAt = performance.now();
  const child = spawn(piBin, args, {
    env: buildChildEnv({
      HOOLI_ACTIVE_ENGINE: activeEngine,
      HOOLI_SERVER_URL: serverUrl,
      HOOLI_INTERNAL_TOKEN: internalToken,
    }),
    stdio: ["ignore", "pipe", "pipe"],
  });

  let buffer = "";
  let stderr = "";
  let finished = false;
  let usage = null;
  let emittedAny = false;

  const abortHandler = () => {
    if (!finished) {
      finished = true;
      child.kill("SIGTERM");
    }
  };
  if (signal) {
    if (signal.aborted) {
      abortHandler();
      return;
    }
    signal.addEventListener("abort", abortHandler, { once: true });
  }

  const handleLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.startsWith("{")) return;
    let evt;
    try {
      evt = JSON.parse(trimmed);
    } catch {
      return;
    }

    if (evt.type === "tool_execution_start") {
      onToolStart?.({
        tool: evt.toolName,
        args: evt.args || {},
        engine: activeEngine,
      });
    } else if (evt.type === "tool_execution_end") {
      onToolEnd?.({
        tool: evt.toolName,
        details: evt.result?.details || {},
        isError: Boolean(evt.isError),
        engine: activeEngine,
      });
    } else if (evt.type === "message_update" && evt.assistantMessageEvent?.type === "text_delta") {
      const delta = evt.assistantMessageEvent.delta;
      if (delta) {
        emittedAny = true;
        onDelta?.(delta);
      }
    } else if (evt.type === "message_end" && evt.message?.role === "assistant") {
      if (evt.message.usage) usage = evt.message.usage;
      if (evt.message.errorMessage) {
        stderr += (stderr ? "\n" : "") + evt.message.errorMessage;
      }
      // Fallback if provider sent final text without streaming deltas
      if (!emittedAny && Array.isArray(evt.message.content)) {
        const full = evt.message.content
          .filter((c) => c.type === "text" && c.text)
          .map((c) => c.text)
          .join("");
        if (full) {
          emittedAny = true;
          onDelta?.(full);
        }
      }
    }
  };

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      handleLine(line);
    }
  });

  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    if (stderr.length < 4000) stderr += chunk;
  });

  child.on("error", (err) => {
    if (finished) return;
    finished = true;
    signal?.removeEventListener("abort", abortHandler);
    onError?.(err.message || "Failed to start Pi");
  });

  child.on("close", (code) => {
    if (finished) return;
    if (buffer.trim()) handleLine(buffer);
    finished = true;
    signal?.removeEventListener("abort", abortHandler);
    const elapsedMs = Math.round(performance.now() - startedAt);
    if (!emittedAny && (code !== 0 || stderr.trim())) {
      onError?.(stderr.trim() || `Pi exited with code ${code}`);
    } else {
      onDone?.({ model, elapsedMs, usage });
    }
  });
}

export default {
  name: "pi",
  listModels,
  pickDefaultModel,
  streamTurn,
};
