import { Clock, Database, FileText, MousePointerClick, Tag, X, Check } from "lucide-react"
import type { ReactNode } from "react"
import {
  Block,
  Cells,
  Explain,
  Fig,
  Go,
  INK,
  Mark,
  RED,
  STONE,
  Sign,
  Txt,
} from "@/components/figure"
import { Logo, type LogoName } from "@/components/logo"
import { Hint, Section } from "@/components/section"

/* --- The tools: what I chose beside what I passed over, drawn the same way so the difference shows.
   Costs: AWS list prices (us-east-1) on the lake's busiest day, 25 Dec 2026: 1,876 Athena queries at the
   10 MB minimum, against 127 Redshift Serverless wake-ups at 4 RPUs and the 60 s minimum. --- */
interface Side {
  name: string
  logos: LogoName[]
  picture: ReactNode
}
interface Choice {
  title: string
  mine: Side
  other: Side
  why: string
  more: string[]
}

const W = 300
const H = 150

/** Who does each storage chore: AWS, or me. */
function Chores({ who }: { who: ("AWS" | "Me")[] }) {
  return (
    <Fig
      w={W}
      h={H}
      says={`Store the files: ${who[0]}. Merge small files: ${who[1]}. Delete old files: ${who[2]}.`}
    >
      {["Store the files", "Merge small files", "Delete old files"].map((c, i) => (
        <g key={c}>
          <Txt x={0} y={31 + i * 50}>
            {c}
          </Txt>
          <Block x={190} y={5 + i * 50} w={110} h={40} kind={who[i] === "Me" ? "bad" : "ink"}>
            {who[i]}
          </Block>
        </g>
      ))}
    </Fig>
  )
}

function Price({ usd, kind }: { usd: number; kind: "ink" | "stone" }) {
  return (
    <Fig w={W} h={H} says={`About $${usd} a month`}>
      <text x={0} y={72} fontSize={76} className="svg-title" fill={INK}>
        ${usd}
      </text>
      <Txt x={0} y={102}>
        a month for queries
      </Txt>
      <Block x={0} y={118} w={(usd / 180) * W} h={26} kind={kind} />
    </Fig>
  )
}

function Languages({ infra, own }: { infra: string; own?: boolean }) {
  return (
    <Fig w={W} h={H} says={`Infrastructure in ${infra}, pipeline in Python`}>
      {[
        ["Infrastructure", infra],
        ["Pipeline", "Python"],
      ].map(([part, lang], i) => (
        <g key={part}>
          <Txt x={0} y={44 + i * 74}>
            {part}
          </Txt>
          <Block
            x={130}
            y={10 + i * 74}
            w={170}
            h={56}
            kind={i === 0 && !own ? "bad" : own ? "ink" : "stone"}
          >
            {lang}
          </Block>
        </g>
      ))}
    </Fig>
  )
}

const TOOLS: Choice[] = [
  {
    title: "What runs the jobs",
    mine: {
      name: "EventBridge and Lambda",
      logos: ["logos:aws-eventbridge", "logos:aws-lambda"],
      picture: (
        <Fig w={W} h={H} says="Separate jobs, each on its own schedule. None waits for another.">
          {[
            ["OpenAI", "5 min"],
            ["Google", "5 min"],
            ["Exchange rates", "1 hour"],
          ].map(([job, every], i) => (
            <g key={job}>
              <Sign icon={Clock} x={0} y={11 + i * 50} size={26} />
              <Txt x={34} y={30 + i * 50}>
                {every}
              </Txt>
              <Go x1={92} y1={24 + i * 50} x2={134} y2={24 + i * 50} />
              <Block x={142} y={4 + i * 50} w={158} h={42}>
                {job}
              </Block>
            </g>
          ))}
        </Fig>
      ),
    },
    other: {
      name: "Airflow, AWS MWAA or Astronomer",
      logos: ["logos:airflow-icon"],
      picture: (
        <Fig w={W} h={H} says="A chain of jobs where each one waits for the one before.">
          <Block x={0} y={50} w={74} h={46} kind="stone">
            Job 1
          </Block>
          <Block x={113} y={8} w={74} h={46} kind="stone">
            Job 2
          </Block>
          <Block x={113} y={92} w={74} h={46} kind="stone">
            Job 3
          </Block>
          <Block x={226} y={50} w={74} h={46} kind="stone">
            Job 4
          </Block>
          <Go x1={76} y1={62} x2={109} y2={38} />
          <Go x1={76} y1={84} x2={109} y2={108} />
          <Go x1={189} y1={38} x2={222} y2={62} />
          <Go x1={189} y1={108} x2={222} y2={84} />
        </Fig>
      ),
    },
    why: "My jobs are small and don't wait for each other",
    more: [
      "Each job can run late or twice without harm, and everything stays AWS-native.",
      "Airflow is a strong option for long chains of jobs. I'd switch once my jobs depend on each other or get hard to rerun.",
    ],
  },
  {
    title: "Where the tables live",
    mine: {
      name: "Iceberg on S3 Tables",
      logos: ["logos:aws-s3"],
      picture: <Chores who={["AWS", "AWS", "AWS"]} />,
    },
    other: {
      name: "Iceberg on plain S3, with Glue",
      logos: ["logos:aws-glue"],
      picture: <Chores who={["AWS", "Me", "Me"]} />,
    },
    why: "AWS looks after the files for me",
    more: [
      "Every load adds small files. If nobody merges them and deletes the old ones, queries slow down.",
      "S3 Tables does that on its own. On plain S3, I would set it up and watch it myself.",
    ],
  },
  {
    title: "What answers the queries",
    mine: {
      name: "Athena",
      logos: ["logos:aws-athena"],
      picture: <Price usd={5} kind="ink" />,
    },
    other: {
      name: "Amazon Redshift",
      logos: ["logos:aws-redshift"],
      picture: <Price usd={180} kind="stone" />,
    },
    why: "The data is small, so I pay per query",
    more: [
      "Both figures are estimates from AWS list prices. Redshift Serverless wakes up for at least 60 seconds each time, and my pipeline would wake it all day.",
      "I'd move to Redshift if many people ran heavy queries all day. It can read the same tables.",
    ],
  },
  {
    title: "What builds the tables",
    mine: {
      name: "SQL on Athena, run by Python",
      logos: ["logos:aws-athena", "logos:python"],
      picture: (
        <Fig w={W} h={H} says="The old table is swapped for the new one in one step.">
          <Txt x={0} y={30}>
            During a full rebuild
          </Txt>
          <Block x={0} y={46} w={149} h={58} kind="stone">
            Old table
          </Block>
          <Block x={151} y={46} w={149} h={58}>
            New table
          </Block>
          <Txt x={150} y={134} anchor="middle" bold>
            One step
          </Txt>
        </Fig>
      ),
    },
    other: {
      name: "dbt",
      logos: ["logos:dbt-icon"],
      picture: (
        <Fig
          w={W}
          h={H}
          says="dbt drops the old table before it creates the new one, which leaves a gap."
        >
          <Txt x={0} y={30}>
            During a full rebuild
          </Txt>
          <Block x={0} y={46} w={98} h={58} kind="stone">
            Old table
          </Block>
          <Block x={101} y={46} w={98} h={58} kind="bad">
            No table
          </Block>
          <Block x={202} y={46} w={98} h={58} kind="stone">
            New table
          </Block>
        </Fig>
      ),
    },
    why: "The dashboard never finds a table missing",
    more: [
      "I also swap in one month at a time, so lines a provider takes back disappear too.",
      "dbt's support for S3 Tables is new. It sits behind a feature flag, can't overwrite a month, and drops and recreates the table on a full rebuild.",
      "It is still a strong option once more people write the SQL.",
    ],
  },
  {
    title: "What sets up the cloud",
    mine: {
      name: "Pulumi in Python",
      logos: ["logos:pulumi-icon"],
      picture: <Languages infra="Python" own />,
    },
    other: {
      name: "Terraform",
      logos: ["logos:terraform-icon"],
      picture: <Languages infra="HCL" />,
    },
    why: "One language for the setup and the pipeline",
    more: [
      "Ordinary loops, filters and functions create every team's accounts and projects from the registry.",
      "The same type checks, linting and formatting cover all of it. If the team already used Terraform, I'd stay with it.",
    ],
  },
  {
    title: "How changes are made",
    mine: {
      name: "Code in Git",
      logos: ["logos:git-icon"],
      picture: (
        <Fig w={W} h={H} says="Every change is a commit that can be read and repeated.">
          <path d="M14,24 V124" stroke={INK} strokeWidth={3} />
          {["Add a team", "Raise a limit", "Add an alarm"].map((c, i) => (
            <g key={c}>
              <circle cx={14} cy={24 + i * 50} r={9} fill={INK} />
              <Block x={40} y={4 + i * 50} w={260} h={40} left>
                {c}
              </Block>
            </g>
          ))}
        </Fig>
      ),
    },
    other: {
      name: "Clicking in the console",
      logos: [],
      picture: (
        <Fig w={W} h={H} says="Clicks in the console leave no record of what changed or why.">
          {[0, 1, 2].map((i) => (
            <g key={i}>
              <Sign icon={MousePointerClick} x={0} y={10 + i * 50} size={28} />
              <Block x={40} y={4 + i * 50} w={260} h={40} kind="bad" left>
                {["Who?", "When?", "Reason?"][i]}
              </Block>
            </g>
          ))}
        </Fig>
      ),
    },
    why: "Every change is on record and can be repeated",
    more: [
      "If something breaks, Git shows what changed. The same code can build the whole setup again.",
    ],
  },
]

function Half({ side, chosen }: { side: Side; chosen?: boolean }) {
  const Icon = chosen ? Check : X
  return (
    <div className="flex min-w-0 flex-col">
      <p className="mb-4 flex items-center gap-2.5 leading-tight md:min-h-11">
        <Icon
          className={chosen ? "size-5 shrink-0" : "size-5 shrink-0 text-hm-red"}
          aria-label={chosen ? "I chose" : "Instead of"}
        />
        {side.logos.map((l) => (
          <Logo key={l} name={l} className="size-8" />
        ))}
        <span className={chosen ? "font-semibold" : "text-hm-grey"}>{side.name}</span>
      </p>
      {side.picture}
    </div>
  )
}

function Tools() {
  return (
    <div className="grid gap-x-16 gap-y-20 lg:grid-cols-2">
      {TOOLS.map((t) => (
        <Explain key={t.title} title={t.title} lead={t.why} more={t.more}>
          <div className="mt-6 grid gap-x-8 gap-y-8 sm:grid-cols-2">
            <Half side={t.mine} chosen />
            <Half side={t.other} />
          </div>
        </Explain>
      ))}
    </div>
  )
}

/* --- The data --- */
function Coverage() {
  return (
    <Fig
      h={210}
      says="Teams 1 to 4 call AI through a gateway. Teams 5 and 6 skip it. The cost report catches all six."
    >
      {[1, 2, 3, 4, 5, 6].map((n, i) => {
        const y = 32 + i * 31
        return (
          <g key={n}>
            <Txt x={0} y={y + 5} size={15} fill={i > 3 ? RED : INK}>
              Team {n}
            </Txt>
            <path d={`M58,${y} H300`} stroke={i > 3 ? RED : INK} strokeWidth={3} />
          </g>
        )
      })}
      <Block x={112} y={14} w={112} h={128} kind="stone">
        {["Gateway or", "cost tool"]}
      </Block>
      <Txt x={168} y={176} size={15} fill={RED} anchor="middle">
        Skips it
      </Txt>
      <Block x={290} y={14} w={110} h={190}>
        {["Cost", "report"]}
      </Block>
    </Fig>
  )
}

function Charged() {
  return (
    <Fig
      h={210}
      says="Usage times list price is higher than what was charged. The difference is discounts and credits. Not to scale."
    >
      <Block x={0} y={14} w={400} h={86} kind="stone" left>
        Usage × list price
      </Block>
      <Block x={0} y={118} w={262} h={86} left>
        What was charged
      </Block>
      <Block x={265} y={118} w={135} h={86} kind="bad">
        {["Discounts", "and credits"]}
      </Block>
    </Fig>
  )
}

function Containers() {
  return (
    <Fig
      h={210}
      says="An OpenAI or Anthropic cost line has no tag, but it names its project or workspace, and that belongs to one team."
    >
      <Mark name="logos:openai-icon" x={0} y={14} size={26} />
      <Mark name="thesvg:anthropic" x={38} y={14} size={26} />
      <Txt x={78} y={33}>
        Project or workspace
      </Txt>
      <Block x={0} y={54} w={176} h={64} kind="bad">
        Tag: none
      </Block>
      <Sign icon={Tag} x={14} y={76} size={20} color={RED} />
      <Block x={0} y={140} w={176} h={64}>
        customer-care
      </Block>
      <Go x1={184} y1={172} x2={226} y2={172} />
      <Block x={236} y={140} w={164} h={64}>
        Customer Care
      </Block>
      <Go x1={184} y1={86} x2={226} y2={86} color={RED} />
      <Block x={236} y={54} w={164} h={64} kind="bad">
        Whose is it?
      </Block>
    </Fig>
  )
}

const DATA: { title: string; why: string; picture: ReactNode; more: string[] }[] = [
  {
    title: "Each provider's own cost report",
    why: "It has every call, even from teams that skip a gateway",
    picture: <Coverage />,
    more: [
      "A cost tool or gateway only sees the calls that go through it.",
      "The provider's report has everything it charged for.",
    ],
  },
  {
    title: "What was charged",
    why: "It already includes discounts and credits",
    picture: <Charged />,
    more: [
      "Usage times list price would come out too high.",
      "I still save the list price, so offers can be compared.",
    ],
  },
  {
    title: "A container per team",
    why: "OpenAI and Anthropic cost reports carry no tags",
    picture: <Containers />,
    more: [
      "A container is a project in OpenAI and a workspace in Anthropic. In the clouds it is an account, a subscription or a project.",
      "Every cost line names its container, such as the customer-care project, so it always has a team. Tags add the app where a cloud supports them.",
    ],
  },
]

/* --- Common practice the pipeline leaves out. Sizes: silver.cost_line, 27 Dec 2026 (8.4 MB over 727 days). --- */

/** A logo that says what it is on hover, keyboard focus or tap. `[:hover]`, because Tailwind's own hover variant is off on touch screens. */
function LogoTip({ name, tip }: { name: LogoName; tip: string }) {
  return (
    <button
      type="button"
      aria-label={tip}
      onKeyDown={(e) => e.key === "Escape" && e.currentTarget.blur()}
      className="group relative shrink-0 cursor-help"
    >
      <Logo name={name} className="size-8" />
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute bottom-full left-0 z-10 mb-2 w-max max-w-36 md:max-w-[17rem] bg-hm-ink px-3 py-1.5 text-left text-sm font-semibold leading-snug tracking-normal text-white group-focus-visible:visible group-[:hover]:visible"
      >
        {tip}
      </span>
    </button>
  )
}

const PW = 200
const PH = 96

const SKIPPED: {
  title: string
  logos?: ReactNode
  from: ReactNode
  here: string
  to: ReactNode
  why: string
  more: string[]
}[] = [
  {
    title: "Stream with Kafka or Flink",
    logos: (
      <>
        <LogoTip
          name="logos:kafka-icon"
          tip="Apache Kafka: carries events between systems as they happen"
        />
        <LogoTip
          name="logos:apache-flink-icon"
          tip="Apache Flink: runs calculations on live events as they arrive"
        />
      </>
    ),
    from: (
      <Fig w={PW} h={PH} says="A constant stream of events">
        {Array.from({ length: 33 }, (_, i) => (
          <circle
            key={i}
            cx={8 + (i % 11) * 18}
            cy={18 + Math.floor(i / 11) * 18}
            r={5}
            fill={STONE}
          />
        ))}
        <Txt x={0} y={90} size={16}>
          Events, all the time
        </Txt>
      </Fig>
    ),
    here: "Check every 5 minutes",
    to: (
      <Fig w={PW} h={PH} says="A few files, hours apart">
        <path d="M0,60 H200" stroke={INK} strokeWidth={2.5} />
        {[6, 80, 154].map((x) => (
          <Sign key={x} icon={FileText} x={x} y={10} size={40} />
        ))}
        <Txt x={0} y={90} size={16}>
          Files, hours apart
        </Txt>
      </Fig>
    ),
    why: "Costs arrive as files, not live events",
    more: [
      "Cost reports are daily or hourly totals, often hours late. Streaming would not make them newer.",
      "For frequent, live events, such as every call through a gateway, Kafka or Flink would fit.",
    ],
  },
  {
    title: "Process with Spark",
    logos: (
      <LogoTip
        name="si:apachespark"
        tip="Apache Spark: processes very large data across many machines"
      />
    ),
    from: (
      <Fig w={PW} h={PH} says="Many machines share the work">
        {[0, 1, 2, 3].map((i) => (
          <Block key={i} x={i * 51} y={12} w={46} h={50} kind="stone" size={14}>
            Server
          </Block>
        ))}
        <Txt x={0} y={90} size={16}>
          Many machines
        </Txt>
      </Fig>
    ),
    here: "SQL on Athena",
    to: (
      <Fig w={PW} h={PH} says="The main cost table is 8 MB">
        <Sign icon={Database} x={0} y={12} size={50} />
        <text x={62} y={56} fontSize={52} className="svg-title" fill={INK}>
          8 MB
        </text>
        <Txt x={0} y={90} size={16}>
          My main cost table
        </Txt>
      </Fig>
    ),
    why: "The data is too small to need a cluster",
    more: [
      "A Spark cluster would add cost and upkeep for no gain at this size.",
      "With far more data, Spark would fit. It can read the same Iceberg tables.",
    ],
  },
  {
    title: "Merge changed rows",
    from: (
      <Fig w={PW} h={PH} says="Only the changed rows are updated">
        <Cells
          n={30}
          cols={10}
          x={0}
          y={8}
          size={16}
          gap={4}
          fill={(i) => (i === 13 || i === 26 ? INK : STONE)}
        />
        <Txt x={0} y={90} size={16}>
          2 rows updated
        </Txt>
      </Fig>
    ),
    here: "Rebuild the month",
    to: (
      <Fig w={PW} h={PH} says="Every row is replaced, and a withdrawn row is gone">
        <Cells
          n={30}
          cols={10}
          x={0}
          y={8}
          size={16}
          gap={4}
          fill={(i) => (i === 17 ? "#fff" : INK)}
        />
        <Block x={140} y={28} w={16} h={16} kind="bad" />
        <Txt x={0} y={90} size={16}>
          All new, 1 row gone
        </Txt>
      </Fig>
    ),
    why: "Lines a provider takes back disappear too",
    more: [
      "A merge updates and adds rows, but a line the provider removed would stay behind.",
      "Rebuilding the month in silver and gold is simple, because a month is small. I'd merge if a month took minutes to rebuild.",
    ],
  },
  {
    title: "Split tables by day",
    from: (
      <Fig w={PW} h={PH} says="Thirty tiny files, about 12 KB each">
        <Cells n={30} cols={10} x={0} y={13} size={9} gap={9} fill={() => STONE} />
        <Txt x={0} y={90} size={16}>
          30 days, 12 KB each
        </Txt>
      </Fig>
    ),
    here: "Split by month",
    to: (
      <Fig w={PW} h={PH} says="One month, about 360 KB">
        <Block x={0} y={11} w={49} h={49} />
        <Txt x={0} y={90} size={16}>
          1 month, 360 KB
        </Txt>
      </Fig>
    ),
    why: "One bigger file is faster to read than 30 tiny ones",
    more: [
      "One day of costs is only about 12 KB, and opening each file takes time.",
      "I'd split by day if a month reached hundreds of megabytes.",
    ],
  },
  {
    title: "Join to lookup tables",
    from: (
      <Fig w={PW} h={PH} says="Three tables read together">
        <path
          d="M62,36 H100 M100,18 V54 M100,18 H126 M100,54 H126"
          stroke={INK}
          strokeWidth={2.5}
          fill="none"
        />
        <Block x={0} y={16} w={64} h={40} kind="stone" size={15}>
          Cost
        </Block>
        <Block x={126} y={4} w={74} h={28} kind="stone" size={15}>
          Team
        </Block>
        <Block x={126} y={40} w={74} h={28} kind="stone" size={15}>
          App
        </Block>
        <Txt x={0} y={90} size={16}>
          3 tables to read
        </Txt>
      </Fig>
    ),
    here: "Copy the names into gold",
    to: (
      <Fig w={PW} h={PH} says="One table that already has the team and app names">
        {["Cost", "Team", "App"].map((t, i) => (
          <Block key={t} x={i * 67} y={16} w={66} h={40} size={15}>
            {t}
          </Block>
        ))}
        <Txt x={0} y={90} size={16}>
          1 table to read
        </Txt>
      </Fig>
    ),
    why: "The dashboard reads one table at a time",
    more: [
      "Team and app names are already in each gold row, so charts load without joins.",
      "The lookup tables are still in silver. I'd join if names changed so often that rebuilding hurt.",
    ],
  },
  {
    title: "Set bad rows aside",
    from: (
      <Fig w={PW} h={PH} says="Without the odd row, the total is $80 instead of $100">
        {["$50", "$30"].map((v, i) => (
          <Block key={v} x={0} y={i * 25} w={92} h={22} kind="stone" size={14}>
            {v}
          </Block>
        ))}
        <Block x={108} y={25} w={92} h={22} kind="bad" size={14}>
          $20
        </Block>
        <Txt x={0} y={90} size={16} fill={RED} bold>
          Total $80, wrong
        </Txt>
      </Fig>
    ),
    here: "Mark them unknown",
    to: (
      <Fig w={PW} h={PH} says="With the odd row kept and marked unknown, the total is $100">
        {["$50", "$30", "$20"].map((v, i) => (
          <Block key={v} x={0} y={i * 25} w={92} h={22} size={14}>
            {v}
          </Block>
        ))}
        <Txt x={102} y={67} size={15}>
          Unknown
        </Txt>
        <Txt x={0} y={90} size={16} bold>
          Total $100, right
        </Txt>
      </Fig>
    ),
    why: "Leaving a cost out would make the total wrong",
    more: [
      "A row with a model or app I don't know still cost money, so it stays in the total.",
      "It shows as unknown until someone adds the missing name.",
    ],
  },
]

export function Decisions() {
  return (
    <Section id="decisions" title="Design decisions">
      <Hint>Interactive: click any title to read more.</Hint>
      <div className="h-4" />
      <Tools />
      <div className="part grid gap-x-12 gap-y-16 lg:grid-cols-3">
        {DATA.map((d) => (
          <Explain key={d.title} title={d.title} lead={d.why} more={d.more}>
            <div className="mt-5 max-w-md">{d.picture}</div>
          </Explain>
        ))}
      </div>

      <h3 className="display h3 part">Common practice I left out</h3>
      <div className="mt-10 grid gap-x-12 gap-y-16 md:grid-cols-2 xl:grid-cols-3">
        {SKIPPED.map((s) => (
          <Explain key={s.title} title={s.title} lead={s.why} more={s.more}>
            <div className="mt-5 grid grid-cols-2 gap-x-6">
              <p className="mb-3 flex items-center gap-2 leading-tight text-hm-grey">
                <X className="size-5 shrink-0 text-hm-red" aria-hidden /> Usual way {s.logos}
              </p>
              <p className="mb-3 flex items-center gap-2 font-semibold leading-tight">
                <Check className="size-5 shrink-0" aria-hidden /> {s.here}
              </p>
              {s.from}
              {s.to}
            </div>
          </Explain>
        ))}
      </div>
    </Section>
  )
}
