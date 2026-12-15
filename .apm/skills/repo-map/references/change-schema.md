# change.json schema ("explain my changes")

`render.py <repo> --change` reads `<repo>/.repo-map/change.json` and writes `.repo-map/change.html`. The refs rules are the same as in `map-schema.md` (a ref is `path`, `path:line` or `path:start-end`, from the repo root; it must exist in the **working tree**; a function's ref is its declaration line; `guess: true` on anything inferred).

Important differences from the full map:
- Refs point at the code **as it is now**. Code that was removed has no line: describe it in text and set `"removed": true` on the item. Do not write `path:line` for a deleted file (the renderer fails it).
- The top-level keys `files`, `flows`, `changes` and `overview` are not used here (they belong to the full map). Changes go in `items`.
- Cover every changed file: `changes.py` lists them, and the renderer warns about any file no item mentions. Small related files may share one item.

```jsonc
{
  "kind": "change",                       // (req) exactly this
  "meta": {                               // (req)
    "title": "Changes on `staging`",      // (req)
    "one_liner": "Adds the archive action and a notes table",   // (req) the whole change in one line
    "commit": "<head sha>",               // (req) range.head_sha from change-survey.json
    "branch": "staging",                  // null on a detached HEAD
    "base": "main",                       // what it was compared against (range.base)
    "dirty": true,                        // true when there are uncommitted changes
    "generated": "2026-12-08",
    "built_with": "changes.py (python-ast, js-reader)"
  },
  "range": {                              // (req) copy from change-survey.json → range
    "line": "Compared `staging` against `main` (merge-base 27f0f6f): ...",   // (req) copy it as it is
    "how": "closest",                     // closest | explicit | only-uncommitted | pr | since-pr
    "note": "...",                        // copy range.note when there is one (shown for pr / since-pr)
    "pr": {"number": 44, "title": "...", "url": "https://github.com/...", "state": "OPEN",
           "checks": [{"name": "ci", "result": "success"}]},   // only for --pr: copy it as it is (the page shows it)
    "commits": [{"sha": "b751941", "subject": "feat: bonus"}]   // the real commits (not empty, not merges)
  },
  "summary": {                            // (req)
    "what": "2–4 plain sentences: what the change does for the user or the app.",   // (req)
    "why": "Why it was done: from commit messages, the PR or issue text the user gave you, or marked guess.",
    "guess": false
  },
  "items": [                              // (req) one per change, in the order a reader should take them
    {"title": "New `archiveCompany` action",          // (req)
     "block": "uncommitted",              // committed | uncommitted | both (a file in commits AND edited again)
     "status": "added",                   // added | modified | deleted | renamed
     "files": ["src/app/companies/actions.ts"],       // changed files this item covers
     "what": ["2–5 bullets, one fact each, plain words."],      // (req)
     "why": "Optional: why this change.",
     "functions": [{"name": "archiveCompany", "ref": "src/app/companies/actions.ts:9", "in": "company id", "out": "the id"}],
     "refs": ["src/app/companies/actions.ts:9-12"],   // (req unless removed) the new lines
     "removed": false,                    // true for deleted code (then refs may be empty)
     "guess": false}
  ],
  "connections": [                        // how the change connects to the rest
    {"title": "`label` is used by the report", "what": ["Who calls it, what it calls, which flow it sits in."], "refs": ["src/toy/report.py:6"]}
  ],
  "could_break": [{"text": "What could stop working, and why.", "refs": ["src/toy/report.py:6"]}],
  "double_check": [                       // leads from the survey you CONFIRMED in the code (never copy a lead unread)
    {"title": "New action has no login check", "kind": "auth",   // kind: auth | rls | untested | callers | removed | dependency | overlap | other; optional severity: bug | risk | smell (shown first when present)
     "severity": "risk",                  // optional: security | bug | risk | smell (colours the tag)
     "what": ["What you saw and why it matters."], "refs": ["src/app/companies/actions.ts:9"], "guess": false}
  ],
  "tests": ["Which tests cover the change, and which behaviour has none."],
  "ask_yourself": [{"q": "A question the reader can answer after understanding the change.", "hint": "Where to look.", "refs": []}],
  "unknowns": ["What you did not read or could not confirm."]
}
```

Order of the page: Summary → What changed (grouped by `block`) → How it connects → Double-check → Tests → Ask yourself → Gaps. Sections with no data are hidden.
