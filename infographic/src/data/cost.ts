import type { LogoName } from "@/components/logo"

/*
 * What a year on AWS costs, in USD: today's quantities x AWS list prices in us-east-1, before tax.
 * Read 28 Dec 2026 from the Cost and Usage Report, Cost Explorer, CloudWatch and the price list.
 *
 * Not the bill x 365, because the bill is still inside the monthly free allowance for Lambda and
 * CloudWatch, and the hourly mock feed only started that day. Always-on parts are counted (one task,
 * one load balancer, four addresses, 35 secrets). Processing is that day's last six hours: 52 of 73
 * refreshes had work to do. Tables, Athena and S3 requests are 27 Dec's bill x 1.8, the rise in
 * refreshes with work. Check: 27 Dec's bill was $2.83, or $1,030 a year, before Lambda, CloudWatch
 * and that rise. Other projects in the account are left out.
 */

const HOURS = 8760

/** GB-seconds per hour since the hourly feed started, by function. */
const LAMBDA: [string, number][] = [
  ["refresh-medallion", 1464],
  ["collect-openai", 556],
  ["collect-gcp", 56],
  ["collect-anthropic", 54],
  ["The two file loaders and collect-fx", 19],
  ["Two that make my test data", 103],
]
const GB_S = 0.0000133334
const LAMBDA_LIST = LAMBDA.reduce((s, [, g]) => s + g, 0) * HOURS * GB_S
const LAMBDA_FREE = 400_000 * 12 * GB_S
const lambda = Math.round(LAMBDA_LIST - LAMBDA_FREE)
const share = (g: number) => Math.round((lambda * g) / LAMBDA.reduce((s, [, x]) => s + x, 0))

export interface Part {
  name: string
  logo: LogoName
  usd: number
  how: string
  split?: [string, number][]
}

export const FIXED: Part[] = [
  {
    name: "Dashboard container",
    logo: "logos:aws-fargate",
    usd: 346,
    how: "One ECS Fargate container with 1 CPU and 2 GB of memory. $0.0395 an hour, on all year.",
  },
  {
    name: "Load balancer",
    logo: "logos:aws-elb",
    usd: 198,
    how: "$0.0225 an hour, plus about $1 for traffic. It sits in front of the dashboard.",
  },
  {
    name: "Public IPs",
    logo: "thesvg:aws",
    usd: 175,
    how: "Four addresses at $0.005 an hour: three for the load balancer, one for the container. I used public IP addresses so anyone with the link can open the demo. In real life this wouldn't be public.",
  },
  {
    name: "Stored keys",
    logo: "logos:aws-secrets-manager",
    usd: 170,
    how: "35 keys at $0.40 a month, plus about $2 for reading them. The test apps' keys would stay with their own teams at a real company.",
    split: [
      ["29 keys for the test apps", 141],
      ["6 for the pipeline and the chat", 29],
    ],
  },
  {
    name: "Alarms and measurements",
    logo: "logos:aws-cloudwatch",
    usd: 58,
    how: "CloudWatch charges $0.10 a month for each alarm and $0.30 for each measurement. The first 10 of each are free.",
  },
  {
    name: "Encryption key and images",
    logo: "logos:aws-kms",
    usd: 18,
    how: "$12 for the key that protects the Pulumi secrets, and $6 to store the container images.",
  },
]

export const VARIABLE: Part[] = [
  {
    name: "Lambda functions",
    logo: "logos:aws-lambda",
    usd: lambda,
    how: `Priced by memory and running time, after a free allowance worth $${Math.round(LAMBDA_FREE)}. The bill shows $0 today, because December is still inside that allowance.`,
    split: LAMBDA.map(([n, g]) => [n, share(g)]),
  },
  {
    name: "S3 Tables",
    logo: "logos:aws-s3",
    usd: 175,
    how: "Bronze, silver and gold. Nearly all of it is reading and writing files. Storing them costs a few cents.",
  },
  {
    name: "Athena queries",
    logo: "logos:aws-athena",
    usd: 66,
    how: "About 3,600 queries a day. Each one is billed for at least 10 MB, and most read far less.",
  },
  {
    name: "S3 buckets",
    logo: "logos:aws-s3",
    usd: 49,
    how: "Mostly requests. Query results are deleted after 30 days.",
    split: [
      ["Query results", 33],
      ["Landing", 16],
      ["This page, exports and Pulumi state", 0],
    ],
  },
]

const sum = (p: Part[]) => p.reduce((s, x) => s + x.usd, 0)
export const FIXED_USD = sum(FIXED)
export const VARIABLE_USD = sum(VARIABLE)
export const YEAR_USD = FIXED_USD + VARIABLE_USD

/** Ten times the processing: Lambda's free allowance doesn't grow with it. */
export const TENFOLD_USD =
  FIXED_USD + (LAMBDA_LIST * 10 - LAMBDA_FREE) + (VARIABLE_USD - lambda) * 10

/** gold.spend_daily, January to November 2026, as a full year. Mock history. */
export const AI_SPEND_USD = (83_367 / 11) * 12
