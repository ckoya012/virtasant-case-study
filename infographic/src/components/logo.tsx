import icons from "@/data/icons.json";
import { cn } from "@/lib/utils";

export type LogoName = keyof typeof icons;

/** A brand logo from the bundled Iconify subset (scripts/icons.mjs), drawn inline so the page works offline. */
export function Logo({ name, className, title }: { name: LogoName; className?: string; title?: string }) {
  const icon = icons[name];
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
  );
}
