import { ArrowUpRight, Check, X } from "lucide-react"
import { ChannelLogo } from "@/components/logo"
import { Section, Swipe } from "@/components/section"
import { channel, type Has, SOURCES } from "@/data/content"

function Mark({ has, what }: { has: Has; what: string }) {
  return has === "yes" ? (
    <span role="img" aria-label={`${what}: yes`}>
      <Check className="size-6" />
    </span>
  ) : (
    <span role="img" aria-label={`${what}: no`} className="text-[#a79d92]">
      <X className="size-6" />
    </span>
  )
}

const HEAD = [
  "",
  "Cost report",
  "Token counts from",
  "Cost by token type",
  "Request count",
  "Finest detail",
  "Names the app by",
  "Alarm after",
  "How old the data is",
]

export function Sources() {
  return (
    <Section
      id="sources"
      title="What each provider sends"
      lede="Spend comes from each provider's cost report. For OpenAI and Anthropic, I also check it against their usage API."
    >
      <Swipe />
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Provider comparison">
        <table className="w-full min-w-[1160px] text-left">
          <thead>
            <tr className="table-head">
              {HEAD.map((h) => (
                <th
                  key={h || "provider"}
                  scope="col"
                  className="pb-2 pr-6 align-bottom font-normal leading-tight last:pr-0"
                >
                  {h || <span className="sr-only">Provider</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SOURCES.map((s) => {
              const c = channel(s.id)
              return (
                <tr
                  key={s.id}
                  className="border-b border-hm-stone last:border-b-0 [&>*:last-child]:pr-0 [&>*]:py-3.5 [&>*]:pr-6"
                >
                  <th scope="row">
                    <span className="display flex items-center gap-4 whitespace-nowrap h4">
                      <ChannelLogo logo={c.logo} cloud={c.cloud} className="size-8" /> {c.name}
                    </span>
                  </th>
                  <td className="min-w-44 max-w-56 leading-snug">{s.bill}</td>
                  <td className="whitespace-nowrap">{s.tokens}</td>
                  <td>
                    <Mark has={s.tokenCost} what="Cost by token type" />
                  </td>
                  <td>
                    <Mark has={s.requests} what="Request count" />
                  </td>
                  <td>{s.detail}</td>
                  <td className="whitespace-nowrap">{s.names}</td>
                  <td className="whitespace-nowrap">{s.alarmHours} hours</td>
                  <td className="w-[19%]">
                    <a
                      href={s.ageDoc}
                      target="_blank"
                      rel="noreferrer"
                      className="relative inline-flex items-start gap-1.5 font-semibold leading-tight hover:text-hm-red"
                    >
                      {s.age}
                      <ArrowUpRight className="size-4 shrink-0 text-hm-red" aria-hidden />
                      <span className="sr-only">, {c.name} documentation, opens in a new tab</span>
                    </a>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="note">
        How old the data is comes from each provider's documentation. Click one to read it. OpenAI
        gives no figure, but on my own test calls it took under an hour.
      </p>
    </Section>
  )
}
