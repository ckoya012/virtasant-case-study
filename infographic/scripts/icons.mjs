// Extract only the logos the infographic uses from the Iconify sets (the full sets are megabytes).
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sets = { logos: require("@iconify-json/logos/icons.json"), si: require("@iconify-json/simple-icons/icons.json") };
const wanted = {
  logos: ["aws", "aws-bedrock", "aws-lambda", "aws-s3", "aws-athena", "aws-glue", "aws-cloudwatch", "aws-sns",
    "aws-eventbridge", "aws-secrets-manager", "aws-iam", "microsoft-azure", "azure-icon", "google-cloud",
    "google-gemini-icon", "openai-icon", "anthropic-icon", "claude-icon", "pulumi-icon", "python", "nextjs-icon",
    "react", "github-actions", "bun", "typescript-icon", "tailwindcss-icon"],
  si: ["googlebigquery", "openai", "anthropic"],
};
const out = {};
for (const [set, names] of Object.entries(wanted)) {
  const s = sets[set];
  for (const n of names) {
    const icon = s.icons[n] ?? s.icons[s.aliases?.[n]?.parent];
    if (!icon) throw new Error(`missing ${set}:${n}`);
    out[`${set}:${n}`] = { body: icon.body, width: icon.width ?? s.width ?? 24, height: icon.height ?? s.height ?? 24 };
  }
}
writeFileSync(new URL("../src/data/icons.json", import.meta.url), JSON.stringify(out));
console.log(Object.keys(out).length, "icons,", readFileSync(new URL("../src/data/icons.json", import.meta.url)).length, "bytes");
