# AI Food Planner & Picnic automation

The Food Planner (tab **Food Planner**) plans food, drinks and household products in fixed
3-day cycles and prepares the Picnic cart. It never orders or pays: the user approves the
delivery slot and completes the order in Picnic (or through the existing, flag-gated
approval flow in *Boodschappen*).

## Cycle and schedule

- Cycles start on **1 December 2026** and then every 3 days (Europe/Amsterdam): 1, 4, 7 Dec, …
- A cycle is planned on its start date. The Worker cron (`23 4-21 * * *`, UTC, every hour)
  calls `runScheduled`, which plans the current cycle for every user whose cycle is due.
- **No double planning:** every run first claims `run_key = cycle:<start>` in
  `project73_planning_runs` (unique per user). A second run for the same cycle (cron, a
  manual "Plan nu" or the app-open fallback) finds the claim and stops.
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
   ingredient accepts its name. Without an order history (older adapters) the app falls back
   to "cart emptied after the delivery window = bought".
3. Optional recipe discovery (max 2 per cycle, see below).
4. `createCycle` (pure, `src/lib/foodPlanner/cycle.ts`): 3 days of breakfast, lunch, dinner
   and snacks at the kcal/protein targets; at least 2 quick dinners and 1 more complex one;
   one free treat meal per week; about 50 % new vs familiar dishes; 14-day cool-down;
   leftovers and freezer portions; drinks (Cola Zero + 2 rotating); household products only
   when they are probably running out; stock questions for uncertain items.
5. Product matching (balanced first, cheaper packages when over budget). Still over budget:
   at most **two cheaper dinner swaps** (`src/lib/foodPlanner/budgetSwap.ts`). Swaps are
   priced only with matched packages (missing ingredients get a real product search first),
   must keep that day within 10 % of the kcal target and ≥ 90 % of protein, and each swap is
   re-priced before it is kept. Any remaining overrun is shown with its amount.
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

All three require a signed-in, same-site request and are rate-limited. They return
`{ outcome, message, cycleStart, snapshot }`; the client adopts the snapshot.
The Worker never calls `startCheckout`, `initiatePayment` or `confirmOrder` from the planner
(covered by a test that fails if it does).

## Recipe discovery

When an AI key is configured, the Worker asks the model (OpenAI `web_search` or Anthropic
`web_search` server tool) for at most 2 new dinner recipes. Validation
(`src/lib/foodPlanner/discovery.ts`) only accepts a recipe when:

- its `sourceUrl` is one of the URLs the search tool actually returned in that request,
- every ingredient exists in the app's catalogue (nutrition, prices and packages are always
  computed by the app, not by the model),
- it is not already known.

Everything else is dropped and logged on the cycle. Without a key, the curated recipe set is used.

## Database

`drizzle/0003_food_planner_runs.sql` adds `project73_planning_runs` (run log + idempotency).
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
