# Writing guide

The reader is a junior developer. They wrote this code with AI help and can run it, but they cannot yet explain it. The map should help them explain it.

## Voice

- Use plain words and short sentences. Explain a term the first time it appears, or put it in the glossary.
- Say what the code does before you say how it does it.
- Be concrete. Name the real function, the real file and the real value, for example "min_score 65, from `templates/criteria.example.yaml:12`".
- Don't use hype words ("powerful", "robust", "seamless"), and don't speculate about intent unless it's marked `guess`.
- Name the pattern when the repo uses one: ports and adapters, dependency injection, a state machine or graph, a repository, caching. Then show where it is, using refs.

## Choosing what goes in

- **Files.** Include the 15–40 files that carry the logic. Skip trivial `__init__` files, generated code, lockfiles and tests unless they teach something.
- **Functions.** Pick the ones a reader must understand to follow a flow, usually 1–5 per file. Use the signature from the survey and write `in`, `out` and `does` from reading the body.
- **Layers.** If the repo declares layers (import-linter, docs, folder names), use those. Otherwise group the files by folder or responsibility, and say so in `big_picture`. Common shapes: ports and adapters (domain / application / infrastructure), a layered API (routes → controllers → services → data access), a UI app (pages/routes → components → hooks/state → API client). In a monorepo, the areas (e.g. `backend`, `web`) usually come first and the layers sit inside them.
  - **Splitting a documented layer.** When the docs name a layer that is too broad to colour a flow usefully (a `lib/` that holds both database queries and business rules, so every stop gets the same colour), split it into sub-layers with ids that keep the documented name (`lib-data`, `lib-rules`), and say in each sub-layer's `role` which documented layer it belongs to. Do not invent layers the code does not show.
- **Glossary.** Add every external library from the manifests that the code actually imports, plus each concept the reader needs (an interface, middleware, a path alias, an ORM migration, server vs client component, …). `why_here` is the important part: why this repo uses it, not what the library is in general. Set `source` to `docs` when you checked it in library docs, and to `code` otherwise.
- **Unknowns.** List what you skipped. Being honest about gaps is part of the map.

## Flows

- **Choosing flows in a big app.** Many routes or actions, but at most 3 traced flows. Pick by: (1) the one the README or the app's main screen is about; (2) one that writes data (create, import, generate), since it crosses the most layers; (3) one that calls an outside service (an API, an AI model, email) or carries a finding. Skip flows that repeat a traced one's shape (another CRUD action). List 3–8 of the ones you skipped in `other_flows`, each with where it starts and why it matters, so the reader can trace them alone.
- Follow the real call path, starting where the user acts: a CLI command, an HTTP route or a scheduled job.
- Each stop is shown as a card with three columns, so fill all of them:
  - **What happens:** 2–5 short bullets (`what` as a list). One fact per bullet, in the form "who does what to what". Name the real function, the real values (limits, thresholds, temperature, formats) and what is saved or returned. Do not pack several facts into one sentence with commas. Keep each bullet short (one sentence, about 25 words at most); if it needs more, it is two facts.
  - **Functions to read:** the chain of calls in this step, up to 4 in call order, each with `in` and `out` in a few words. Qualify the name with its module or class (`rubric.weighted_total`), so the reader knows where to look.
  - **In and out:** `in`/`out` for the stop as a whole, in plain words. Then **If something goes wrong:** `on_fail` as 1–3 bullets, each naming the error and what the program then does.
  - **Worked example** (`example`) on the stop itself only when it computes or transforms something: real numbers or a real input and output. Skip it for steps that just call or show something.
  - A bullet you inferred rather than read can be `{"text": "…", "guess": true}`.
  - Real values come from the committed code and templates, never from the user's private config or data files.
- Speak to the reader ("your profile", "your criteria") when the tool works on their data.
- A term a junior may not know (structured output, middleware, a path alias, a migration) gets a short explanation in the bullet or an entry in the glossary.
- Give each stop a `layer`. The flow line colours each dot by its layer, so the reader can watch the run move through the architecture. Choose the layer where the step's real work happens, not the file that only dispatches it: a graph node in infrastructure that calls a scoring rule in application is an application step.
- If the flow branches, describe the main path and mention the branch in `what`.
- A worked `example` with real numbers (a score computed step by step) teaches more than prose.

### Model stop

This stop is the bar to match. It comes from a hand-made map of another repo, a job-offer scorer:

```json
{"title": "Score with Ollama", "layer": "application",
 "what": [
   "`OllamaScorer.score` sends your profile, your criteria and the offer to the local model at temperature 0, so the same offer gets the same answer.",
   "The answer must match a Pydantic schema: five notes from 0 to 10, each with a reason. `salary` may be null.",
   "`to_ranked` drops the salary note when the offer shows no salary, then `weighted_total` turns the notes into one total from 0 to 100.",
   "The offer is saved in the store as `scored`."],
 "functions": [
   {"name": "OllamaScorer.score", "ref": "…", "in": "posting, profile, criteria", "out": "SubScores"},
   {"name": "daily_steps.to_ranked", "ref": "…", "in": "posting, SubScores", "out": "RankedJob"},
   {"name": "rubric.weighted_total", "ref": "…", "in": "SubScores, weights", "out": "float 0–100"}],
 "in": "Opened offers.", "out": "Ranked offers with their totals.",
 "example": "stack 8, seniority 7, workplace 9, no salary, company size 6 → (40·8 + 20·7 + 20·9 + 8·6) ÷ 88 × 10 = 78.2",
 "on_fail": [
   "The model returns a bad answer: `InvalidScoreError`, the offer is noted and skipped.",
   "Ollama is down: `ScorerUnavailableError` stops the run."]}
```

The language doesn't matter, the shape does. The same bar for a stop in a web API (generic example):

```json
{"title": "Create the order", "layer": "services",
 "what": [
   "`orderService.create` first checks the cart is not empty; an empty cart throws `ValidationError`.",
   "It computes the total from the cart lines: price × quantity, plus 21 % VAT.",
   "`db.order.create` saves the order with status `pending` and returns it with its new `id`."],
 "functions": [
   {"name": "orderService.create", "ref": "…", "in": "userId, cart", "out": "Order"},
   {"name": "pricing.total", "ref": "…", "in": "cart lines", "out": "number (cents)"},
   {"name": "db.order.create", "ref": "…", "in": "order data", "out": "saved Order"}],
 "in": "A valid cart from the controller.", "out": "The saved order, sent back as JSON with status 201.",
 "example": "2 × 1000 + 1 × 500 = 2500 cents; + 21 % = 3025 cents",
 "on_fail": ["Empty cart: `ValidationError` → error middleware → 400.", "Database down: the error reaches the error middleware → 500."]}
```

Compare a thin version of the Score stop, which is not acceptable: `"what": "OllamaScorer asks the model for notes (structured output), then to_ranked computes the total and stores the offer."` It is correct, but the reader can't explain it back.

## Explaining a change (change.json)

The reader is the same junior, but with a different question: "what is going on in my PR, and do I understand it before I commit or ask for review?" Write so they could explain the change back without opening the diff.

- **Start from what the change does for the app**, not from the files. `summary.what` is 2–4 sentences; the `one_liner` is the whole change in one line.
- **One item per change, not per file.** An item is a behaviour ("the strong cut-off moves from 70 to 80", "a new archive action"). Group the small files that serve it. Order items so each makes sense after the previous.
- **Say what was there before and what is there now** with the real values ("`label` needed above 70, now above 80"). For deleted code say what it did and who used it.
- **Keep committed and uncommitted apart** with `block`. When an uncommitted edit changes something a commit already changed, use `both` and say what each version did ("the commit added 5; the edit not committed yet makes it 10").
- **How it connects:** who calls the changed code (from `--query impact`: `affects`, `callers_outside_change`), what it calls, which flow or route it is part of, and what that means for the user ("every report now uses the new cut-off"). Name the real functions.
- **What could break:** only things you can point at (a caller that assumes the old behaviour, a test that checked it, a column the old query read). Do not list generic risks.
- **Double-check = confirmed leads.** Each entry says what you saw, where, and the question for the reader. A lead you could not confirm goes in `unknowns`, or in `double_check` with `guess: true` and the words "not confirmed".
- **Tests:** which tests exercise the changed code (`covering`), and which behaviour has none. Say "no test found by import" instead of "untested": the survey matches imports, not coverage.
- **Questions to ask yourself (2–4):** each answerable from the page and the code, aimed at the intent ("why does the edit change the 5 to a 10?"), never trivia.
- Never judge the work or its author. The page explains and asks; the reader decides.

### Model change

```json
{"title": "The strong cut-off moves from 70 to 80", "block": "committed", "status": "modified",
 "files": ["src/toy/scoring.py"],
 "what": ["`label` returns \"strong\" only when the total is above 80; before it was above 70.",
          "`make_report` calls `label` for every report, so every report uses the new cut-off."],
 "why": "Not stated in the commit message (guess: a higher bar for the strong label).",
 "refs": ["src/toy/scoring.py:6"]}
```

## Exercises (5–8)

Mix the levels:
- **Easy.** Read and find. "Where is min_score read? What happens if you set it to 90?"
- **Medium.** Change and predict. "Add a new criterion. Which files must change? Run the tests."
- **Hard.** Extend. "Add a second implementation of an interface the repo already has (another data source, another payment provider). Which methods must it provide?"

Each exercise has a hint that points to a file and an answer that lets the reader check their work. Prefer exercises that can be checked by running the code or the tests.

## Quiz (8–10)

- Ask about understanding, not trivia. Good questions: "Why does the service receive the repository instead of creating it?" and "Which middleware runs before the handler?" A bad question: "On what line is X?"
- Write 3–4 options. The wrong options should be plausible mistakes.
- `explain` says why the right answer is right and points to a ref.
- Don't try to place the correct answer in a position: the renderer shuffles the options when it builds the page. Write them in whatever order reads naturally.

## Reading order

List 5–10 stops, from the outside in: the entry point, then the composition root, the main flow, the core domain and the adapters. Each `why` is one sentence.
