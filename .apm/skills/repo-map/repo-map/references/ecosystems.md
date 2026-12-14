# Ecosystem notes

Things a junior often doesn't know, by ecosystem. Use them as a checklist of what to explain, but only when this repo actually does it. Check each claim in the code, and in the docs tool if one is available. These notes are not facts about this repo.

## Any stack
- **Entry and wiring:** what starts the program (a manifest script, `main`), and where objects are created and connected (the composition root).
- **Configuration:** where settings come from (env files, config files) and what happens when one is missing. Never copy the values.
- **Errors:** where they are raised, where they are caught, and what the user finally sees (message, status code, exit code).
- **Data:** where the schema lives, how it changes (migrations), how starting data gets in (seed), and which code talks to the database.
- **Generated code:** files produced by a tool (ORM clients, API types). Point at the source they are generated from, and say which command regenerates them.

## Node / TypeScript (Express, Fastify, Nest, Next.js, …)
- **Module resolution:** path aliases such as `@/x` come from `tsconfig`/`jsconfig` `paths`. A `.js` extension in a TS import is normal with NodeNext. Barrel files (`index.ts` that only re-export) hide where things really live.
- **Running TS:** `tsx`/`ts-node` run TS directly in development; `tsc` builds to `dist/` for production. The `scripts` in `package.json` say which.
- **HTTP pipeline:** middleware runs in the order it is registered. Error middleware has 4 parameters and comes last. Routers are mounted under a prefix (`app.use("/api/x", router)`). `router.param` runs before matching handlers.
- **Async errors:** whether a rejected promise reaches the error middleware depends on the framework and its version. Check it instead of assuming.
- **Types vs runtime:** TypeScript types disappear at runtime, so request bodies are not validated unless code (or a library like zod) checks them. Declaration merging (`declare global` / `*.d.ts`) adds fields to library types.
- **Next.js:** the folder path under `app/` is the URL, and `page`, `layout` and `route` are special file names. Components are server components unless the file starts with `"use client"`. `"use server"` marks server actions: every exported function in such a file is a public endpoint the browser can call, so each one must check the user itself (a page that hides the button is not a check). `middleware.ts` runs before matching requests; Next.js 16 renamed it to `proxy.ts`.
- **Monorepos:** a workspace file (`pnpm-workspace.yaml`, `workspaces` in `package.json`) lists the packages. Each package has its own dependencies and scripts.

## Python
- **Packaging:** `pyproject.toml` declares dependencies and console scripts (`name = "pkg.module:function"`). A `src/` layout means the package lives under `src/`.
- **Interfaces:** `typing.Protocol` defines an interface by shape, not by inheritance. Pydantic models validate data at runtime.
- **Async:** `async def` needs an event loop. Mixing sync and async code (threads, `run_in_executor`) is worth explaining.

## Databases and ORMs (Prisma, Drizzle, SQLAlchemy, Django ORM, Supabase, …)
- **Schema file vs migrations vs seed:** what each one is for and which command applies it.
- **Lookups:** what a "find one" call returns when nothing matches (null or an error), and where the code turns that into a 404.
- **Uniqueness:** constraints in the schema versus checks done in code. Code-only checks can race.
- **Supabase:** row-level security (RLS) policies decide who can read or write each row. Client code using the anon key relies on them. `survey --query schema` lists, per table, whether RLS is on and which policies exist; a table with RLS on and no policy for an operation refuses it. With `@supabase/ssr`, a middleware refreshes the session (the docs call it mandatory).

## Go, Rust, Java and others
- **Entry:** `main` packages and functions, `cmd/<name>/main.go`, `src/main.rs`, the class with `main`.
- **Interfaces and errors:** Go interfaces are satisfied implicitly and errors are returned values. Rust uses `Result` and `?`. Java uses checked exceptions.
