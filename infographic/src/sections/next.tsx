import { CircleX, Clock, Filter, KeyRound, ShieldCheck, UsersRound } from "lucide-react"
import {
  Bars,
  Block,
  Cells,
  Chain,
  Explain,
  Fig,
  Go,
  INK,
  Mark,
  RED,
  STONE,
  Sign,
  Stories,
  Story,
  Txt,
} from "@/components/figure"
import { Hint, Swipe } from "@/components/section"

type Told = Omit<Parameters<typeof Story>[0], "heads"> & { heads?: string[] }

/* --- What could go wrong. The dollar figures and dates are examples. --- */
const RISKS: Told[] = [
  {
    title: "Providers correct past costs",
    more: [
      "OpenAI and Anthropic: every run reads the last 7 days again.",
      "AWS and Azure: each new file covers the whole month, so it replaces the month.",
      "Google never edits a line. It sends the correction as a new line, and I add it.",
      "Finance's number is frozen on day 10 of the next month. Later corrections are logged beside it.",
    ],
    extra: (
      <Chain
        title="If OpenAI or Anthropic corrects something older, say 30 days back"
        steps={[
          "The provider emails a notice",
          "I load again from that date",
          "The tables are replaced",
          "The dashboard updates",
        ]}
        note="This is very rare, so I'd handle it as a one-off fix."
      />
    ),
    frames: [
      {
        picture: (
          <Fig says="On the 20th the provider reports $120. On the 24th it says that day cost $112.">
            <Txt x={0} y={16}>
              Report on the 20th
            </Txt>
            <Block x={0} y={28} w={165} h={100} kind="stone" />
            <Txt x={14} y={58}>
              20 December
            </Txt>
            <Txt x={14} y={106} size={36} bold>
              $120
            </Txt>
            <Go x1={180} y1={78} x2={218} y2={78} />
            <Txt x={235} y={16}>
              Report on the 24th
            </Txt>
            <Block x={235} y={28} w={165} h={100} />
            <Txt x={249} y={58} fill="#fff">
              20 December
            </Txt>
            <Txt x={249} y={106} size={36} bold fill="#fff">
              $112
            </Txt>
          </Fig>
        ),
        says: "A provider changes a cost it already sent",
      },
      {
        picture: (
          <Fig says="OpenAI and Anthropic: the last 7 days are read again. AWS and Azure: the whole month is replaced. Google: the correction is a new line.">
            <Mark name="logos:openai-icon" x={0} y={6} size={26} />
            <Mark name="thesvg:anthropic" x={36} y={6} size={26} />
            <Block x={78} y={0} w={200} h={38} kind="stone" />
            <Block x={281} y={0} w={119} h={38}>
              Last 7 days
            </Block>
            <Mark name="thesvg:aws" x={0} y={62} size={26} />
            <Mark name="thesvg:microsoft-azure" x={36} y={62} size={26} />
            <Block x={78} y={56} w={322} h={38}>
              Whole month
            </Block>
            <Mark name="thesvg:google-cloud" x={0} y={118} size={26} />
            <Block x={78} y={112} w={200} h={38} kind="stone" />
            <Block x={281} y={112} w={119} h={38} kind="new">
              + 1 new line
            </Block>
          </Fig>
        ),
        says: "I load the recent days again, not just today",
      },
      {
        picture: (
          <Fig says="My table now shows $112 for 20 December.">
            {[
              ["19 December", "$98"],
              ["20 December", "$112"],
              ["21 December", "$105"],
            ].map(([d, v], i) => (
              <g key={d}>
                <Block x={0} y={i * 52} w={400} h={46} kind={i === 1 ? "ink" : "sand"} />
                <Txt x={14} y={i * 52 + 29} fill={i === 1 ? "#fff" : INK}>
                  {d}
                </Txt>
                <Txt
                  x={386}
                  y={i * 52 + 31}
                  size={22}
                  bold
                  anchor="end"
                  fill={i === 1 ? "#fff" : INK}
                >
                  {v}
                </Txt>
              </g>
            ))}
          </Fig>
        ),
        says: "My table shows the corrected cost",
      },
    ],
  },
  {
    title: "Keys rotate",
    more: [
      "OpenAI and Anthropic cost reports carry the key's ID, not the app's name. I look the ID up in my key record.",
      "Without the old key on record, its past spend would have no app.",
      "If a retired key keeps spending, the dashboard flags it.",
    ],
    frames: [
      {
        picture: (
          <Fig says="Key 01 is retired and Key 02 takes over.">
            <Block x={0} y={18} w={198} h={50} kind="stone" left>
              Key 01, retired
            </Block>
            <Block x={202} y={82} w={198} h={50} left>
              Key 02, in use
            </Block>
            <path d="M200,8 V142" stroke={RED} strokeWidth={3} />
          </Fig>
        ),
        says: "A new key replaces the old one",
      },
      {
        picture: (
          <Fig says="The key record lists both keys against the app care-bot.">
            <Txt x={14} y={18}>
              Key
            </Txt>
            <Txt x={214} y={18}>
              App
            </Txt>
            {["Key 01", "Key 02"].map((k, i) => (
              <g key={k}>
                <Block x={0} y={32 + i * 56} w={400} h={50} kind="sand" />
                <Sign icon={KeyRound} x={14} y={45 + i * 56} size={24} />
                <Txt x={48} y={63 + i * 56} bold>
                  {k}
                </Txt>
                <Go x1={130} y1={57 + i * 56} x2={196} y2={57 + i * 56} />
                <Txt x={214} y={63 + i * 56} bold>
                  care-bot
                </Txt>
              </g>
            ))}
          </Fig>
        ),
        says: "I keep every key on record, old ones too",
      },
      {
        picture: (
          <Fig says="Spend from both keys shows under care-bot, with no gap.">
            <Txt x={0} y={18} bold>
              care-bot
            </Txt>
            <Bars
              heights={[52, 60, 57, 70, 66, 78, 84, 80, 92, 100]}
              x={0}
              base={126}
              w={35}
              gap={5.5}
              fill={(i) => (i < 5 ? STONE : INK)}
            />
            <Txt x={0} y={146}>
              Key 01
            </Txt>
            <Txt x={202} y={146}>
              Key 02
            </Txt>
          </Fig>
        ),
        says: "The app's spend has no gap",
      },
    ],
  },
  {
    title: "Apps change team",
    more: [
      "The app id and its keys stay the same. Only the owner changes in the registry, with a start date.",
      "In production, all six providers would work the same way: the key, tag or project finds the app, and the registry gives its team on that date.",
    ],
    frames: [
      {
        picture: (
          <Fig says="care-bot moves from Team A to Team B on 1 July.">
            <Txt x={0} y={16}>
              Team A
            </Txt>
            <Block x={0} y={28} w={155} h={104} kind="stone" />
            <Block x={16} y={58} w={123} h={44} kind="new">
              care-bot
            </Block>
            <Go x1={166} y1={80} x2={234} y2={80} color={RED} />
            <Txt x={200} y={66} anchor="middle">
              1 July
            </Txt>
            <Txt x={245} y={16}>
              Team B
            </Txt>
            <Block x={245} y={28} w={155} h={104} kind="stone" />
            <Block x={261} y={58} w={123} h={44}>
              care-bot
            </Block>
          </Fig>
        ),
        says: "An app moves to another team",
      },
      {
        picture: (
          <Fig says="The registry says Team A until 30 June, then Team B from 1 July.">
            <Txt x={14} y={18}>
              Owner of care-bot
            </Txt>
            {[
              ["Team A", "until 30 June"],
              ["Team B", "from 1 July"],
            ].map(([t, d], i) => (
              <g key={t}>
                <Block x={0} y={32 + i * 56} w={400} h={50} kind="sand" />
                <Txt x={14} y={63 + i * 56} bold>
                  {t}
                </Txt>
                <Txt x={214} y={63 + i * 56}>
                  {d}
                </Txt>
              </g>
            ))}
          </Fig>
        ),
        says: "I put a date on the change",
      },
      {
        picture: (
          <Fig says="January to June stays with Team A. July to December goes to Team B.">
            <Bars
              heights={[58, 64, 60, 72, 70, 80, 84, 82, 90, 96, 100, 112]}
              x={0}
              base={126}
              w={29}
              gap={4.7}
              fill={(i) => (i < 6 ? STONE : INK)}
            />
            <Txt x={0} y={146}>
              Team A
            </Txt>
            <Txt x={202} y={146}>
              Team B
            </Txt>
          </Fig>
        ),
        says: "Past spend stays with the old team",
      },
    ],
  },
]

/* --- How it scales. bronze.aws_cur for 2026-12 without backfilled lines, read 30 Dec 2026: 55,406 rows,
   1,549 of them Bedrock (2.8%). Refresh-medallion's peak memory (0.9 of 2 GB) and the container's
   average CPU (0.3%), read 28 Dec 2026. --- */
const FULL = 390
const MONTH = (FULL * (0.9 / 2)) / 24

/** The refresh function's 2 GB of memory, with `used` slices of it filled. */
function Memory({ y, used, over }: { y: number; used: number; over?: number }) {
  return (
    <g>
      <rect x={1.5} y={y} width={FULL + 7} height={50} fill="#fff" stroke={INK} strokeWidth={3} />
      {Array.from({ length: used }, (_, i) => (
        <rect key={i} x={6 + i * MONTH} y={y + 5} width={MONTH - 1.5} height={40} fill={INK} />
      ))}
      {over && <rect x={360} y={y + 5} width={40} height={40} fill={RED} />}
    </g>
  )
}

const SCALE: Told[] = [
  {
    title: "Loading the AWS cost report",
    more: [
      "AWS sends one report for everything the company runs. I can filter it so that only the Bedrock lines arrive.",
    ],
    frames: [
      {
        picture: (
          <Fig says="A report of 55,000 lines, about 3% of them Bedrock, goes into one Lambda.">
            <Cells
              n={100}
              cols={20}
              x={0}
              y={34}
              size={11}
              gap={2.5}
              fill={(i) => (i < 3 ? RED : STONE)}
            />
            <Txt x={0} y={18} fill={RED} bold>
              3% Bedrock
            </Txt>
            <Txt x={0} y={126}>
              55,000 lines in December
            </Txt>
            <Go x1={280} y1={66} x2={318} y2={66} />
            <Mark name="logos:aws-lambda" x={332} y={34} size={64} />
          </Fig>
        ),
        says: "One Lambda loads the whole company's report",
      },
      {
        picture: (
          <Fig says="A much longer report does not fit through one Lambda.">
            <Cells n={161} cols={23} x={0} y={4} size={11} gap={2.5} fill={() => STONE} />
            <Txt x={0} y={126}>
              Millions of lines
            </Txt>
            <Mark name="logos:aws-lambda" x={332} y={20} size={64} />
            <Sign icon={CircleX} x={348} y={92} size={34} color={RED} />
          </Fig>
        ),
        says: "A bigger report could fill its memory",
      },
      {
        picture: (
          <Fig says="AWS filters the report first, so only the Bedrock lines arrive.">
            <Cells
              n={35}
              cols={7}
              x={0}
              y={34}
              size={11}
              gap={2.5}
              fill={(i) => (i ? STONE : RED)}
            />
            <Go x1={104} y1={66} x2={134} y2={66} />
            <Sign icon={Filter} x={146} y={40} size={52} />
            <Txt x={172} y={126} anchor="middle">
              AWS filters
            </Txt>
            <Go x1={210} y1={66} x2={240} y2={66} />
            <Cells n={3} cols={3} x={250} y={60} size={11} gap={2.5} fill={() => RED} />
            <Go x1={296} y1={66} x2={322} y2={66} />
            <Mark name="logos:aws-lambda" x={332} y={34} size={64} />
          </Fig>
        ),
        says: "AWS sends only the Bedrock lines",
      },
    ],
  },
  {
    title: "Refreshing silver and gold",
    more: [
      "A normal run rebuilds only the months that changed. All 24 are rebuilt together when I change the SQL.",
      "Athena does the heavy work. The memory limit is in the last step, where Python writes the tables.",
      "After splitting the work, Athena or Spark could write the tables instead.",
    ],
    frames: [
      {
        picture: (
          <Fig says="24 months use 0.9 GB of the function's 2 GB of memory.">
            <Txt x={0} y={30}>
              24 months
            </Txt>
            <Txt x={400} y={30} anchor="end">
              2 GB of memory
            </Txt>
            <Memory y={46} used={24} />
            <Txt x={0} y={126} bold>
              0.9 GB used
            </Txt>
          </Fig>
        ),
        says: "A full rebuild uses less than half the memory",
      },
      {
        picture: (
          <Fig says="With more data the same rebuild would go past 2 GB.">
            <Txt x={0} y={30}>
              24 bigger months
            </Txt>
            <Txt x={400} y={30} anchor="end">
              2 GB of memory
            </Txt>
            <Memory y={46} used={48} over={1} />
            <Txt x={400} y={126} bold anchor="end" fill={RED}>
              Too much
            </Txt>
          </Fig>
        ),
        says: "Much more data would fill it",
      },
      {
        picture: (
          <Fig says="The 24 months are split into groups, and one group is loaded at a time.">
            <Txt x={0} y={30}>
              3 months at a time
            </Txt>
            <Memory y={46} used={6} />
            {Array.from({ length: 7 }, (_, i) => (
              <Block key={i} x={i * 58} y={112} w={52} h={26} kind="stone" size={14}>
                3 mo
              </Block>
            ))}
          </Fig>
        ),
        says: "Rebuild a few months at a time",
      },
    ],
  },
  {
    title: "Serving the dashboard",
    more: [
      "One container is enough for today's traffic, but there is no spare if it drops.",
      "With more containers behind the load balancer, the dashboard keeps running when one of them drops.",
    ],
    frames: [
      {
        picture: (
          <Fig says="Users reach one container.">
            <Sign icon={UsersRound} x={0} y={42} size={54} />
            <Go x1={66} y1={69} x2={150} y2={69} />
            <Mark name="logos:aws-fargate" x={164} y={32} size={74} />
            <Txt x={164} y={132}>
              Under 1% CPU on average
            </Txt>
          </Fig>
        ),
        says: "One container serves everyone",
      },
      {
        picture: (
          <Fig says="If the one container stops, users can't reach the dashboard.">
            <Sign icon={UsersRound} x={0} y={42} size={54} />
            <path
              d="M66,69 H150"
              stroke={RED}
              strokeWidth={2.5}
              strokeDasharray="6 5"
              fill="none"
            />
            <g opacity={0.35}>
              <Mark name="logos:aws-fargate" x={164} y={32} size={74} />
            </g>
            <Sign icon={CircleX} x={214} y={16} size={40} color={RED} />
          </Fig>
        ),
        says: "If it stops, the dashboard stops",
      },
      {
        picture: (
          <Fig says="A load balancer spreads users over three containers.">
            <Sign icon={UsersRound} x={0} y={42} size={54} />
            <Go x1={66} y1={69} x2={130} y2={69} />
            <Mark name="logos:aws-elb" x={142} y={42} size={54} />
            {[4, 52, 100].map((y) => (
              <g key={y}>
                <Go x1={206} y1={69} x2={288} y2={y + 21} />
                <Mark name="logos:aws-fargate" x={300} y={y} size={42} />
              </g>
            ))}
          </Fig>
        ),
        says: "With more, one can drop and it keeps running",
      },
    ],
  },
]

/* --- What I assumed --- */
const WEEK = [62, 74, 70, 88, 82, 40, 34]
const ASSUMED: Told[] = [
  {
    title: "Daily figures are enough",
    more: [
      "Providers publish costs hours, or up to a day, after the call. Checking more often would not make them newer.",
      "A gateway sees each call as it happens, so it can estimate the cost right away. The estimate leaves out discounts and credits, so the cost report still decides.",
    ],
    frames: [
      {
        picture: (
          <Fig says="One bar for each day of the week.">
            <Bars heights={WEEK} x={0} base={118} w={51} gap={7} fill={() => INK} />
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => (
              <Txt key={d} x={25.5 + i * 58} y={140} anchor="middle" size={15}>
                {d}
              </Txt>
            ))}
          </Fig>
        ),
        says: "Seeing costs by day is enough to manage them",
      },
      {
        picture: (
          <Fig says="A spike at 2 pm on Friday is not visible until Saturday.">
            <Bars
              heights={[18, 22, 20, 26, 24, 28, 25, 100, 104, 30, 24, 20]}
              x={0}
              base={118}
              w={17}
              gap={5}
              fill={(i) => (i === 7 || i === 8 ? RED : STONE)}
            />
            <Txt x={162} y={140} size={15} anchor="middle">
              Fri, 2 pm
            </Txt>
            <Go x1={214} y1={64} x2={300} y2={64} />
            <Sign icon={Clock} x={312} y={42} size={44} />
            <Txt x={334} y={140} size={15} anchor="middle">
              Seen on Sat
            </Txt>
          </Fig>
        ),
        says: "A sudden spike is seen too late to stop it",
      },
      {
        picture: (
          <Fig says="A gateway gives a live estimate, and the cost report gives the final number later.">
            <Block x={0} y={48} w={86} h={54} kind="stone">
              AI calls
            </Block>
            <Go x1={92} y1={64} x2={138} y2={34} />
            <Go x1={92} y1={86} x2={138} y2={116} />
            <Block x={146} y={8} w={108} h={50} kind="new">
              Gateway
            </Block>
            <Block x={146} y={92} w={108} h={50}>
              Cost report
            </Block>
            <Txt x={268} y={29}>
              Estimate,
            </Txt>
            <Txt x={268} y={49}>
              in seconds
            </Txt>
            <Txt x={268} y={113} bold>
              Final number,
            </Txt>
            <Txt x={268} y={133}>
              next day
            </Txt>
          </Fig>
        ),
        says: "Add a gateway for live estimates",
      },
    ],
  },
  {
    title: "Every team tags its app id and cost center",
    heads: ["I assume", "If a team skips it", "What enforces it"],
    more: [
      "I assume every team fills in both, gets them right, and never skips them.",
      "My pipeline can flag spend that has no app. It can't tell when someone typed another team's cost center.",
      "So the check belongs in IT's application service management, before an app gets a key.",
    ],
    frames: [
      {
        picture: (
          <Fig says="App id app2201 and cost center cc-2200 are both filled in, so the spend goes to Customer Care.">
            <Block x={0} y={22} w={130} h={46}>
              app2201
            </Block>
            <Block x={0} y={82} w={130} h={46}>
              cc-2200
            </Block>
            <Go x1={142} y1={75} x2={208} y2={75} />
            <Block x={222} y={46} w={178} h={58} kind="stone">
              Customer Care
            </Block>
          </Fig>
        ),
        says: "Every team tags both, and tags them right",
      },
      {
        picture: (
          <Fig says="A missing app id leaves the app unknown. A wrong cost center charges the wrong budget.">
            <Block x={0} y={22} w={162} h={46} kind="bad">
              No app id
            </Block>
            <Go x1={172} y1={45} x2={212} y2={45} color={RED} />
            <Block x={222} y={22} w={178} h={46} kind="bad">
              App unknown
            </Block>
            <Block x={0} y={82} w={162} h={46} kind="bad">
              Wrong cost center
            </Block>
            <Go x1={172} y1={105} x2={212} y2={105} color={RED} />
            <Block x={222} y={82} w={178} h={46} kind="bad">
              Wrong budget
            </Block>
          </Fig>
        ),
        says: "The spend can't be traced to the right place",
      },
      {
        picture: (
          <Fig says="IT checks the app id and cost center, and only then the app gets a key.">
            <Block x={0} y={22} w={112} h={46}>
              app2201
            </Block>
            <Block x={0} y={82} w={112} h={46}>
              cc-2200
            </Block>
            <Go x1={122} y1={75} x2={158} y2={75} />
            <Sign icon={ShieldCheck} x={170} y={38} size={70} color={RED} />
            <Txt x={205} y={130} anchor="middle">
              IT checks
            </Txt>
            <Go x1={252} y1={75} x2={290} y2={75} />
            <Sign icon={KeyRound} x={306} y={48} size={52} />
            <Txt x={332} y={130} anchor="middle">
              Gets a key
            </Txt>
          </Fig>
        ),
        says: "No key until IT has checked both",
      },
    ],
  },
  {
    title: "Cost centers change with the organization",
    heads: ["I assume", "What I do", "Result"],
    more: [
      "A reorganization or a budget change often moves an app to another cost center. Existing cost lines are not changed, so past months still match what finance saw.",
      "In production, all six providers would work the same way: the key, tag or project finds the app, and the registry gives its cost center on that date.",
    ],
    frames: [
      {
        picture: (
          <Fig says="A reorganization moves care-bot from cost center cc-2200 to cc-2300.">
            <Txt x={0} y={30} bold>
              care-bot
            </Txt>
            <Block x={0} y={48} w={130} h={58} kind="stone">
              cc-2200
            </Block>
            <Go x1={140} y1={77} x2={260} y2={77} />
            <Txt x={200} y={62} anchor="middle">
              Reorg
            </Txt>
            <Block x={270} y={48} w={130} h={58}>
              cc-2300
            </Block>
          </Fig>
        ),
        says: "A reorg or a new budget changes it",
      },
      {
        picture: (
          <Fig says="The old record ends on 30 June and a new record starts on 1 July.">
            <Txt x={14} y={18}>
              Cost center of care-bot
            </Txt>
            <Block x={0} y={32} w={400} h={50} kind="sand" />
            <Txt x={14} y={63}>
              cc-2200
            </Txt>
            <Txt x={214} y={63}>
              until 30 June
            </Txt>
            <Block x={0} y={88} w={400} h={50} kind="new" />
            <Txt x={14} y={119} bold>
              cc-2300
            </Txt>
            <Txt x={214} y={119} bold>
              from 1 July
            </Txt>
          </Fig>
        ),
        says: "I add a new record and keep the old one",
      },
      {
        picture: (
          <Fig says="Spend up to June stays on cc-2200. Spend from July goes to cc-2300.">
            <Bars
              heights={[58, 64, 60, 72, 70, 80, 84, 82, 90, 96, 100, 112]}
              x={0}
              base={126}
              w={29}
              gap={4.7}
              fill={(i) => (i < 6 ? STONE : INK)}
            />
            <Txt x={0} y={146}>
              cc-2200
            </Txt>
            <Txt x={202} y={146}>
              cc-2300
            </Txt>
          </Fig>
        ),
        says: "Only new spend goes to the new cost center",
      },
    ],
  },
  {
    title: "App ids change only for a good reason",
    heads: ["I assume", "What I do", "Result"],
    more: [
      "A new id means the app itself changed, for example because it was rebuilt or replaced.",
      "I don't link the two ids. Joining them would mix the spend of two different apps.",
      "The old id stays on record, so its past spend doesn't move.",
    ],
    frames: [
      {
        picture: (
          <Fig says="An old app with id app2201 is rebuilt as a new app with id app2305.">
            <Block x={0} y={48} w={130} h={58} kind="stone">
              app2201
            </Block>
            <Go x1={140} y1={77} x2={260} y2={77} />
            <Txt x={200} y={62} anchor="middle">
              Rebuilt
            </Txt>
            <Block x={270} y={48} w={130} h={58}>
              app2305
            </Block>
            <Txt x={0} y={132}>
              Old app
            </Txt>
            <Txt x={270} y={132}>
              New app
            </Txt>
          </Fig>
        ),
        says: "A new id means the app itself changed",
      },
      {
        picture: (
          <Fig says="The old app is marked retired and the new app gets its own record.">
            <Txt x={14} y={18}>
              App record
            </Txt>
            <Block x={0} y={32} w={400} h={50} kind="sand" />
            <Txt x={14} y={63}>
              app2201
            </Txt>
            <Txt x={214} y={63}>
              retired 30 June
            </Txt>
            <Block x={0} y={88} w={400} h={50} kind="new" />
            <Txt x={14} y={119} bold>
              app2305
            </Txt>
            <Txt x={214} y={119} bold>
              new on 1 July
            </Txt>
          </Fig>
        ),
        says: "I retire the old id and add the new one",
      },
      {
        picture: (
          <Fig says="Each app keeps its own spend history.">
            <Bars
              heights={[44, 52, 50, 62, 60]}
              x={0}
              base={118}
              w={33}
              gap={5}
              fill={() => STONE}
            />
            <Bars
              heights={[36, 54, 70, 84, 96]}
              x={215}
              base={118}
              w={33}
              gap={5}
              fill={() => INK}
            />
            <Txt x={0} y={144}>
              app2201
            </Txt>
            <Txt x={215} y={144} bold>
              app2305
            </Txt>
          </Fig>
        ),
        says: "Each app keeps its own history",
      },
    ],
  },
]

/* --- Adding a provider or model: where each new piece plugs into the pipeline. Dashed is new. --- */
const STEP = { w: 128, h: 62, gap: 24.5 }
const at = (i: number) => i * (STEP.w + STEP.gap)

function Pipeline({
  first,
  fresh,
  plugs,
  says,
}: {
  first: string
  fresh: string[]
  plugs: { at: number; name: string[]; why: string }[]
  says: string
}) {
  const steps = [first, "Collector", "Landing", "Bronze", "SQL file", "Silver", "Gold", "Dashboard"]
  return (
    <div>
      <div className="lg:hidden">
        <Swipe />
      </div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={says}>
        <div className="min-w-[900px]">
          <Fig w={1200} h={208} says={says}>
            {steps.map((s, i) => (
              <g key={s}>
                {i > 0 && <Go x1={at(i) - STEP.gap + 3} y1={31} x2={at(i) - 3} y2={31} />}
                <Block
                  x={at(i)}
                  y={0}
                  w={STEP.w}
                  h={STEP.h}
                  kind={fresh.includes(s) ? "new" : i ? "ink" : "stone"}
                >
                  {s}
                </Block>
              </g>
            ))}
            {plugs.map((p) => (
              <g key={p.name[0]}>
                <Go x1={at(p.at) + 64} y1={104} x2={at(p.at) + 64} y2={68} />
                <Block x={at(p.at)} y={106} w={STEP.w} h={STEP.h} kind="new">
                  {p.name}
                </Block>
                <Txt x={at(p.at)} y={194} size={15}>
                  {p.why}
                </Txt>
              </g>
            ))}
          </Fig>
        </div>
      </div>
    </div>
  )
}

function Adding() {
  return (
    <div className="mt-8 space-y-14">
      <p className="flex flex-wrap gap-x-8 gap-y-2">
        <span className="flex items-center gap-2.5">
          <span className="h-5 w-8 border-2 border-dashed border-hm-ink" aria-hidden /> I add it
        </span>
        <span className="flex items-center gap-2.5">
          <span className="h-5 w-8 bg-hm-ink" aria-hidden /> Already there
        </span>
      </p>
      <Explain
        title="A new provider, like Mistral"
        more={[
          "Collector: fetches Mistral's cost report. SQL file: turns it into my columns.",
          "Team containers: a workspace or project for each team, so spend has an owner from the start.",
          "Source entry: one entry that tells the refresh, the checks and the alarms to watch it.",
          "Name in the checks: adds Mistral to the list of known providers.",
          "Ownership, US dollars, gold tables, alarms and dashboard work without changes. A new cloud also needs its name in four gold queries.",
        ]}
      >
        <div className="mt-6">
          <Pipeline
            first="Mistral"
            fresh={["Collector", "SQL file"]}
            plugs={[
              { at: 0, name: ["Team", "containers"], why: "Who spent it" },
              { at: 3, name: ["Source entry"], why: "What to watch" },
              { at: 5, name: ["Name in", "the checks"], why: "Known provider" },
            ]}
            says="A new provider needs five new pieces: a collector, a SQL file, team containers, a source entry and its name in the checks. Landing, bronze, silver, gold and the dashboard are already there."
          />
        </div>
      </Explain>
      <Explain
        title="A new model"
        more={[
          "Its spend counts from day one, because the cost report already includes it.",
          "Until the line is added, the model shows as unknown instead of being left out.",
        ]}
      >
        <div className="mt-6">
          <Pipeline
            first="New model"
            fresh={[]}
            plugs={[{ at: 5, name: ["One line in", "the model list"], why: "Unknown until then" }]}
            says="A new model needs one line in the model list. Everything else is already there."
          />
        </div>
      </Explain>
    </div>
  )
}

export function Watch() {
  return (
    <section id="watch" aria-labelledby="watch-title" className="section">
      <div className="wrap">
        <h2 id="watch-title" className="display h2">
          What could go wrong
        </h2>
        <div className="section-body">
          <Hint>Interactive: click any title to read more.</Hint>
          <div className="h-4" />
          <Stories>
            {RISKS.map((r) => (
              <Story key={r.title} heads={["What happens", "What I do", "Result"]} {...r} />
            ))}
          </Stories>
        </div>

        <h3 className="display h3 part">How it scales</h3>
        <p className="mt-4 max-w-2xl leading-snug">
          More AI calls add very few rows, because cost reports arrive as hourly or daily totals.
          New apps, models and providers add most of them.
        </p>
        <Stories className="mt-10">
          {SCALE.map((s) => (
            <Story key={s.title} heads={["Today", "The limit", "Next step"]} {...s} />
          ))}
        </Stories>

        <h3 className="display h3 part">Adding a provider or model</h3>
        <Adding />

        <h3 className="display h3 part">What I assumed</h3>
        <Stories className="mt-10">
          {ASSUMED.map((a) => (
            <Story key={a.title} heads={["I assume", "If that's wrong", "What I'd do"]} {...a} />
          ))}
        </Stories>
      </div>
    </section>
  )
}
