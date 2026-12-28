import { chmodSync, copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";

const args = process.argv.slice(2).filter((arg) => arg !== "--");
const command = args.find((arg) => !arg.startsWith("-")) ?? "dev";
const isReleaseBuild = command === "build";

function optionValue(argv, name) {
  const inline = argv.find((arg) => arg.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const index = argv.indexOf(name);
  if (index !== -1 && argv[index + 1] && !argv[index + 1].startsWith("-")) return argv[index + 1];
  return null;
}

function hostTriple() {
  if (process.platform === "darwin" && process.arch === "arm64") return "aarch64-apple-darwin";
  if (process.platform === "darwin" && process.arch === "x64") return "x86_64-apple-darwin";
  if (process.platform === "win32" && process.arch === "x64") return "x86_64-pc-windows-msvc";
  if (process.platform === "win32" && process.arch === "arm64") return "aarch64-pc-windows-msvc";
  throw new Error(`Unsupported packaging platform: ${process.platform} ${process.arch}`);
}

function parsePort(value, name) {
  const port = Number.parseInt(value, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} must be an integer between 1 and 65535`);
  }
  return port;
}

function portHasListeningProcess(port) {
  if (process.platform === "win32") {
    try {
      const output = execFileSync("netstat", ["-ano", "-p", "TCP"], { encoding: "utf8" });
      return output.split(/\r?\n/).some((line) =>
        /LISTENING/i.test(line) && new RegExp(`:${port}\\s`).test(line),
      );
    } catch {
      return null;
    }
  }
  try {
    execFileSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN"], {
      stdio: "ignore",
    });
    return true;
  } catch (error) {
    if (error?.status === 1) return false;
    return null;
  }
}

async function isPortAvailable(port) {
  const listening = portHasListeningProcess(port);
  if (listening !== null) return !listening;
  // Fallback for environments without lsof/netstat. Some restricted shells
  // reject bind probes with EPERM, which is treated as unknown and left to
  // Vite/Tauri to report instead of marking every port unavailable.
  return true;
}

async function selectPort({ override, start, end, label, reserved = [] }) {
  if (override) {
    const port = parsePort(override, label);
    if (reserved.includes(port) || !(await isPortAvailable(port))) {
      throw new Error(`${label} ${port} is already in use`);
    }
    return port;
  }
  const first = parsePort(String(start), `${label} start`);
  const last = parsePort(String(end), `${label} end`);
  if (last < first) throw new Error(`${label} end must be greater than or equal to start`);
  for (let port = first; port <= last; port += 1) {
    if (reserved.includes(port)) continue;
    if (await isPortAvailable(port)) return port;
  }
  throw new Error(`No available ${label} port in ${first}-${last}`);
}

const requestedTarget = optionValue(args, "--target");
const targetTriple = requestedTarget ?? hostTriple();
const executableSuffix = targetTriple.includes("windows") ? ".exe" : "";
const profile = isReleaseBuild ? "release" : "debug";
const artifactDir = requestedTarget
  ? join("src-tauri", "target", requestedTarget, profile)
  : join("src-tauri", "target", profile);

const cargoArgs = ["build", "--manifest-path", "src-tauri/Cargo.toml", "--bin", "codex-launcher", "--bin", "codex-gateway"];
if (requestedTarget) cargoArgs.push("--target", requestedTarget);
if (isReleaseBuild) cargoArgs.push("--release");

const binariesDir = join("src-tauri", "binaries");
mkdirSync(binariesDir, { recursive: true });
for (const name of ["codex-launcher", "codex-gateway"]) {
  const sidecarPath = join(binariesDir, `${name}-${targetTriple}${executableSuffix}`);
  if (!existsSync(sidecarPath)) {
    // build.rs checks these paths while compiling the sidecar package, before this script can copy the real binaries.
    writeFileSync(sidecarPath, "");
    chmodSync(sidecarPath, 0o755);
  }
}

console.log(`Preparing ${profile} sidecar for ${targetTriple}…`);
execFileSync("cargo", cargoArgs, { stdio: "inherit" });

for (const name of ["codex-launcher", "codex-gateway"]) {
  const source = join(artifactDir, `${name}${executableSuffix}`);
  const destination = join(binariesDir, `${name}-${targetTriple}${executableSuffix}`);
  if (!existsSync(source)) throw new Error(`Sidecar build completed without producing ${source}`);
  copyFileSync(source, destination);
  chmodSync(destination, 0o755);
}

let devFrontendPort = null;
let devGatewayPort = null;
if (command === "dev") {
  devFrontendPort = await selectPort({
    override: process.env.RCODEX_DEV_PORT,
    start: process.env.RCODEX_DEV_PORT_START ?? "5173",
    end: process.env.RCODEX_DEV_PORT_END ?? "5199",
    label: "R Codex dev frontend",
  });
  devGatewayPort = await selectPort({
    override: process.env.RCODEX_GATEWAY_PORT,
    start: process.env.RCODEX_GATEWAY_PORT_START ?? "43124",
    end: process.env.RCODEX_GATEWAY_PORT_END ?? "43149",
    label: "R Codex dev Gateway",
    reserved: [devFrontendPort],
  });
  console.log(`Using dev frontend http://localhost:${devFrontendPort} and Gateway port ${devGatewayPort}`);
}

const tauriBin = process.platform === "win32"
  ? join("node_modules", ".bin", "tauri.cmd")
  : join("node_modules", ".bin", "tauri");
const tauriArgs = [...args];
const tauriEnv = { ...process.env };
let temporaryDevConfig = null;
if (command === "dev") {
  tauriEnv.RCODEX_DEV_PORT = String(devFrontendPort);
  tauriEnv.RCODEX_GATEWAY_PORT = String(devGatewayPort);
  // `--config` values are merged in order. Remove stale environment config so
  // the generated final overlay remains the single source of the devUrl.
  delete tauriEnv.TAURI_CONFIG;
  if (!optionValue(tauriArgs, "--config")) {
    tauriArgs.push("--config", "src-tauri/tauri.dev.conf.json");
  }
  temporaryDevConfig = join(tmpdir(), `rcodex-tauri-dev-${process.pid}.json`);
  writeFileSync(
    temporaryDevConfig,
    JSON.stringify({
      build: {
        devUrl: `http://localhost:${devFrontendPort}`,
      },
    }),
  );
  // This is deliberately the last config argument. Tauri merges config files
  // in order, so the generated devUrl wins over tauri.conf.json and any
  // earlier dev override.
  tauriArgs.push("--config", temporaryDevConfig);
}
if (isReleaseBuild) {
  // A live `tauri dev` leaves TAURI_CONFIG in the environment. If a production
  // build inherits it, the binary ships with io.rcodex.dev and wakes the Dev app.
  delete tauriEnv.TAURI_CONFIG;
  delete tauriEnv.RCODEX_GATEWAY_PORT;
  if (process.platform === "win32" && !optionValue(tauriArgs, "--bundles")) {
    tauriArgs.push("--bundles", "nsis");
  }
}
try {
  execFileSync(tauriBin, tauriArgs, {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: tauriEnv,
  });
} finally {
  if (temporaryDevConfig) {
    rmSync(temporaryDevConfig, { force: true });
  }
}
