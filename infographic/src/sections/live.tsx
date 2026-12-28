import lambdas from "@/assets/aws/lambdas.webp"
import landing from "@/assets/aws/landing.webp"
import schedules from "@/assets/aws/schedules.webp"
import tables from "@/assets/aws/tables.webp"
import { Logo, type LogoName } from "@/components/logo"
import { Section, Shot } from "@/components/section"

const STAGES: { logo: LogoName; name: string; src: string; alt: string }[] = [
  {
    logo: "logos:aws-eventbridge",
    name: "7 schedules",
    src: schedules,
    alt: "AWS console: seven EventBridge schedules, all enabled",
  },
  {
    logo: "logos:aws-lambda",
    name: "8 Lambda functions",
    src: lambdas,
    alt: "AWS console: the collector Lambda functions",
  },
  {
    logo: "logos:aws-s3",
    name: "Original files, by provider",
    src: landing,
    alt: "AWS console: the S3 landing bucket with a folder per provider",
  },
  {
    logo: "logos:aws-glue",
    name: "27 Iceberg tables",
    src: tables,
    alt: "AWS console: the S3 Tables bucket with bronze, silver and gold tables",
  },
]

export function Live() {
  return (
    <Section id="live" title="Running in AWS today" lede="Captured 25 December 2026." tone="ink">
      <ul className="grid gap-x-8 gap-y-12 md:grid-cols-2">
        {STAGES.map((s) => (
          <li key={s.name}>
            <Shot
              src={s.src}
              alt={s.alt}
              title={
                <>
                  <Logo name={s.logo} className="size-8" /> {s.name}
                </>
              }
              imgClassName="aspect-[2080/1050] object-cover object-top"
            />
          </li>
        ))}
      </ul>
    </Section>
  )
}
