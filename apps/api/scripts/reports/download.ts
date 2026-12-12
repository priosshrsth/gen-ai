// Downloads the annual report PDFs listed in data/tpwf/reports.json into data/tpwf/pdf/.
// The PDFs are TPWF's documents, so the repository links to them instead of copying them.
//
//   bun run reports:download          only the missing ones
//   bun run reports:download --force  all of them again
import { mkdir } from "node:fs/promises";

import { DATA_DIR, loadSources } from "./sources";

const force = process.argv.includes("--force");
await mkdir(`${DATA_DIR}/pdf`, { recursive: true });

for (const { year, file, url } of await loadSources()) {
  const path = `${DATA_DIR}/pdf/${file}`;
  if (!force && (await Bun.file(path).exists())) {
    console.info(`${year}: have ${file}`);
    continue;
  }
  const res = await fetch(url);
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !/pdf|octet-stream/i.test(type)) {
    console.error(`${year}: ${url} → HTTP ${res.status} (${type || "no type"}); skipped`);
    process.exitCode = 1;
    continue;
  }
  await Bun.write(path, res);
  console.info(`${year}: downloaded ${file}`);
}
