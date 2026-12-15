# map.json schema

`render.py` reads `<repo>/.repo-map/map.json`. Fields marked (req) are required; everything else is optional and its section is hidden when empty.

## Refs

A ref is `"path"`, `"path:line"` or `"path:start-end"`, path relative to the repo root. A bare path (no line) is fine for whole files, notebooks and config templates; use a line whenever you point at a specific thing.
- `render.py` checks the file exists and the line(s) are inside it.
- It also checks any `path.ext:line` written inside prose, so do not write a file:line you have not verified. Prose refs need the full path from the repo root too: `actions.ts:12` fails even when only one file has that name.
- Put refs on the thing they prove: a stop's refs are where that step happens.
- A function's `ref` is its **declaration line**: the line with `def`, `function`, `func`, `fn` or `const name =`, not a line inside its body and not the line that calls it. `render.py` checks that the name appears within 4 lines of the ref, so a body line or a drifted line fails. To point at a line inside a function, put it in `refs`, not in the function's `ref`.

Any object may carry `"guess": true` → shown with a "guess" badge. Use it for anything you inferred rather than read.

## Top level

```jsonc
{
  "meta": {                         // (req)
    "title": "job-helper",          // (req)
    "one_liner": "CLI that finds LinkedIn offers and scores them with a local LLM",  // (req)
    "commit": "1054648…",           // (req) git rev-parse HEAD
    "branch": "staging",            // null on a detached HEAD
    "dirty": false,                 // uncommitted changes at map time
    "previous_commit": null,        // set in update mode
    "generated": "2026-12-07",
    "languages": "TypeScript (Node 22), Python 3.12",
    "built_with": "survey (js-reader + ctags) · docs: Context7"   // tools used: how deep the map could go
  },
  "overview": {
    "what_it_does": "2–4 plain sentences.",            // (req)
    "how_to_run": ["pnpm dev", {"cmd": "pnpm prisma generate", "guess": true, "note": "needed before the first run"}],
    "big_picture": "How the pieces fit, 3–6 sentences. Name the architecture style if there is one."
  },
  "layers": [                        // groups of files; for non-layered repos use folders/areas.
                                     // Files outside the architecture's layers get their own groups:
                                     // "entry" (CLI/main/notebooks), "root" (composition root),
                                     // "config" (templates, settings), "scripts" (shell/dev tools)
    {"id": "domain", "name": "Domain", "role": "Pure business rules; imports nothing else.",
     "may_import": ["shared"], "kind": "logic"},   // kind (opt): entry | logic | data | infra | test → the band's icon
                                                 // the layer diagram's arrows are computed from the survey graph;
                                                 // never write edges, counts or the diagram by hand
  ],
  "files": [                         // (req) the files that matter; skip trivial __init__/config
    {"path": "src/x/scoring.py", "layer": "domain",
     "job": "One sentence: what this file is responsible for.",
     "functions": [
       {"name": "weighted_total", "ref": "src/x/scoring.py:31",
        "signature": "def weighted_total(scores: dict[str, int], weights: Weights) -> float",
        "in": "per-criterion scores 0–100 and the weights",
        "out": "one number 0–100",
        "does": "Multiplies each score by its weight and adds them up."}
     ],
     "uses": ["src/x/models.py"],     // optional: render.py fills uses/used_by from the survey
     "used_by": ["src/x/score_step.py"]}  //   from survey.json when you leave them out
  ],
  "contracts": [                     // interfaces/ports/abstract classes and who implements them
    {"name": "JobSource", "ref": "src/x/ports.py:98", "purpose": "Where offers come from.",
     "implementations": [{"name": "LinkedInSource", "ref": "src/x/linkedin/source.py:40"}]}
  ],
  "flows": [                         // (req) 1–3
    {"id": "daily", "title": "A daily run", "trigger": "uv run job-helper",
     "stops": [                      // 5–12, in execution order
       {"title": "Search", "layer": "infrastructure",   // layer id → coloured tag on the card
        "what": [                                       // 2–5 bullets; a plain string also works.
                                                        // A bullet may be {"text": "…", "guess": true}
          "Types each keyword into LinkedIn's search box.",
          "Reads the result cards with `CARDS_SCRIPT`."],
        "refs": ["src/x/graph.py:120-138"],             // shown as "Code"
        "functions": [                                  // "Functions to read": the call chain, up to 4, in order
          {"name": "search_node", "ref": "src/x/graph.py:120", "in": "criteria", "out": "list of cards"}],
        "in": "Criteria (keywords, location).",         // "In and out" for the whole stop;
        "out": "Raw cards, not yet filtered.",          //   defaults to first fn.in / last fn.out
        "example": "Optional worked example for THIS stop: real numbers or input → output.",
        "on_fail": [                                    // "If something goes wrong"; list or string; items may be {"text","guess"}
          "Not logged in: LoginRequiredError, the run stops.",
          "Risk signal (captcha): RunBlockedError, runs blocked for 24 h."]}
     ],
     "example": "Optional example for the whole flow, shown on the last stop."}
  ],
  "other_flows": [                   // flows you did not trace (big apps); shown as a table under the flows
    {"title": "Archive a company", "ref": "src/app/companies/actions.ts:29",   // (req) title and ref = where it starts
     "why": "Same shape as Create company; a good one to trace yourself."}
  ],
  "glossary": [                      // (req) every library/tool/concept a junior may not know
    {"term": "LangGraph", "kind": "library",       // library | tool | concept | pattern | language
     "source": "docs", "docs": "langgraph 0.6",    // "docs" = checked in library docs (tool + version); "code" = from the repo only
     "what": "What it is, in one or two sentences.",
     "why_here": "Why THIS repo uses it (with ref).",
     "refs": ["src/x/graph.py:230"]}
  ],
  "findings": [                      // bugs / risks / smells noticed while reading (optional, but list what you saw)
    {"title": "Multi-word names never match the filter", "severity": "bug",   // bug | risk | security | smell
     "what": "The filter turns \"united kingdom\" into \"UnitedKingdom\", but the data stores \"United Kingdom\".",
     "why": "Users get an empty list with no error.", "refs": ["src/x/utils.ts:31"]}
  ],
  "reading_order": [                 // (req) 5–10 files to read, in order
    {"ref": "src/x/cli.py:1", "why": "Start where the user starts."}
  ],
  "exercises": [                     // (req) 5–8
    {"title": "Change a weight", "level": "easy",  // easy | medium | hard
     "task": "What to do.", "hint": "Where to look.", "answer": "What should happen / solution sketch.",
     "refs": ["templates/criteria.example.yaml:1"]}
  ],
  "quiz": [                          // (req) 8–10; the renderer shuffles the options
                                     // when building the page, so write them in any order
    {"q": "Which node runs right after dedupe?", "options": ["score", "card_filter", "write"],
     "answer": 1, "explain": "Why, with ref.", "refs": ["src/x/graph.py:225"]}
  ],
  "changes": [                       // update mode only
    {"title": "Mem0 memory of scored offers", "commits": ["d894b83"],
     "what": "What it adds and where it plugs in.", "why": "The problem it solves.",
     "refs": ["src/x/memory.py:1"]}
  ],
  "unknowns": [                      // what you did not read or could not confirm
    "Did not read tests/; behaviour under network errors not verified."
  ]
}
```
