import { build } from "esbuild";
await build({ entryPoints: ["one/src/main.tsx"], bundle: true, format: "esm", target: "chrome108", jsx: "automatic", minify: true,
  define: { "process.env.NODE_ENV": '"production"' }, outfile: "../ui/One/app.js", logLevel: "warning" });
