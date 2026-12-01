# AI Food Planner & Picnic automation

The Food Planner (tab **Food Planner**) plans food, drinks and household products in fixed
3-day cycles and prepares the Picnic cart. It never orders or pays: the user approves the
delivery slot and completes the order in Picnic (or through the existing, flag-gated
approval flow in *Boodschappen*).

## Cycle and schedule

- Cycles start on **1 December 2026** and then every 3 days (Europe/Amsterdam): 1, 4, 7 Dec, …
- The Worker checks hourly when the host runs Cron Triggers. Online research defaults to
  08:00 in Amsterdam every three calendar days and can be set to every two days.
- **No double planning:** an account lease prevents concurrent planners, and each scheduled
  research slot or manual research date can be claimed once. A saved winner can resume the same
  cart operation after interruption.
- **No backfill:** if a start date was missed, only the current cycle is planned, never the
  missed ones (`decideRun` in `src/lib/foodPlanner/schedule.ts`).
- **App-open fallback:** if the cron did not run (e.g. the host does not support Cron
  Triggers), opening the app on a due day starts the same server run. The server
  de-duplicates, so this cannot plan twice.
- **Scheduled Sites task (MCP):** `POST /mcp` offers two tools, `planner_status` and
  `planner_run_current_cycle`, for a scheduled OpenAI Sites task that runs while the app is
  closed. They use the signed-in Site identity, the same de-duplicated run, and cannot approve
  a delivery, order or pay. Connect the published Site plugin and create the task in Sites;
  publishing `/mcp` alone does not create a task.

## Planning pipeline (server, `worker/project73/plannerRun.ts`)

1. Claim the run and check that the cycle is due.
2. Book completed Picnic orders into the stock (`delivery.getDeliverySummaries` /
   `delivery.getDelivery`, read-only). Each order is imported once; a product is linked to an
   ingredient by its product id from the app's own shopping lists, or only when exactly one
   ingredient accepts its name. An empty cart is not purchase evidence.
3. Optional multi-stage OpenAI research, followed by deterministic recipe validation.
4. Generate candidate menus with 3 days of breakfast, lunch, dinner and snacks at the
   active kcal/protein targets, including at least 2 different breakfasts and 2 quick dinners.
   The daily checks use 250 g vegetables and 200 g fruit as adult targets.
   [Voedingscentrum on vegetables and fruit](https://www.voedingscentrum.nl/encyclopedie/groente.aspx)
   The planner aims for
   one free treat meal per week; about 50 % new vs familiar dishes; 14-day cool-down;
   leftovers and freezer portions; drinks (Cola Zero + 2 rotating); household products only
   when they are probably running out; stock questions for uncertain items.
5. Compare complete menus and check the best candidates against current Picnic package prices
   and availability. Try cheaper available packages if needed. Save the best eligible menu
   before cart work. Incomplete, over-budget or unverified baskets require attention.
6. Cart sync with `applyCartPlan` (target-based diff). Only units the app itself added are
   ever removed; products the user added by hand stay untouched. If the user removes an
   app-added product, it is not re-added for that cycle and the removal is learned from.
7. Delivery proposal: the first **evening** slot (from 17:00 by default, adjustable in *Instellingen*) on or after the cycle day.
   If no evening slot exists, the best alternative is shown and needs explicit approval.
   The slot is only selected at Picnic after the user taps "Keur dit tijdvak goed".
8. Budget summary: food + drinks against €60, household separate, delivery/fees separate,
   and the total. Overruns are shown with the amount.

## Endpoints

| Route | Body | What it does |
| --- | --- | --- |
| `POST /api/planner/run` | `{ trigger: 'manual' \| 'app_open' }` | Plans the current cycle if due (idempotent). |
| `POST /api/planner/cart` | `{ cycleId }` | Re-syncs the cart after menu changes or answers. |
| `POST /api/planner/delivery` | `{ cycleId, slotId }` | Selects the approved slot at Picnic. |
| `GET /api/planner/research/status` | | Shows the configured limits, next run, actual research events and observed scheduler status. |
| `GET /api/planner/culinary/recipes?offset=0` | | Reads a page of the signed-in account's permanent recipe library. |
| `POST /api/planner/research/run` | `{ force }` | Runs due research or starts a manual round. |
| `POST /api/planner/research/settings` | Research settings | Saves the account's models, cadence and limits. |

Writes require a signed-in, same-site request and are rate-limited. They return
`{ outcome, message, cycleStart, snapshot }`; the client adopts the snapshot.
The Worker never calls `startCheckout`, `initiatePayment` or `confirmOrder` from the planner
(covered by a test that fails if it does).

## Recipe discovery

The Worker uses the existing server-side `OPENAI_API_KEY` for several OpenAI Responses API
web searches, followed by structured recipe adaptation. Food Planner shows the actual
models, sources, token use, menu comparisons and estimated costs. Limits apply per run and
month. The project-wide monthly ceiling defaults to USD 100 and can be set with
`FOOD_RESEARCH_PROJECT_MONTHLY_LIMIT_USD`.
[OpenAI web search](https://developers.openai.com/api/docs/guides/tools-web-search)

Validation
(`src/lib/foodPlanner/discovery.ts`) only accepts a recipe when:

- its `sourceUrl` is one of the URLs the search tool actually returned in that request,
- every ingredient exists in the app's catalogue (nutrition, prices and packages are always
  computed by the app, not by the model),
- it is not already known.

Everything else is dropped and logged on the cycle. Without a key, the curated recipe set is used.

## Culinary memory

Food Planner → Ontdekkingen shows the permanent, per-account recipe library, observed Picnic
products and variety over 30 days. Reviewed recipes enter the archive when found, including
recipes that lose the menu comparison. Renamed or resized versions link new evidence to the
same culinary identity. Recipe history and explicit feedback are used when choosing future menus.

Research rotates across chefs, restaurants, regional writers, blogs, communities and video
sources. The app records whether search found a link or the provider opened a web, video or
transcript page as text. Video playback is outside this search workflow.
[OpenAI web search](https://developers.openai.com/api/docs/guides/tools-web-search)
[YouTube transcript availability](https://support.google.com/youtube/answer/15930243)

The planner looks for one standout dish that fits the account's dietary and nutrition criteria.
It prefers a complete, available menu with a standout dish within the standard budget. After
comparing menus and cheaper packages, it can record one discovery-related exception in 14 days,
capped at €5 and 10% of the usual food and drink budget. The cart always gets a fresh live check.
If prices exceed the recorded ceiling or a product no longer matches, the app reports the
block and preserves the cart.

## Recipe and product images

The planner, recipe details, history, favourites and culinary library display layered photos
and placeholders. Recipe search accepts exact original files with verified Commons provenance
or a clearly labelled illustration. Approved files are cached with licence, attribution, source
and observation date in account-scoped D1 storage. The research round avoids unknown
publisher photos. Existing recipe photos are kept where the source is supported. Image lookups
are bounded and cached for seven days, including misses. The browser requests small images lazily.
[Wikimedia Commons reuse](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia/en)
[Unsplash licence](https://unsplash.com/license)

The existing Picnic connector exposes small catalogue and cart thumbnails. Their display is
disabled by default and can be authorised with `PICNIC_PRODUCT_IMAGES_ALLOWED`. That mode uses
only trusted Picnic image URLs returned by the connected account's normal calls, with URL and
observation metadata saved with the product. The app does not download and republish Picnic images.
Product lists, cart previews and details use recognisable category icons when a photo is absent,
unavailable or its display has not been authorised.
[Picnic terms, section 14](https://picnic.app/nl/algemene-voorwaarden/)

The seven local images in `public/assets/food-planner/` were made using built-in ImageGen and
optimised for the web. The prompts use a consistent editorial look with warm natural light,
stoneware, olive and terracotta colours. Subjects are an overhead culinary hero, yoghurt and
fruit, a bulgur lunch bowl, white fish, charred poultry, aubergine and chickpea stew, and beef
with roast vegetables.

## Database

`drizzle/0004_research_agent.sql` adds research rounds, account leases, cart ownership
and scheduler evidence. The existing user data and Picnic connection are retained.
`drizzle/0005_culinary_recipes.sql` and `drizzle/0006_culinary_products.sql` store the
culinary knowledge, source links, recipe aliases and Picnic observations per account.
`drizzle/0007_recipe_images.sql` adds recipe photo provenance and the bounded raster cache.
All other planner state (cycles, inventory, questions, freezer, history, taste, signals,
imported order ids) lives in the existing user-data payload (schema v15) and merges with the
existing conflict handling. Data saved by the earlier, parallel Codex planner under the same
key loads safely: its stock observations and frozen portions are converted, everything else
is rebuilt.

## Tests

- `src/lib/foodPlanner/acceptance.test.ts`: the acceptance scenarios from the brief (plan,
  budget, household, variety, recent dishes, spices, uncertain stock, mealprep/freezer,
  replace, feedback, delivery, scheduling, discovery sources).
- `worker/project73/plannerRun.test.ts`: the server pipeline against SQLite D1 and the
  mock Picnic adapter (first cycle, no double plan/cart, every 3 days without backfill,
  order history booked once, user removals, manual products protected, delivery approval,
  no checkout/payment, live mode without a connection, cron over several users).
- `worker/project73/plannerMcp.test.ts`: the scheduled Sites tools (identity required, plans once).

## Assumptions

- Prices in tests and demo mode are demo prices. With real Picnic prices the €60 budget
  may be tighter or looser. The first cycle buys more stock (eggs, bread, tins, sauces), so it
  is usually the most expensive one.
- Only deliveries from the last 21 days are booked into the stock.
- Opened packages that are left over count as stock for following cycles.

## Limitations

- Background runs need either Cron Triggers on the host or a scheduled Sites task using
  `/mcp`. Without either, planning happens on the first app open on the cycle day.
- picnic-api is unofficial; endpoints can change. No endpoints were invented: only methods
  that picnic-api exposes are used.
- A real cart needs a connected Picnic account (login + SMS 2FA) in the deployed app.
