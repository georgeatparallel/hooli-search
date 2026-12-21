// Pluggable AI harness registry for Hooli AI Mode.
// Forkers can add another harness (e.g. ollama.mjs, claude.mjs, codex.mjs) by
// implementing `{ name, listModels, pickDefaultModel, streamTurn }` and
// registering it here, then setting HOOLI_HARNESS=<name>.

import piHarness from "./pi.mjs";

const HARNESSES = {
  pi: piHarness,
};

export function getHarness() {
  const wanted = (process.env.HOOLI_HARNESS || "pi").trim().toLowerCase();
  return HARNESSES[wanted] || HARNESSES.pi;
}
