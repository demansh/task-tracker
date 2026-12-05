import { build, context } from "esbuild";

const isWatch = process.argv.includes("--watch");
const shouldMinify = !isWatch;

const targets = [
  {
    entryPoints: ["src/extension.ts"],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node20",
    outfile: "dist/extension.js",
    external: ["vscode"],
    sourcemap: true,
    minify: shouldMinify,
  },
  {
    entryPoints: ["src/webview/main.ts"],
    bundle: true,
    platform: "browser",
    format: "iife",
    target: "es2022",
    outfile: "dist/webview.js",
    sourcemap: true,
    minify: shouldMinify,
  },
];

try {
  if (isWatch) {
    for (const options of targets) {
      await (await context(options)).watch();
    }
    console.log("watching…");
  } else {
    await Promise.all(targets.map((options) => build(options)));
  }
} catch (error) {
  console.error(error);
  process.exit(1);
}
