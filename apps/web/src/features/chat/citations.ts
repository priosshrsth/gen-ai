// Report citations ("[2025 annual report, p. 11]", or several in one bracket separated by ";")
// become links to that page of the PDF, served by the API at /reports/pdf/<year>#page=<n>.
// Page numbers in citations are PDF page numbers, which is what #page= uses.

const CITE_BLOCK = /\[([^\]]+)\](?!\()/g;
const CITE = /(\d{4}) annual report, pp?\. (\d+)/g;

export function linkCitations(markdown: string, apiUrl: string): string {
  return markdown.replace(CITE_BLOCK, (block: string, inner: string) => {
    if (!CITE.test(inner)) return block;
    CITE.lastIndex = 0;
    const linked = inner.replace(
      CITE,
      (cite: string, year: string, page: string) =>
        `[${cite}](${new URL(`/reports/pdf/${year}`, apiUrl).href}#page=${page})`,
    );
    return `\\[${linked}\\]`;
  });
}
