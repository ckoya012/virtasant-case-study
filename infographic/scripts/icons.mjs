// Extract only the logos the infographic uses from the Iconify sets (the full sets are megabytes).
import { readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
const sets = {
  logos: require("@iconify-json/logos/icons.json"),
  si: require("@iconify-json/simple-icons/icons.json"),
}
const wanted = {
  logos: [
    "aws-bedrock",
    "aws-lambda",
    "aws-s3",
    "aws-athena",
    "aws-glue",
    "aws-cloudwatch",
    "aws-sns",
    "aws-sqs",
    "aws-kms",
    "aws-iam",
    "aws-eventbridge",
    "aws-secrets-manager",
    "openai-icon",
    "pulumi-icon",
    "python",
    "nextjs-icon",
    "react",
    "github-actions",
    "airflow-icon",
    "dbt-icon",
    "kafka-icon",
    "apache-flink-icon",
    "terraform-icon",
    "aws-redshift",
    "aws-fargate",
    "aws-cloudfront",
    "aws-elb",
    "git-icon",
    "mistral-ai-icon",
  ],
  si: ["googlebigquery", "apachespark"],
}
const out = {}
for (const [set, names] of Object.entries(wanted)) {
  const s = sets[set]
  for (const n of names) {
    const icon = s.icons[n] ?? s.icons[s.aliases?.[n]?.parent]
    if (!icon) throw new Error(`missing ${set}:${n}`)
    out[`${set}:${n}`] = {
      body: icon.body,
      width: icon.width ?? s.width ?? 24,
      height: icon.height ?? s.height ?? 24,
    }
  }
}
out["si:apachespark"].body = out["si:apachespark"].body.replaceAll("currentColor", "#E25A1C") // its brand orange
// Pi has no Iconify logo; these are the paths of dashboard/public/logos/pi.svg.
out["pi"] = {
  body: '<path fill-rule="evenodd" d="M165.29 165.29H517.36V400H400V517.36H282.65V634.72H165.29ZM282.65 282.65V400H400V282.65Z"/><path d="M517.36 400H634.72V634.72H517.36Z"/>',
  width: 800,
  height: 800,
}
// Added with `npx @thesvg/cli add <name>`. Gradient ids are prefixed, because every logo shares the page's ids.
for (const name of [
  "microsoft-azure",
  "azure-ai-foundry",
  "ai-studio-google",
  "vertexai-google",
  "google-cloud",
  "aws",
  "anthropic",
]) {
  const svg = readFileSync(new URL(`./logos/${name}.svg`, import.meta.url), "utf8")
  const [left, top, width, height] = svg
    .match(/viewBox="([^"]+)"/)[1]
    .split(" ")
    .map(Number)
  const inherited = (svg.match(/<svg[^>]*>/)[0].match(/\bfill(-rule)?="[^"]*"/g) ?? [])
    .join(" ")
    .replace('fill="#ffff"', 'fill="currentColor"') // Anthropic ships in white; take the text colour instead.
  const paths = svg
    .replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$|<title>.*?<\/title>/g, "")
    .replace(/id="(\w+)"/g, `id="${name}-$1"`)
    .replace(/url\(#(\w+)\)/g, `url(#${name}-$1)`)
    .replace(/\s*\n\s*/g, " ")
    .trim()
  // Every logo is drawn from 0,0, so one whose viewBox starts elsewhere is moved there.
  const attrs = [inherited, (left || top) && `transform="translate(${-left} ${-top})"`]
    .filter(Boolean)
    .join(" ")
  const body = attrs ? `<g ${attrs}>${paths}</g>` : paths
  out[`thesvg:${name}`] = { body, width, height }
}
writeFileSync(new URL("../src/data/icons.json", import.meta.url), JSON.stringify(out))
console.log(
  Object.keys(out).length,
  "icons,",
  readFileSync(new URL("../src/data/icons.json", import.meta.url)).length,
  "bytes",
)
