# Design system

Two surfaces share one palette. The dashboard is a tool: rounded, quiet and dense. The infographic is a poster you scroll: square, ruled and large. Keep each one consistent with itself. Do not carry shapes from one to the other.

## Principles

1. **Clickable things look clickable, and nothing else does.** In the dashboard a chevron ends every row that opens something. In the infographic a red square with a plus marks every part you can click, and turns to a minus once it is open.
2. **The page says where you are.** The dashboard tints the current view in the menu. The infographic draws four pixels of red under the current section.
3. **Same meaning, same mark.** One tint for rows, one focus ring, one legend, one table head.
4. **Space groups before lines do.** Things that belong together sit closer than things that do not. A rule marks a new part, never a box around one.
5. **Explain on the thing itself.** A legend is drawn with the chart's own marks. A sentence describing colours is the last resort.

## Shared palette

| Name  | Value     | Use                                            |
| ----- | --------- | ---------------------------------------------- |
| Ink   | `#222222` | Text, filled marks                             |
| Red   | `#e50010` | The main action, the current choice, a problem |
| Stone | `#d6cfc6` | Edges of controls, rules in the infographic    |
| Sand  | `#f4f1ec` | Chosen rows in the menu, tinted sections       |
| Grey  | `#6b6560` | Secondary text                                 |

## Shared type and names

Titles and figures are Archivo, bold and 76% wide, on both surfaces. It is the one thing you see first on each, so it is what makes them a pair. The dashboard loads a single 15 KB cut of it. Running text is Hanken Grotesk in the dashboard and Archivo at normal width in the infographic.

Providers have the same names everywhere: OpenAI, Anthropic, Google AI Studio, GCP Vertex AI, Azure OpenAI, AWS Bedrock. Their logos are drawn differently on each surface: small and flat in the dashboard, larger with a cloud badge in the infographic.

## Dashboard

Tokens live in `dashboard/src/app/globals.css`, parts in `dashboard/src/components/blocks.tsx`.

### Space

| Token           | Size           | Between                                                        |
| --------------- | -------------- | -------------------------------------------------------------- |
| `--section-gap` | 48px           | One card and the next                                          |
| `--section-pad` | 24px           | A card's rule and its title; a control and the figures it sets |
| `--head-gap`    | 20px           | A card's title and its content                                 |
| `--kpi-pad`     | 24px           | A headline figure and the hairlines beside it                  |
| `.page-x`       | 20, 32 or 40px | The page and the window, by width                              |

Rows that open something are at least 44px high and tint with `--subtle` under the pointer. The filter bar's controls and menu items tint with sand, because they sit on white already.

### Edges

| Edge                             | Means                                                             |
| -------------------------------- | ----------------------------------------------------------------- |
| 1px `--border`                   | A new card, or the next row. The last row has none                |
| 1px `--input`                    | A control you can change                                          |
| 2px ink ring                     | Keyboard focus                                                    |
| `shadow-raised`                  | A control that sits on the page: the filter bar, the question box |
| `shadow-float`                   | Something over the page: menus, tooltips                          |
| Shaded side edge (`.scroll-cue`) | More to see that way                                              |

The first card in a view has no rule, because the filter bar's rule is already there.

### Type

| Size | Use                                                                                   |
| ---- | ------------------------------------------------------------------------------------- |
| 12px | Chart axes, menu group names, badges, citation numbers                                |
| 13px | Table heads, legends, dates, chart pickers                                            |
| 14px | Text, tables, menus                                                                   |
| 16px | The brand, answers and questions in Ask                                               |
| 20px | `.text-section`: card titles and the main headings in an answer, in Archivo           |
| 32px | `.text-display` and `.text-figure`: the view's title and headline figures, in Archivo |

Hanken Grotesk uses three weights: 400 for text, 500 for controls, 600 for names and totals. Archivo has one, 700. Sizes are the same on a phone.

### Icons

Icons come from Lucide, at 16px beside text and 20px on their own. Arrows are drawn icons, never typed characters. An up or down arrow in a headline figure is heavier (2.5) so it holds its own beside bold text.

A chart picker shows an icon and a word: Bars, Lines, Area, Share, Donut. In a card under 896px wide it shows icons only, and the name appears on hover.

### Corners

| Token  | Size | Use                                             |
| ------ | ---- | ----------------------------------------------- |
| `xs`   | 3px  | Swatches and small marks                        |
| `sm`   | 4px  | Cells, checkboxes, citation numbers             |
| `md`   | 6px  | Menu items                                      |
| `lg`   | 8px  | Selects, the menu's current view, empty states  |
| `xl`   | 12px | Menus and tooltips                              |
| `2xl`  | 16px | The question box, the filter bar on a phone     |
| `full` |      | Capsules: the filter bar, chart pickers, badges |

### Parts

- `Card`: a titled part of a view. Controls go in `actions`, a sentence in `subtitle`.
- `ClickRow` in a table, `RowButton` in a list: a row that opens something.
- `Key` and `Swatch`: a legend drawn outside the chart.
- `Empty`: says why there is nothing to show.
- `skeletons.tsx` uses the same tokens. Change a part and its skeleton together.

## Infographic

Classes live in `infographic/src/index.css`, parts in `infographic/src/components/section.tsx`.

### Space

| Class           | Phone | Wide  | Between                                |
| --------------- | ----- | ----- | -------------------------------------- |
| `.section`      | 80px  | 112px | A section's edge and its content       |
| `.section-body` | 40px  | 56px  | A section's heading and its content    |
| `.part`         | 80px  | 96px  | One part of a section and the next     |
| `.part-body`    | 24px  | 24px  | A part's heading and its content       |
| `.note`         | 16px  | 16px  | Content and the footnote under it      |
| `.row`          | 14px  | 14px  | A row's text and its rule              |
| `.row-tall`     | 20px  | 20px  | The same, for rows that hold a picture |

The opening, the architecture section and the footer have their own, tighter padding.

### Type

| Size              | Use                                                                  |
| ----------------- | -------------------------------------------------------------------- |
| 15px, `text-sm`   | Notes, table heads, chart labels, sample rows                        |
| 17px, `text-base` | Text, row names, buttons                                             |
| 20px, `text-lg`   | The sentence beside a section heading, small headings, the questions |
| 14, 16 and 18px   | Labels inside a diagram: detail, name, table name                    |

Headings and large figures are `.h2`, `.h3`, `.h4` and `.figure`.

### Icons

Every Lucide icon has a stroke of 2.5, set once in `index.css`. Arrows are drawn icons, except in the before and after pairs inside the architecture diagram.

### Rules

| Rule      | Means                                                                    |
| --------- | ------------------------------------------------------------------------ |
| 1px stone | The next row. The last row has none                                      |
| 2px ink   | A table or an answer starts here                                         |
| 4px       | A choice, red when it is the current one. Also the parts of the key name |

### Parts

- `Hint`: says what a click does, above the thing it works on.
- `Tap`: the red square. Use it only on things you can click.
- `Section`, `Side`, `Shot`: a section, a heading beside its picture, a screenshot that opens.
- `Story`, `Explain` (`components/figure.tsx`): a story in three frames, and a title that opens the detail under it. The picture has to make sense before anyone clicks.
- `Fig`, `Block`, `Go`, `Bars`, `Cells`: the pieces every picture is drawn with. Ink is what I chose, stone is the old or other way, a dashed ink edge is new and a dashed red edge is a problem or a gap. Labels go inside the picture.
- `.h2`, `.h3`, `.h4`: section, part and item headings.

Corners are square and nothing has a shadow. Diagrams are placed by hand and keep their own spacing.
