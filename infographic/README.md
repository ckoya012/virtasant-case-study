# Helias AI spend: design infographic

The single-page design infographic for the case study, published as one self-contained HTML file at the repo root: [`../helias-ai-spend-design.html`](../helias-ai-spend-design.html). Scripts, styles, screenshots, logos and the font are all inlined, so it opens offline and can be sent as one attachment.

Built with React 19, Tailwind 4 and shadcn/ui on Radix primitives (tooltip, hover card, toggle group, slider, dialog), in an H&M palette: one red accent (`#E50010`), near-black type, white and warm off-white surfaces, sharp corners.

```sh
bun install
bun run dev        # http://localhost:5173
bun run publish    # build and copy to ../helias-ai-spend-design.html
```

Where the content comes from:

| File | Holds |
|---|---|
| `src/data/live.json` | the org tree and every per-app resource name, as deployed on AWS, Azure, GCP, OpenAI and Claude (names only, no ids); refresh it from a provider inventory when the estate changes |
| `src/data/content.ts` | sources, decisions, Great Expectations frames and the other short copy |
| `src/data/icons.json` | the logos used, extracted from the Iconify `logos` and `simple-icons` sets by `bun run icons` (`scripts/icons.mjs`) |
| `src/assets/shots/` | dashboard screenshots (sample mode) |
