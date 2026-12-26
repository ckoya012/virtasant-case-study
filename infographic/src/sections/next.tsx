import { Logo, type LogoName } from "@/components/logo";
import { Rows, Section } from "@/components/section";
import { DECISIONS } from "@/data/content";

const HARD = [
  ["Bills change late", "Re-read the last 7 days"],
  ["Tags only count once switched on", "Also match by key and account"],
  ["Units differ: cents, Canadian dollars, per 1K or 1M", "Convert everything to US dollars and tokens"],
  ["Average prices mislead", "Compare input and output separately"],
  ["Shared gateways hide the caller", "Pass the app name with each request"],
  ["Keys rotate", "Keep a record of every key issued"],
];

const NEW = [
  ["A provider", "Source entry, collector, one SQL file, team containers", "Ownership, US dollars, gold tables, checks, alarms, dashboard"],
  ["A model", "One line in the model list", "Spend counts from day one, flagged as unknown until listed"],
];

const OPEN: { logo: LogoName; t: string; d: string }[] = [
  { logo: "logos:google-cloud", t: "Google's first billing rows", d: "Both Google channels show mock data until then" },
  { logo: "logos:aws-sns", t: "Alert email", d: "The address still has to be confirmed" },
  { logo: "logos:nextjs-icon", t: "Dashboard hosting", d: "Runs on a laptop; next is hosting with single sign-on" },
  { logo: "logos:aws-cloudwatch", t: "Request counts from the clouds", d: "Bedrock, Azure and Vertex AI metrics are not collected" },
];

export function Watch() {
  return (
    <Section id="watch" title="What could go wrong">
      <Rows head={["Risk", "Response"]} rows={HARD} className="bg-hm-sand" />
      <h3 className="display mb-8 mt-24 text-3xl md:text-5xl">Adding a provider or model</h3>
      <Rows head={["New", "What I add", "What already works"]} rows={NEW} className="bg-hm-sand" />
    </Section>
  );
}

export function Decisions() {
  return (
    <Section id="decisions" title="What I chose, and why" tone="paper">
      <Rows
        head={["Chose", "Instead of", "Why"]}
        className="bg-white"
        rows={DECISIONS.map((d) => [
          <span key="pick" className="inline-flex items-center gap-3">
            {d.pick} {d.pickLogo && <Logo name={d.pickLogo} className="size-7" />}
          </span>,
          <span key="pass" className="inline-flex items-center gap-3">
            {d.passLogo && <Logo name={d.passLogo} className="size-7" />} {d.pass}
          </span>,
          d.why,
        ])}
      />
      <h3 className="display mt-24 text-3xl md:text-5xl">Still open</h3>
      <ul className="mt-8 grid gap-8 sm:grid-cols-2">
        {OPEN.map(({ logo, t, d }) => (
          <li key={t} className="flex items-center gap-4">
            <Logo name={logo} className="size-10" />
            <span>
              <span className="block text-xl font-semibold tracking-tight">{t}</span>
              {d}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
