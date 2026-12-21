import { execFile } from "node:child_process";

const service = "com.local.hooli-search.parallel";
const unavailable = () => new Error("Hooli couldn’t access macOS Keychain. Unlock it and try again.");

// Use a pipe rather than putting secrets in process arguments, environment variables or temp files.
function security(args, input) {
  return new Promise((resolve, reject) => {
    const child = execFile("/usr/bin/security", args, { timeout: 15000 }, (error, output) => {
      if (error?.code === 44 && !input) return resolve(null); // errSecItemNotFound
      if (error) return reject(unavailable());
      resolve(output.trim());
    });
    child.stdin.on("error", () => reject(unavailable()));
    child.stdin.end(input);
  });
}

export const keychain = {
  async read(key) {
    const data = await security(["find-generic-password", "-s", service, "-a", key, "-w"]);
    if (data === null) return null;
    try { return JSON.parse(Buffer.from(data, "base64url").toString("utf8")); }
    catch { throw unavailable(); }
  },

  async write(key, record) {
    // Restrict both interpolated arguments to a single safe word in security's interactive mode.
    if (!/^[a-f0-9]{64}$/.test(key)) throw unavailable();
    const data = Buffer.from(JSON.stringify(record)).toString("base64url");
    await security(["-i"], `add-generic-password -U -s ${service} -a ${key} -w ${data}\n`);
    // Interactive mode can exit successfully even when the individual command failed.
    const saved = await security(["find-generic-password", "-s", service, "-a", key, "-w"]);
    if (saved !== data) throw unavailable();
  },

  async remove(key) {
    await security(["delete-generic-password", "-s", service, "-a", key]);
  },
};
