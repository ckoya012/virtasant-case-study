# Helias AI spend: design infographic

The single-page design infographic for the case study, published as one self-contained HTML file at the repo root: [`../helias-ai-spend-design.html`](../helias-ai-spend-design.html). Scripts, styles, screenshots, logos and the font are all inlined, so it opens offline and can be sent as one attachment.

Built with React 19, Tailwind 4 and shadcn/ui on Radix (dialog, button), in an H&M palette: one red accent (`#E50010`), near-black type, white and warm off-white surfaces, square corners.

It is written for two readers, a VP of Engineering and a Head of Product. It follows the order of the talk: the problem, the architecture, the AWS screenshots, sources, tables and attribution, then leadership's answers, the data checks, risks and decisions. The architecture is complete without a click. Clicking only highlights a path, a table's joins, or enlarges a screenshot; every red plus marks one of those.

```sh
bun install
bun run dev        # http://localhost:5173
bun run icons      # after adding a logo to scripts/icons.mjs
bun run publish    # build and copy to ../helias-ai-spend-design.html
```

Where the content comes from:

| File | Holds |
|---|---|
| `src/sections/architecture.tsx` | the end-to-end diagram, drawn from the Pulumi components; update it when a collector, table tier or stack changes |
| `src/data/content.ts` | sources, tables and keys, team containers, checks, decisions; the acronym rule is at the top |
| `src/data/lake.ts` | figures read from the live lake through Athena, with the date; mostly mock history, and the page says so |
| `src/data/icons.json` | logos extracted from the Iconify `logos` and `simple-icons` sets by `scripts/icons.mjs` |
| `src/assets/aws/` | AWS console screenshots, account number masked |
| `src/assets/dashboard/` | dashboard screenshots, taken against the live lake |

`proseguard check .` from the repo root checks this copy along with the docs.
