#!/usr/bin/env node
// Read-only installation and health report. Never print command output or secrets.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const COMMAND_TIMEOUT_MS = 3_000;
const home = os.homedir();

function errorCode(error, fallback = "PROBE_FAILED") {
  return typeof error?.code === "string" && /^[A-Z0-9_]+$/.test(error.code)
    ? error.code
    : fallback;
}

function absolute(value, fallback) {
  const chosen = value || fallback;
  return path.resolve(chosen === "~" ? home : chosen.startsWith("~/")
    ? path.join(home, chosen.slice(2))
    : chosen);
}

function entry(file) {
  try {
    const stat = fs.lstatSync(file);
    return {
      exists: true,
      type: stat.isSocket() ? "socket" : stat.isSymbolicLink() ? "symlink"
        : stat.isDirectory() ? "directory" : stat.isFile() ? "file" : "other",
    };
  } catch (error) {
    return { exists: false, code: errorCode(error) };
  }
}

function realpath(file) {
  try {
    return fs.realpathSync(file);
  } catch {
    return path.resolve(file);
  }
}

function findExecutable(name) {
  const candidates = name.includes(path.sep) ? [absolute(name, name)]
    : (process.env.PATH || "").split(path.delimiter).map((dir) => path.resolve(dir || ".", name));
  for (const candidate of candidates) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // Try the next PATH entry without printing filesystem errors.
    }
  }
  return null;
}

function run(binary, args) {
  if (!binary) return { ok: false, code: "COMMAND_NOT_FOUND" };
  try {
    const result = spawnSync(binary, args, {
      encoding: "utf8",
      timeout: COMMAND_TIMEOUT_MS,
      maxBuffer: 256 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    if (result.error) return { ok: false, code: errorCode(result.error) };
    if (result.signal) return { ok: false, code: "COMMAND_SIGNAL" };
    return {
      ok: result.status === 0,
      code: result.status === 0 ? "OK" : `EXIT_${result.status}`,
      stdout: result.stdout || "",
    };
  } catch (error) {
    return { ok: false, code: errorCode(error) };
  }
}

function version(binary) {
  const result = run(binary, ["--version"]);
  if (!result.ok) return { value: null, code: result.code };
  // Only a version number is retained; arbitrary output is never forwarded.
  const match = result.stdout.match(/\b(\d+\.\d+(?:\.\d+)?(?:[-+][A-Za-z0-9.-]{1,64})?)\b/);
  return { value: match?.[1] || null, code: match ? "OK" : "VERSION_UNRECOGNIZED" };
}

function jsonCommand(binary, args) {
  const result = run(binary, args);
  // Some status commands use exit 1 for a valid {running:false} response.
  if (result.stdout) {
    try {
      const value = JSON.parse(result.stdout);
      if (value && typeof value === "object" && !Array.isArray(value)) {
        return { value, code: result.code };
      }
    } catch {
      return { value: null, code: result.ok ? "INVALID_JSON" : result.code };
    }
  }
  return { value: null, code: result.ok ? "EMPTY_RESPONSE" : result.code };
}

function safeText(value, pattern, maxLength = 160) {
  return typeof value === "string" && value.length <= maxLength && pattern.test(value)
    ? value : undefined;
}

function positivePid(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function gatewayStatus(binary) {
  const result = jsonCommand(binary, ["status", "--json"]);
  const value = result.value;
  if (!value) return { code: result.code, state: binary ? "unknown" : "tool_missing" };
  const serving = typeof value.running === "boolean" ? value.running
    : typeof value.serving === "boolean" ? value.serving : undefined;
  return {
    code: result.code,
    state: serving === false ? "not_running" : serving === true ? "running" : "reported",
    running: serving,
    role: safeText(value.role, /^[a-z-]+$/),
    pid: positivePid(value.pid),
    version: safeText(value.version, /^v?\d+\.\d+(?:\.\d+)?(?:[-+][A-Za-z0-9.-]+)?$/),
    address: safeText(value.addr ?? value.address ?? value.listen, /^[A-Za-z0-9.:[\]-]+$/),
  };
}

function bridgeStatus(binary) {
  const result = jsonCommand(binary, ["status", "--json"]);
  const value = result.value;
  if (!value) return { code: result.code, state: binary ? "unknown" : "tool_missing" };
  const active = Array.isArray(value.recovery?.active) ? value.recovery.active : [];
  const knownPhases = new Set(["interrupting", "compacting", "continuing", "watchingContinuation", "completed", "failed", "failed-incomplete"]);
  const phases = [...new Set(active.map((item) => item?.phase).filter((phase) => knownPhases.has(phase)))];
  return {
    code: result.code,
    state: value.running === false ? "not_running" : value.running === true ? "running" : "reported",
    running: typeof value.running === "boolean" ? value.running : undefined,
    compatible: typeof value.compatible === "boolean" ? value.compatible : undefined,
    pid: positivePid(value.pid),
    recovery: { active_count: active.length, phases },
  };
}

function localSpec(spec) {
  if (typeof spec !== "string") return null;
  if (spec.startsWith("file:")) {
    try {
      const url = new URL(spec);
      if (url.host || url.username || url.password || url.search || url.hash) return null;
      return fileURLToPath(url);
    } catch {
      return null;
    }
  }
  if (path.isAbsolute(spec) || spec.startsWith("./") || spec.startsWith("../") || spec.startsWith("~/")) {
    return absolute(spec, spec);
  }
  return null;
}

function pluginReport(pluginDir, pluginsFile) {
  const actual = realpath(pluginDir);
  const report = {
    requested_dir: pluginDir,
    realpath: actual,
    install_id: path.basename(actual),
    directory: entry(actual),
    package_present: fs.existsSync(path.join(actual, "package.json")),
    hooks_present: fs.existsSync(path.join(actual, "context.hooks.mjs")),
    dependencies_ready: false,
    missing_dependencies: [],
    registered: false,
    registrations: [],
  };
  try {
    const packageFile = path.join(actual, "package.json");
    const manifest = JSON.parse(fs.readFileSync(packageFile, "utf8"));
    const requireFromPlugin = createRequire(packageFile);
    for (const name of Object.keys(manifest.dependencies || {})) {
      // Only valid npm package names may appear in the report.
      if (!/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(name)) continue;
      try { requireFromPlugin.resolve(name); }
      catch { report.missing_dependencies.push(name); }
    }
    report.dependencies_ready = report.missing_dependencies.length === 0;
  } catch (error) {
    report.package_code = errorCode(error, "INVALID_PACKAGE_JSON");
  }
  try {
    const config = JSON.parse(fs.readFileSync(pluginsFile, "utf8"));
    for (const plugin of Array.isArray(config.plugins) ? config.plugins : []) {
      const local = localSpec(plugin?.spec);
      if (local && realpath(local) === actual) {
        report.registrations.push({
          spec: local,
          off: plugin.off === true,
          enabled: plugin.off !== true && plugin.enabled !== false,
        });
      }
    }
    report.registered = report.registrations.length > 0;
    report.plugins_file_code = "OK";
  } catch (error) {
    report.plugins_file_code = errorCode(error, "INVALID_PLUGINS_JSON");
  }
  return report;
}

function main() {
  const args = process.argv.slice(2);
  if (!(args.length === 0 || (args.length === 2 && args[0] === "--plugin-dir" && args[1]))) {
    process.stdout.write(`${JSON.stringify({ code: "INVALID_ARGUMENTS", usage: "node probe.mjs [--plugin-dir <path>]" }, null, 2)}\n`);
    process.exitCode = 2;
    return;
  }
  const pluginDir = args.length ? absolute(args[1], args[1])
    : path.join(home, ".local", "share", "xingchi-compact");
  const bundledArchive = fileURLToPath(new URL("../assets/xingchi-compact.tar.gz", import.meta.url));
  const codexHome = absolute(process.env.CODEX_HOME, path.join(home, ".codex"));
  const configHome = absolute(process.env.XDG_CONFIG_HOME, path.join(home, ".config"));
  const stateHome = absolute(process.env.XDG_STATE_HOME, path.join(home, ".local", "state"));
  const runtimeHome = absolute(process.env.XDG_RUNTIME_DIR,
    path.join("/tmp", `magpie-codex-runtime-${typeof process.getuid === "function" ? process.getuid() : "user"}`));
  const instanceId = createHash("sha256").update(codexHome).digest("hex").slice(0, 16);
  const runtimeBase = absolute(process.env.MAGPIE_CODEX_RUNTIME_DIR, path.join(runtimeHome, "magpie-codex"));
  const stateBase = absolute(process.env.MAGPIE_CODEX_STATE_DIR, path.join(stateHome, "magpie-codex"));
  const canonicalSocket = path.join(codexHome, "app-server-control", "app-server-control.sock");
  const names = {
    codex: process.env.MAGPIE_CODEX_CODEX_BIN || "codex",
    magpie: process.env.MAGPIE_CODEX_MAGPIE_BIN || "magpie",
    npm: "npm",
    flock: "flock",
    "magpie-codex": "magpie-codex",
  };
  const binaries = Object.fromEntries(Object.entries(names).map(([key, name]) => [key, findExecutable(name)]));
  const commands = Object.fromEntries(Object.entries(binaries).map(([key, binary]) => [key, {
    available: binary !== null,
    path: binary,
    version: version(binary),
  }]));
  const health = run(binaries.magpie, ["healthcheck"]);
  const nodeMajor = Number(process.versions.node.split(".", 1)[0]);
  const report = {
    schema_version: 1,
    platform: process.platform,
    platform_supported: process.platform === "linux",
    node: { version: process.versions.node, minimum_major: 24, supported: nodeMajor >= 24 },
    commands,
    paths: {
      codex_home: codexHome,
      xdg_config_home: configHome,
      xdg_state_home: stateHome,
      xdg_runtime_dir: runtimeHome,
      magpie_config_dir: path.join(configHome, "magpie"),
      canonical_socket: canonicalSocket,
      bridge_runtime_dir: path.join(runtimeBase, instanceId),
      bridge_state_dir: path.join(stateBase, instanceId),
    },
    canonical_socket: entry(canonicalSocket),
    bundled_archive: { path: bundledArchive, ...entry(bundledArchive) },
    plugin: pluginReport(pluginDir, path.join(configHome, "magpie", "plugins.json")),
    gateway: {
      status: gatewayStatus(binaries.magpie),
      healthcheck: { healthy: health.ok, code: health.code },
    },
    bridge: bridgeStatus(binaries["magpie-codex"]),
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

try {
  main();
} catch (error) {
  process.stdout.write(`${JSON.stringify({ code: errorCode(error) }, null, 2)}\n`);
  process.exitCode = 1;
}
