import { ArrowDown, Minus, MoveHorizontal, Plus } from "lucide-react"
import { type ReactNode, useRef, useState } from "react"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

/** One part of the page. The sentence sits beside the heading, so the two close the full width together. */
export function Section({
  id,
  title,
  lede,
  tone = "white",
  children,
}: {
  id: string
  title: string
  lede?: string
  tone?: "white" | "sand" | "ink"
  children: ReactNode
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn(
        "section",
        tone === "sand" && "bg-hm-sand",
        tone === "ink" && "bg-hm-ink text-white",
      )}
    >
      <div className="wrap">
        <div className="grid gap-x-8 gap-y-4 lg:grid-cols-12 lg:items-end">
          <h2
            id={`${id}-title`}
            className={cn("display h2", lede ? "lg:col-span-8" : "lg:col-span-12")}
          >
            {title}
          </h2>
          {lede && (
            <p className="max-w-xl text-pretty text-lg leading-snug lg:col-span-4 lg:pb-1.5">
              {lede}
            </p>
          )}
        </div>
        <div className="section-body">{children}</div>
      </div>
    </section>
  )
}

/** A heading on the left with its table or picture on the right. */
export function Side({
  title,
  note,
  first,
  id,
  children,
}: {
  title: string
  note?: string
  first?: boolean
  id?: string
  children: ReactNode
}) {
  const Heading = first ? "h2" : "h3"
  return (
    <div className={cn("grid gap-x-8 gap-y-6 lg:grid-cols-12", !first && "part")}>
      <div className="lg:col-span-4">
        <Heading id={id} className={cn("display", first ? "h2" : "h3")}>
          {title}
        </Heading>
        {note && <p className="mt-4 max-w-sm leading-snug">{note}</p>}
      </div>
      <div className="min-w-0 lg:col-span-8">{children}</div>
    </div>
  )
}

/** The one mark that means "you can click this"; a minus once it is open. The diagrams draw the same square in their boxes. */
export function Tap({ open, className }: { open?: boolean; className?: string }) {
  const Icon = open ? Minus : Plus
  return (
    <span
      className={cn("grid size-6 shrink-0 place-items-center bg-hm-red text-white", className)}
      aria-hidden
    >
      <Icon className="size-4" />
    </span>
  )
}

/** Says what a click does, above the thing it works on. `swipe`: that thing is a wide diagram. */
export function Hint({ swipe, children }: { swipe?: boolean; children: ReactNode }) {
  return (
    <div className="no-print mb-6">
      <p className="flex items-center gap-3">
        <Tap /> {children}
      </p>
      {swipe && <Swipe />}
    </div>
  )
}

/** Under 1300px the wide diagrams scroll sideways; say so. */
export function Swipe() {
  return (
    <p className="no-print my-3 flex items-center gap-2 first:mt-0 text-base min-[1300px]:hidden">
      <MoveHorizontal className="size-5 text-hm-red" aria-hidden /> Swipe sideways to see it all
    </p>
  )
}

/** A table with rules. A row whose first cell is null continues the row above. */
export function Rows({ head, rows, big }: { head: string[]; rows: ReactNode[][]; big?: boolean }) {
  const cols = head.length === 3 ? "md:grid-cols-[1fr_1.05fr_1.3fr]" : "md:grid-cols-[1fr_1.15fr]"
  return (
    <div role="table">
      <div role="row" className={cn("table-head hidden gap-x-8 pb-2 md:grid", cols)}>
        {head.map((h) => (
          <span key={h} role="columnheader">
            {h}
          </span>
        ))}
      </div>
      <div role="rowgroup" className="max-md:border-t-2 max-md:border-hm-ink">
        {rows.map((r, i) => (
          <div
            key={i}
            role="row"
            className={cn(
              "grid items-baseline gap-x-8 gap-y-1 py-3.5",
              i > 0 && r[0] !== null && "border-t border-hm-stone",
              r[0] === null && "pt-0",
              cols,
            )}
          >
            {r.map((c, j) => (
              <span
                key={head[j]}
                role="cell"
                className={cn(
                  "leading-snug",
                  !j && (big ? "display h4" : "font-semibold"),
                  c === null && "max-md:hidden",
                )}
              >
                {j > 0 && head.length === 3 && (
                  <span className="font-medium md:hidden">{head[j]}: </span>
                )}
                {c}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

/** An opened screenshot taller than the screen. While there is more below, a button says so and scrolls to it.
 *  It is measured, not assumed: on a phone the same picture fits and needs no hint. */
function TallImage({ src, alt }: { src: string; alt: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  const measure = () => {
    const el = box.current
    if (el) setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 8)
  }
  return (
    // Starts below the close button, which would otherwise sit on the scrollbar.
    <div className="relative mt-8 min-w-0">
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard */}
      <div
        ref={box}
        tabIndex={0}
        onScroll={measure}
        className="scroller max-h-[calc(88vh-2rem)] overflow-y-auto motion-safe:scroll-smooth"
      >
        <img
          ref={(img) => {
            if (!img) return
            const watch = new ResizeObserver(measure)
            watch.observe(img)
            return () => watch.disconnect()
          }}
          src={src}
          alt={alt}
          className="mx-auto w-full max-w-[1100px]"
        />
      </div>
      {more && (
        <button
          type="button"
          onClick={() => box.current?.scrollBy({ top: box.current.clientHeight * 0.8 })}
          className="press absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-3 whitespace-nowrap bg-hm-ink pr-5 font-semibold text-white"
        >
          <span className="grid size-12 place-items-center bg-hm-red" aria-hidden>
            <ArrowDown className="size-6" />
          </span>
          Scroll down to see the rest
        </button>
      )}
    </div>
  )
}

/** A screenshot that opens full size. The title is part of the button, so all of it is clickable. A tall one opens at full width and scrolls. */
export function Shot({
  src,
  alt,
  title,
  className,
  imgClassName,
  tall,
}: {
  src: string
  alt: string
  title?: ReactNode
  className?: string
  imgClassName: string
  tall?: boolean
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={`Enlarge: ${alt}`}
          className="press group block w-full text-left"
        >
          {title && (
            <span className="display mb-3 flex items-center gap-3 h4 group-hover:underline group-hover:decoration-2 group-hover:underline-offset-4">
              {title}
            </span>
          )}
          <span className={cn("relative block overflow-hidden bg-white", className)}>
            <img src={src} alt="" className={cn("w-full", imgClassName)} />
            <Tap className="absolute bottom-0 right-0 size-9" />
          </span>
        </button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="max-w-[min(1500px,94vw)] p-3 sm:max-w-[min(1500px,94vw)]"
      >
        <DialogTitle className="sr-only">{alt}</DialogTitle>
        {tall ? (
          <TallImage src={src} alt={alt} />
        ) : (
          <img src={src} alt={alt} className="max-h-[88vh] w-full object-contain" />
        )}
      </DialogContent>
    </Dialog>
  )
}
