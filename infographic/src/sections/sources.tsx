import { Check, X } from "lucide-react"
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
      lede="For money, I trust the cost report. OpenAI and Anthropic also have a usage API, so their cost reports get a second check."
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
                  {/* Drawn against one day, the oldest any of them gets. */}
                  <td className="w-[19%]">
                    <span className="block font-semibold leading-tight">{s.age}</span>
                    <span className="mt-1.5 block h-2 bg-hm-sand" aria-hidden>
                      <span
                        className="block h-full bg-hm-ink"
                        style={{ width: `${(s.ageHours / 24) * 100}%` }}
                      />
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="note">
        Age is from the call to my tables, measured on my own test calls from 24 to 28 December.
      </p>
    </Section>
  )
}
