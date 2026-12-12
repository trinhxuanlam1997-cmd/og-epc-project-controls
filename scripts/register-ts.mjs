/**
 * Lets plain `node` run project TypeScript scripts (Node's built-in type stripping):
 * maps "@/..." to "src/..." and resolves extensionless imports to .ts/.tsx/index.ts.
 * Usage: node --import ./scripts/register-ts.mjs scripts/<script>.mts
 */
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = new URL("../src/", import.meta.url);
const CANDIDATES = [".ts", ".tsx", "/index.ts"];

function findTsFile(url) {
  const path = fileURLToPath(url);
  if (existsSync(path) && statSync(path).isFile()) return url;
  for (const ext of CANDIDATES) {
    if (existsSync(path + ext)) return pathToFileURL(path + ext).href;
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    let target = null;
    if (specifier.startsWith("@/")) {
      target = findTsFile(new URL(specifier.slice(2), SRC).href);
    } else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      target = findTsFile(new URL(specifier, context.parentURL).href);
    }
    if (target && /\.tsx?$/.test(target)) {
      return { url: target, format: "module-typescript", shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
