# Report agent evaluation

Latest run: 2026-12-10, questions 1–5 (`bun run reports:eval 1 2 3 4 5` in `apps/api`).
Details (drafts, tool calls, local flags): `2026-12-10T11-49-46-414Z-local.json`.
These are the agent's drafts **before** the Claude fact-check.

## Results, checked against the PDFs by hand

| Q | Question | Golden check | Against the PDFs |
|---|---|---|---|
| 1 | Funding 2019–2025 | FAIL ("87%") | Correct. All yearly figures match the statement pages; restated years right. "Over 87%" is the agent's own (true) arithmetic. |
| 2 | Gulf Coast | PASS | Mostly correct; 3 overreaches (below). |
| 3 | Game wardens | PASS | One serious error, plus wrong pages and attributions (below). |
| 4 | 2013 and 2011 | PASS | Correct (2014 report p. 8). No statements exist for 2011–2012. |
| 5 | Big Thicket 2020 | PASS | Correct: "Big Thicket" is in none of the 13 reports, and the answer says so. |

Errors found:
- **Q3, serious:** "$2,459,523 spent on Gear Up over FY 2013–2025". That's the FY2025 Gear Up expense line only
  (2025 p. 11). The stories give $8M+ delivered since 2017.
- Q3: "$3 million" cited to 2022 p. 6 (it's p. 7 and p. 19); K-9 cooling vests credited to Gear Up, but TPWF
  funded them in 2016, before Gear Up (2016 p. 11).
- Q2: 5,400 BLIP acres listed as Gulf Coast, but they span Matagorda, Bandera and Val Verde counties (2024 p. 5);
  the billionth hatchery fish (2024 p. 2) is presented as TPWF's impact without a stated TPWF role;
  the whooping crane fact is real but on 2014 p. 7, not the cited 2021 p. 5.

## Conclusions

- The drafts' numbers are real; the errors are scope, attribution and citation pages.
- Golden checks (`scripts/reports/eval.golden.ts`) can't see those errors: they passed Q3 and failed a correct Q1.
  Use them for regressions, not as proof of accuracy.
- The local checker caught the Q3 $2.46M error and the bad citations, but missed the Q2 overreaches; most of its
  "no source found" flags were on correct sentences.
- Keep Claude's fact-check in the live app. In earlier runs (with Claude) it found about 6 issues per draft,
  mostly the scope and attribution kind, while the local checker caught about 27% of them.

## Improvement log (goal: a better fully local workflow)

Method: measure on the question set → find the most common kind of error → fix it at the lowest layer
(data → tool output → deterministic check → prompt → model) → measure again. Drafts vary run to run, so
judge a change on several questions, not one.

### Round 1 (2026-12-10)
Changes:
1. **Field totals show their years.** `get_financials` totals now read "game_wardens: $2,459,523 (FY 2025 only,
   not all of 2013–2025)". Fixes the Q3 "$2.46M over 2013–2025" error at its source.
2. **Numbers must be on the cited page** (`cite-check.ts`). If a cited sentence's numbers are on exactly one
   other returned page, code moves the citation there; otherwise it's reported as a bad citation, which
   triggers the agent's retry and the fact-check. Replaying run 4: flags Q3's "$3 million [2022 p. 6]"
   (it's on 2022 p. 7 / p. 19 / 2023 p. 10).
3. **get_financials shows the rest of the statement**: year-end balance sheet (total assets, liabilities,
   cash and investments), other changes in net assets (2018: Powderhorn conveyed to TPWD, −$33,538,378),
   and the lowest/highest program share across the range (Q1 kept failing on its own "over 87%").
4. **Test set: 18 → 50 questions** (`eval.golden.ts`), new ones checked against the PDFs; Q3 got a trap for the
   $2.46M scope error.
5. `LOCAL_LLM=qwen3.5:9b` overrides the model for comparisons; eval files are named by model.

Note: qwen3.5:35b-a3b is 22 GB on a 10 GB GPU (mostly runs from system RAM, works because only ~3B params
are active per token); qwen3.5:9b (6.6 GB) fits on the GPU.

### Round 1 measurement
- Model comparison on 10 varied questions (1 2 3 4 5 10 20 28 33 43): multi-year financials, region impact,
  the Gear Up scope trap, a missing year, two "not in the reports" questions, a "why" question, the 2018
  conveyance, conflicting figures (Palo Pinto $9M/$10M) and whose money ($1B fund). `--agent-only`.
  Logs: `compare-35b.log`, `compare-9b.log`. (A full 50-question run was started, then stopped in favour of this.)

### Model comparison: qwen3.5:35b-a3b vs qwen3.5:9b (5 questions: 1, 3, 20, 28, 43), checked against the PDFs
Files: `2026-12-10T12-19-36-211Z-agent-qwen3.5_35b_a3b.json`, `2026-12-10T12-21-47-674Z-agent-qwen3.5_9b.json`

| | 35B | 9B |
|---|---|---|
| Golden checks | 3/5 | 4/5 |
| Avg time per question | 26s | 13s |
| Q1 funding 2019–2025 | All figures right; "pages 9 and 11" instead of citations | All figures right; **invented a reason** for 2022 ("multi-year funding"): really a $5.9M investment loss |
| Q3 game wardens | $2.46M correctly "FY2025 only"; **wrongly credits Gear Up with the 2013 K-9 unit and cooling vests** | $2.46M correctly "FY2025 only"; no attribution errors found |
| Q20 2018 net assets | Correct reason; **restatement direction reversed** | Correct reason and restatement figures |
| Q28 Palo Pinto | Correct; $9M→$10M | Correct; "$10M" cited to a page without it (flagged by the citation check) |
| Q43 Houston Zoo | Correct "not in the reports"; one bad citation; speculates "(which could include the Zoo)" | Correct "not in the reports" |

Conclusion: on these 5, the 9B model is at least as accurate and twice as fast, and it fits on the GPU.
Round 1 fixes worked for both: the $2.46M is now correctly "FY 2025 only" and the 2018 drop is explained.
Both lacked investment income in `get_financials` summary mode (only shown with ≤3 years), so neither could
explain 2022 from the data → next fix: always show investment income per year.

### Round 2 (2026-12-10): switched to qwen3.5:9b
Changes: default model → qwen3.5:9b (`app.config.ts`); `get_financials` always shows investment income per year.
Measurement: all 50 questions, `--agent-only`. Log: `round2-9b.log`.
Result: **34/50 golden, 7s/question** (`2026-12-10T12-24-14-824Z-agent-qwen3.5_9b.json`). The 16 failures, checked:

| Cause | Questions | Real error? |
|---|---|---|
| Asked "how much did TPWF invest/raise" and used only the statements, never the reports' own headline totals ("invested over $15M in 2025", "$170M since 1991") | 14, 35, 36, 37 | Yes: misses the figure the reports state; Q37 also **invented "founded in 1996"** (1991) |
| Correct figures but no citations at all | 1, 10, 14 | Unsourced, not wrong |
| The model's own correct arithmetic ($25,067 difference, 877.5% jump, "90–96%") flagged as unverified | 1, 6, 22 | No: Q6's 83.1% share was **wrong** (right: 84.0%) |
| Retry came back as talk about the check, copying the `[YYYY annual report, p. N]` template | 11 | Yes: no answer |
| Search returned list pages, not the one passage with the facts | 47 | Yes: said "no details"; 2016 p. 17 has 1M catfish / 400K trout |
| Summary mode lacks the support split (fundraising vs management) | 23 | Gave the total only |
| Didn't find the other report's figure ($9M vs $10M) | 28 | Partly: one figure, no "reports differ" |
| Golden check too strict (checked against the PDFs) | 29 ("all state parks", no "88"), 32 ($1.5M in 2018 vs $1.4M in 2019), 38 (250,000 and 215,000 acres are printed too) | No |

### Round 3 (2026-12-10): fixes for round 2's causes
- `get_financials` also returns the reports' own organization-wide headline totals for the same years,
  labelled as not statement lines (`reports-headlines.service.ts`).
- `search_reports` also returns the top 5 matching figures (with their flags), since a small model often
  searches once and stops.
- Summary mode shows the support split (fundraising / management).
- Checked arithmetic is accepted (`derived-numbers.ts`): a precise number that is exactly a sum/difference of
  up to 3 verified numbers, a share, or a percent change. Wrong arithmetic (Q6's 83.1%) is still flagged, and
  the answer's note lists the arithmetic. Percent ranges ("90–96%") are parsed as percents.
- An answer with figures but no citations gets a retry.
- Retry: the format complaint quotes a real citation instead of a template; the retry is told not to discuss
  the check; a retry that is worse (more problems, or talks about the check) loses to the first draft.
- Golden: fixed 29, 32, 38 (above). Added questions 51–80 (2012, 2015, 2017, 2018, 2020, 2022, 2024, plus traps:
  other people's money as TPWF's, a year without a statement, "audited", regional spending).
Measurement: all 80 questions. Log: `round3-9b.log`.
Result: **65/80 golden (81%, was 68%), 6s/question** (`2026-12-10T12-36-46-848Z-agent-qwen3.5_9b.json`).
On the first 50: 8 fixed (10, 22, 29, 32, 35, 36, 38, 47), 3 broke (3, 27, 41). Failures, checked:
- Real errors: Q23 called management's $960,957 "management and fundraising" (fundraising is a separate
  $39,709); Q51 said 2012 has no figure (2012 p. 3: raised over $4M); Q3 cited 550 / 268,500 to the wrong page
  (flagged by the cite check); Q1 table still uncited after the retry.
- Minor omissions: Q28 no $9M (2020 report), Q62 no "reports differ", Q75 no T. Boone Pickens, Q27/Q37 one
  missing caveat each, Q9 no "amounts mentioned" caveat, Q6 "$25,000" for $25,067.
- Golden too strict: Q41 ("no financial statements or annual report data for 2026" is right).
- Good: Q37 now says founded 1991, 25th anniversary 2016, and gives the 2017 ($170M) / 2018 ($190M) totals.

### Round 4 (2026-12-10)
- Support lines glossed: "Development (= fundraising)", "Management and General (= management/administration only)".
- Headline totals also match "raised over $X … in 2012"; single-project multi-year figures excluded
  ("$20M from 2008 to 2020 to build the training center").
- An answer with exact figures but no citations gets a code-made line: "Sources (pages that print these
  figures): …", only from pages that print those exact figures.
- Golden Q41 widened.
Measurement: all 80. Log: `round4-9b.log`.
Result: **69/80 (86%)** (`2026-12-10T12-46-12-149Z-agent-qwen3.5_9b.json`); 7 fixed (3, 14, 23, 27, 41, 51, 80), 3 broke (2, 22, 31).
- Q23 now right ($960,957 management, $39,709 fundraising); Q51 now gives 2012's "over $4 million".
- Bug found: the Sources line was made but dropped: `verifyNode` replaced the message only when a citation
  moved (Q1, 6, 11, 31 still uncited).
- Q37 **invented "founded in 1989"** (it's 1991; earlier run said 1996). The year isn't in any tool output.
- Q2 added an invented [2019 p. 9] next to the real [2019 p. 6] for Sartwelle's 453 acres.
- Q22: the wrong cite for $3,761,060 couldn't be moved because the sentence also had its own (correct)
  arithmetic, so no page held "all" its numbers.

### Round 5 (2026-12-10)
- `verifyNode` keeps any text change from `fixCitations` (Sources line included).
- Cite moves judge pages on the numbers some page prints (the answer's arithmetic is the number check's job).
- A citation to a page the tools never returned is dropped when the same sentence has a real one printing its numbers.
- System prompt: TPWF was founded in 1991 (25th anniversary 2016), as the reports say.
Measurement: all 80. Log: `round5-9b.log`.
Result: **71/80 (89%)** (`2026-12-10T12-55-34-083Z-agent-qwen3.5_9b.json`); 5 fixed (1, 2, 6, 22, 31), 3 broke (14, 29, 52).
- Q1/6/31 fixed by the Sources line; Q37 now says founded 1991 / 25th anniversary 2016 / $170M (only "25" from "25th" flagged).
- Q14: page refs in parentheses "(2025 annual report, p. 10)" next to the bracketed cite → flagged (format only).
- Q29: "over 85 state parks (later cited as 88)": muddled; 88 cited to a page without it (flagged).
- Q52: $120M right [2022 p. 11]; a second mention cited to 2017 p. 17 (that page has the $100M goal; flagged).
Next ideas: ignore ordinals ("25th") in the number check; turn "(YYYY annual report, p. N)" into a bracketed cite.

### Round 6 (2026-12-12): extraction accuracy + checker fixes
- New `bun run reports:audit`: every statement line and figure checked against the PDF text.
  All 606 statement amounts are printed in their PDFs. 138 lines (2015–2018, 2022 reports) were
  cited to the wrong page: the balance sheet sits on the facing page. Ingest now stores each line's
  printed page; the balance sheet gets its own cite when it differs (2022: activities p. 21, balance sheet p. 20).
- Restatements now compare total assets, liabilities and cash too (2022 and 2023 were missed;
  FY2024 cash $73,658,426 → $74,047,232 is now flagged). All 8 differences confirmed in the PDFs.
- **Bug: the restatement note said "the later figure is used"; the figures actually come from each
  year's own report.** Note and tool instructions corrected (the model had repeated the false claim).
- 7 fundraising goals were stored as money raised ("TPWF is raising $9 million"): new kind `goal`,
  shown to the model as "GOAL: a fundraising target, not money raised".
- Number check: ordinals ("25th") ignored; "(2018 annual report, p. 9)" becomes a bracketed citation.
Result: **71/80** (`2026-12-12T12-34-29-244Z-agent-qwen3.5_9b.json`); 4 fixed, 4 broke.

### Round 7 (2026-12-12)
- "$50+ million" parsed as $50M (was "$50"); "about $25,000" is as precise as its rounding (±500).
- Restatement notes cite each printed figure's page ("$59,166,681 [2018 annual report, p. 16], $58,999,482 [2019 annual report, p. 9]").
Result: **75/80 (94%)** (`2026-12-12T12-45-28-866Z-agent-qwen3.5_9b.json`); 6 fixed (6, 8, 9, 20, 39, 52), 2 broke (21, 22).
Remaining: Q11 (5.6% missing), Q21 (442 cited to the wrong page), Q22 (restated 2015 quoted without the caveat),
Q28 (doesn't mention the earlier $9M goal next to $10M), Q75 (doesn't name T. Boone Pickens). All caught by the checks.

### Teacher comparison (2026-12-12), `bun run finetune:compare`
55 held-out teacher questions (val.jsonl), 9B agent vs Claude Sonnet with the same tools and prompt
(`teacher-compare-2026-12-12T12-53-27-885Z.json`):
- 0 of 55 answers have a number no tool output supports.
- The teacher's precise figures we also state: 193/423 (46%): the teacher answers are longer and more complete.
- In 25 answers (mostly region questions) the teacher states a limit ours leaves out: "they don't give a
  regional total", "the report doesn't say this money went through TPWF". Ours never says what's missing there.
Next: make the region/figure tools state these limits themselves (deterministic), as get_financials does.

### Round 8 (2026-12-12): region limits stated by the tools
- find_figures / search_reports with a region filter append "WHAT THE REPORTS DON'T SAY": no per-region
  total, not a full list, and whether money went through TPWF (no citation needed for those).
Teacher comparison: figures we also state 214/423 (51%, was 46%); "not in the reports" disagreements 19 (was 25);
answers with unsupported numbers 2 (was 0).
Golden: 73/80 (`2026-12-12T13-05-19-549Z-agent-qwen3.5_9b.json`); 2 fixed (21, 22), 4 broke (3, 6, 13, 52).
Q13 (Panhandle) now states the missing regional total, but cited it as "[2015, 2016, … annual reports]";
the tool note now says to give no citation for these limits (not yet re-measured). Q6: the model's
subtraction was wrong ($24,737 for $25,067) and the check caught it. Q3/Q52: wrong pages, caught.
Run-to-run spread on the 9B is about ±2 questions.
