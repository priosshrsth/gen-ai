# Docling

Converts report PDFs to Markdown with their tables as Markdown tables, as a first pass for reports
whose layout the extractor doesn't know yet (a new client's reports).

    bun run reports:docling            # data/tpwf/pdf/*.pdf → data/tpwf/docling/*.md

- Its own uv project (`pyproject.toml`, `uv.lock`), so Docling and PyTorch stay out of the global
  tools; `uv run` creates `.venv` here on first use.
- `--no-ocr`: these PDFs carry real text. OCR would also download its models from modelscope.cn.
- On the 13 TPWF reports (2026-12-13), every one of the 399 stored statement figures appeared in
  the output, 392 of them inside tables. Treat it as a first pass: figures still get checked
  against the PDF page they're cited to.
- The output is derived from TPWF's documents, so it's git-ignored like the PDFs.
