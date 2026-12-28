import icons from "@/data/icons.json"
import { cn } from "@/lib/utils"

export type LogoName = keyof typeof icons

/** A brand logo from the bundled Iconify subset (scripts/icons.mjs), drawn inline so the page works offline. */
export function Logo({
  name,
  className,
  title,
}: {
  name: LogoName
  className?: string
  title?: string
}) {
  const icon = icons[name]
  return (
    <svg
      viewBox={`0 0 ${icon.width} ${icon.height}`}
      className={cn("size-6 shrink-0", className)}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: static, bundled Iconify SVG bodies
      dangerouslySetInnerHTML={{ __html: icon.body }}
    />
  )
}

/** A channel's mark: its own logo, and for a cloud product the cloud's logo as a badge on the corner.
 *  The badge is tinted, or white when the mark sits on sand, so its disc always shows. Too small to read under 32px. */
export function ChannelLogo({
  logo,
  cloud,
  onSand,
  className,
  title,
}: {
  logo: LogoName
  cloud?: LogoName
  onSand?: boolean
  className?: string
  title?: string
}) {
  return (
    <span
      className={cn("relative block shrink-0", className)}
      role={title ? "img" : undefined}
      aria-label={title}
    >
      <Logo name={logo} className="size-full" />
      {cloud && (
        <span
          className={cn(
            "absolute -bottom-[26%] -right-[30%] grid size-[68%] place-items-center rounded-full",
            onSand ? "bg-white" : "bg-[#ebe6df]",
          )}
        >
          <Logo name={cloud} className="size-[74%]" />
        </span>
      )}
    </span>
  )
}
