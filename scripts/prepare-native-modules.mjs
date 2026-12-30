// Stage the Claude Agent SDK outside ASAR for the packaged app.
// The bundled OpenMausBot server loads @anthropic-ai/claude-agent-sdk from
// <resources>/duckdb/node_modules (server/data/engine.ts: nativeRequire).
// pnpm links the package into node_modules/@anthropic-ai, so copy the real
// files (no symlinks) into vendor/openmausbot/dist-native/duckdb, which
// electron-builder ships as Resources/duckdb.
import { cpSync, existsSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "vendor", "openmausbot", "node_modules", "@anthropic-ai", "claude-agent-sdk");
const destRoot = join(root, "vendor", "openmausbot", "dist-native", "duckdb");
const dest = join(destRoot, "node_modules", "@anthropic-ai", "claude-agent-sdk");

if (!existsSync(source)) {
  console.error(`prepare-native-modules: ${source} is missing. Run "npm run build:omb" first.`);
  process.exit(1);
}
const real = realpathSync(source);
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(real, dest, { recursive: true, dereference: true });
const version = JSON.parse(await import("node:fs").then((fs) => fs.readFileSync(join(dest, "package.json"), "utf8"))).version;
console.log(`prepare-native-modules: staged @anthropic-ai/claude-agent-sdk@${version} -> ${dest}`);
