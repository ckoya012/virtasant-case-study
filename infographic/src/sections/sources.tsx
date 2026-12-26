import { Check, Minus } from "lucide-react";
import { Logo } from "@/components/logo";
import { Section, Swipe } from "@/components/section";
import { channel, type Has, SOURCES } from "@/data/content";

function Mark({ has, what }: { has: Has; what: string }) {
  return has === "yes" ? (
    <span role="img" aria-label={`${what}: yes`} >
      <Check className="size-6" strokeWidth={2.5} />
    </span>
  ) : (
    <span role="img" aria-label={`${what}: no`} className="text-[#a79d92]">
      <Minus className="size-6" />
    </span>
  );
}

const HEAD = ["", "The bill", "Usage API", "Cost by token type", "Request count", "Finest detail", "Names the app by", "Arrives", "Alarm after"];

export function Sources() {
  return (
    <Section id="sources" title="What each provider sends" lede="Only OpenAI and Claude send a usage count to check the bill against." tone="paper">
      <Swipe />
      <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label="Provider comparison">
        <table className="w-full min-w-[1120px] border-separate border-spacing-y-2 text-left">
          <thead>
            <tr>
              {HEAD.map((h) => (
                <th key={h || "provider"} scope="col" className="px-3 pb-2 align-bottom text-[15px] font-medium">
                  {h || <span className="sr-only">Provider</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SOURCES.map((s) => {
              const c = channel(s.id);
              return (
                <tr key={s.id} className="[&>*]:bg-white [&>*]:px-3 [&>*]:py-4 [&>*:first-child]:rounded-l-2xl [&>*:first-child]:pl-5 [&>*:last-child]:rounded-r-2xl">
                  <th scope="row">
                    <span className="flex items-center gap-3 whitespace-nowrap text-lg font-semibold">
                      <Logo name={c.logo} className="size-8" />
                      <span>
                        {c.name}
                        {!s.live && <span className="block text-[15px] font-medium text-hm-red">No real bill yet</span>}
                      </span>
                    </span>
                  </th>
                  <td className="max-w-52 text-[15px] leading-snug">{s.bill}</td>
                  <td>
                    <Mark has={s.usage ? "yes" : "no"} what="Usage API" />
                  </td>
                  <td>
                    <Mark has={s.tokenCost} what="Cost by token type" />
                  </td>
                  <td>
                    <Mark has={s.requests} what="Request count" />
                  </td>
                  <td className="font-semibold">{s.detail}</td>
                  <td className="text-[15px]">{s.names}</td>
                  <td className="whitespace-nowrap text-[15px]">{s.every}</td>
                  <td className="whitespace-nowrap text-[15px]">{s.alarmHours} hours</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
