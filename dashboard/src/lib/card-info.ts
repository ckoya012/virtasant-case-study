/**
 * What every chart and table card shows, keyed by its card id: the hover text behind the info
 * icon next to its title (components/blocks.tsx Card). `what` says what is drawn; `read` how to
 * read it. A card id missing here shows no icon (tested in card-info.test.ts).
 */
export const CARD_INFO: Record<string, { what: string; read: string }> = {
  // Overview
  "ov-trend": {
    what: "Billed spend in US dollars for each day, week or month of the range, split by the group you pick (channel by default).",
    read: "Each colour is one group; the top 8 are named and the rest are Other. Switch to lines to compare groups, or 100% share to see the mix shift. On long ranges, drag the slider below to zoom.",
  },
  "ov-tree": {
    what: "Where the range's spend lands in the org: departments, split into their teams, split into the apps those teams own.",
    read: "Each box's area is its share of spend, so the biggest boxes are the biggest costs. Boxes inside a colour belong to one department. Click a box to filter the dashboard to it.",
  },
  "ov-sun": {
    what: "How the money reaches the model vendors: bought direct (OpenAI, Anthropic, Google AI Studio) or through a cloud (AWS Bedrock, Azure OpenAI, GCP Vertex AI).",
    read: "The bar is all the spend in the range, cut into channels by share. Under it, each channel's amount and share, direct ones first. Click a channel to filter the dashboard to it.",
  },
  "ov-movers": {
    what: "The groups whose spend changed most between the range and the comparison window.",
    read: "Sorted by the size of the change in dollars, up or down. Red means spend went up, green down; 'new' had no spend before.",
  },
  // Spend breakdown
  "bd-pivot": {
    what: "Billed spend for the range, broken down by a row dimension you choose and, optionally, a column dimension.",
    read: "Each row is one value of the row dimension; with a column dimension, each cell is the spend where the two meet, and Total sums the row.",
  },
  "bd-cc": {
    what: "Spend per finance cost center, month by month.",
    read: "Each bar is a month and each colour a cost center, stacked to the month's total: what finance charges back to each budget holder.",
  },
  "bd-fam": {
    what: "Spend on each model family (models priced and compared together, such as Claude Sonnet or Gemini Flash), split by the channel it was bought through.",
    read: "A family with several colours is bought more than one way, which is where a cheaper channel can save money.",
  },
  // Usage
  "us-types": {
    what: "Tokens used each day, week or month, split by type: uncached input, cached input (served from the prompt cache), cache writes and output.",
    read: "A growing cached-input band means prompt caching is working, since cached input costs a fraction of normal input. Output tokens usually cost the most per token.",
  },
  "us-req": {
    what: "API requests by app over time, from the OpenAI and Claude usage APIs.",
    read: "Cloud channels (Bedrock, Azure, Vertex, AI Studio) don't report requests, so their apps don't appear here.",
  },
  "us-eff": {
    what: "How each app uses tokens: requests, tokens per request, output tokens per input token, and cache hit rate.",
    read: "High tokens per request point at long prompts or answers; a high output ÷ input at long answers. A low cache hit rate on repeated prompts is a saving waiting to happen.",
  },
  // Spend drivers
  "dr-bridge": {
    what: "Why spend changed from last month to this month, as an exact bridge: the previous month's spend, then each driver, then this month's.",
    read: "Volume is using more or fewer tokens; mix is shifting between cheaper and dearer models; price is paying a different rate per token; new and stopped are spend that started or ended. Green bars lower spend, red raise it, and they add up exactly to the change.",
  },
  "dr-trend": {
    what: "Monthly billed spend, tokens used and the blended price per million tokens, one above the other over the same months.",
    read: "When spend rises with tokens, usage drove it. When spend rises faster than tokens, the price went up: dearer models or fewer discounts.",
  },
  "dr-movers": {
    what: "The individual lines (channel, team env, app and model) whose spend changed most in the chosen month.",
    read: "Each row's change is split into the same drivers as the bridge above, so you can see which app or model caused a volume or price effect.",
  },
  // Spend patterns
  "pt-heat": {
    what: "When spend (or tokens or requests) happens, as a grid. Daily: rows are weeks, months or a dimension such as team; columns are the day of week, day of month or month. Weekly: weeks across the range (or week of the month by month). Monthly: months across the range (or month of the year by year).",
    read: "Darker cells mean more per day. Each cell is an average per calendar day, so a busy Monday compares fairly with a quiet Sunday. Click a row to filter to it.",
  },
  "pt-weekday": {
    what: "The average spend (or tokens or requests) on each day of the week, over every week in the range.",
    read: "Weekend bars are lighter. A large weekday-to-weekend gap means usage follows people's working hours; a flat profile means automated or customer-facing traffic.",
  },
  // Channels & price
  "ch-heat": {
    what: "The price paid for the same work: US dollars per million tokens for each model on each channel it was bought through, averaged over the range (so Day / Week / Month doesn't apply). Billed is after discounts and credits; list is before.",
    read: "Read across a row to compare channels for one model. Darker is dearer; an empty cell means the model isn't bought there. The models with the most spend come first.",
  },
  "ch-save": {
    what: "For each model, the cheapest channel and what the range would have cost if every channel's tokens had been bought at that price.",
    read: "The saving is an upper bound: it assumes any channel can carry any workload, and ignores commitments and data-residency needs.",
  },
  "ch-cmp": {
    what: "Models bought through more than one channel, with each channel's price per million tokens side by side.",
    read: "Bars of one model at very different heights mean the same work costs differently depending on where it's bought.",
  },
  "ch-scatter": {
    what: "Every model and channel placed by its input price (across) and output price (up), both on log scales.",
    read: "Bubble size is spend and colour is the model's vendor. Big bubbles in the top right are expensive models carrying a lot of spend: the first places to look for savings.",
  },
  // Budgets
  "bu-bullet": {
    what: "Each team env's month against its monthly budget.",
    read: "The solid bar is spend so far, the light bar the run-rate forecast for the whole month, and the dark tick the budget. A forecast past the tick is heading over budget.",
  },
  "bu-trend": {
    what: "Monthly spend per team env, stacked, against the total of all budgets.",
    read: "Bars above the budget line are months the organisation spent more than planned. Budgets change in January 2025, July 2025 and January 2026.",
  },
  "bu-runway": {
    what: "How many days each team env's remaining budget lasts at its current daily spend.",
    read: "Red means the budget runs out before the month ends; 'exhausted' means it already has.",
  },
  // Waste
  "wa-trend": {
    what: "Spend that needs attention over time, by category: no owner, a team but no app, a retired API key, or a non-production environment.",
    read: "Each line is counted once, under its first category, so the areas add up. Spend that grows here is spend nobody is accountable for.",
  },
  "wa-cache": {
    what: "Each app's share of input tokens served from the prompt cache.",
    read: "Cached input is far cheaper than normal input. Apps in red (under 10%) that send repeated prompts are the likeliest savings.",
  },
  "wa-items": {
    what: "The largest individual lines in a waste category, with every signal that flagged them.",
    read: "Start from the top: these are the biggest dollar amounts to assign an owner to, retire or move.",
  },
  "wa-save": {
    what: "Models that were bought through a dearer channel when the same model is available cheaper elsewhere.",
    read: "The saving is what the range would have cost at the cheapest channel's price per million tokens.",
  },
  // Attribution
  "at-trend": {
    what: "How each dollar was tied to an owner over time: by API key, cloud resource tag, request label, the app's own resource or project, or only the team.",
    read: "More of the top rules (key, tag) means precise ownership. A growing 'team only' or 'unattributed' band is spend that needs an owner. Click a band to filter to it.",
  },
  "at-method": {
    what: "Spend in the range by attribution method, with each method's share.",
    read: "Methods that name an app are good; team-only and unattributed spend is what still needs an owner.",
  },
  "at-gaps": {
    what: "Spend tied to a team env but no app, or to nobody, with the team env and channel it came through.",
    read: "Each row tells the owning team where to look: tag the resource or move the traffic onto an app's own key.",
  },
  // Trust
  "tr-recon": {
    what: "Each vendor's usage API against its billing API, per day and model: OpenAI by tokens, Claude by requests. By week or month, a cell shows the worst status of its days.",
    read: "Match means the two agree within 2%. Mismatch, billing-only or usage-only days are worth investigating; today's rows are provisional while data still arrives.",
  },
  "tr-dq": {
    what: "The data-quality checks (Great Expectations) of the latest pipeline refresh, with the worst result per check.",
    read: "Pass is good, warn needs a look, fail means a number on the dashboard may be wrong. Hover a detail to read it in full.",
  },
  "tr-health": {
    what: "How fresh each provider's data is against the delay it is allowed (its SLA), and when each collector last ran.",
    read: "Stale means data is older than its SLA: recent days for that channel may be incomplete.",
  },
  "tr-issues": {
    what: "Settled days where the usage API and the billing API differ by more than 2%.",
    read: "A positive change means the bill is above usage. Repeated gaps on one model point at a metering or pricing problem to raise with the vendor.",
  },
  "tr-close": {
    what: "Months freeze once their bills settle (day 10 of the next month); any later change is logged as a restatement.",
    read: "A restatement is a closed month whose spend changed afterwards, such as a provider credit. Its change shows against the number originally reported.",
  },
  // Explore
  "ex-pivot": {
    what: "A free pivot over every gold row in the range: up to three row dimensions by one column dimension.",
    read: "Cells are billed spend. Sort by any column and export the result as CSV.",
  },
};
