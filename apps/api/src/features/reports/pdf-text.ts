import { $ } from "bun";

// Text of each PDF page, with poppler's pdftotext (`pacman -S poppler`). pdftotext separates pages
// with a form feed (\f).
//   "raw": reading order. Best for prose: two side-by-side columns come out one after the other.
//   "layout": keeps columns lined up. Best for financial tables, but interleaves side-by-side text.
export async function pdfPages(path: string, mode: "raw" | "layout" = "raw"): Promise<string[]> {
  const flag = mode === "layout" ? "-layout" : "-raw";
  const text = await $`pdftotext ${flag} -enc UTF-8 ${path} -`.quiet().text();
  const pages = text.split("\f");
  if (pages.at(-1)?.trim() === "") pages.pop();
  return pages.map((page) => cleanText(page, mode));
}

function cleanText(page: string, mode: "raw" | "layout"): string {
  const lines = page.split("\n").map((line) => line.replace(/\s+$/, ""));
  const text = lines.join("\n").replace(/\n{3,}/g, "\n\n");
  // Layout mode needs its runs of spaces: they are what line the numbers up in columns.
  return (mode === "raw" ? text.replace(/[\t  ]+/g, " ") : text.replace(/\t/g, "    ")).trim();
}
