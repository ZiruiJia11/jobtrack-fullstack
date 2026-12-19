// Serves the Supabase browser SDK from our own origin, at the version in
// package-lock.json, so the service worker can save it for offline use.
import { copyFile, mkdir } from "node:fs/promises";

const root = new URL("../", import.meta.url);
await mkdir(new URL("public/vendor/", root), { recursive: true });
await copyFile(
  new URL("node_modules/@supabase/supabase-js/dist/umd/supabase.js", root),
  new URL("public/vendor/supabase.js", root),
);
