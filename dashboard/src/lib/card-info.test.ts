import { expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { CARD_INFO } from "./card-info"

test("every card in every view has an info description, and none is left over", () => {
  const dir = join(import.meta.dir, "../components/views")
  const ids = readdirSync(dir)
    .filter((f) => f.endsWith(".tsx"))
    .flatMap((f) =>
      [...readFileSync(join(dir, f), "utf-8").matchAll(/<Card\b[^>]*?\bid="([^"]+)"/gs)].map(
        (m) => m[1],
      ),
    )
  expect(ids.length).toBeGreaterThan(30)
  expect(ids.filter((id) => !(id in CARD_INFO))).toEqual([])
  expect(Object.keys(CARD_INFO).filter((id) => !ids.includes(id))).toEqual([])
})
