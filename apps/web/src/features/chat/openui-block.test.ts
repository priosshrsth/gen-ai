import { expect, test } from "bun:test";

import { inOrder } from "./openui-block";

// OpenUI's own picking (react-components paletteUtils getDistributedColors), copied to check against.
function distributed(colors: string[], count: number): string[] {
  const n = colors.length;
  const mid = Math.floor(n / 2);
  const at = (i: number) => colors[((i % n) + n) % n] ?? "";
  if (count === 1) return [at(mid)];
  if (count === 2) return [at(Math.max(mid - 1, 0)), at(Math.min(mid + 1, n - 1))];
  const offset = Math.floor((count - 1) / 2);
  return Array.from({ length: count }, (_, i) => at(mid + (i - offset)));
}

test("series and slices get the palette in order, whatever the count", () => {
  const all = ["blue", "orange", "aqua", "yellow", "magenta", "green"];
  for (let n = 1; n <= 6; n++) expect(distributed(inOrder(all, n), n)).toEqual(all.slice(0, n));
});
