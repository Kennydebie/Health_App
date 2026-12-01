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

## Planning pipeline (server, `worker/project73/plannerRun.ts`)

1. Claim the run and check that the cycle is due.
2. Infer what was bought last cycle (cart emptied after delivery → stock updated).
3. Optional recipe discovery (max 2 per cycle, see below).
4. `createCycle` (pure, `src/lib/foodPlanner/cycle.ts`): 3 days of breakfast, lunch, dinner
   and snacks at the kcal/protein targets; at least 2 quick dinners and 1 more complex one;
   one free treat meal per week; about 50 % new vs familiar dishes; 14-day cool-down;
   leftovers and freezer portions; drinks (Cola Zero + 2 rotating); household products only
   when they are probably running out; stock questions for uncertain items.
5. Product matching (balanced first, cheaper choices when over budget).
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
All other planner state (cycles, inventory, questions, freezer, history, taste, signals) lives
in the existing user-data payload (schema v14) and merges with the existing conflict handling.

## Tests

- `src/lib/foodPlanner/acceptance.test.ts`: the acceptance scenarios from the brief (plan,
  budget, household, variety, recent dishes, spices, uncertain stock, mealprep/freezer,
  replace, feedback, delivery, scheduling, discovery sources).
- `worker/project73/plannerRun.test.ts`: the server pipeline against SQLite D1 and the
  mock Picnic adapter (first cycle, no double plan/cart, every 3 days without backfill,
  user removals, manual products protected, delivery approval, no checkout/payment,
  live mode without a connection, cron over several users).

## Assumptions

- Prices in tests and demo mode are demo prices. With real Picnic prices the €60 budget
  may be tighter or looser; the planner then swaps to cheaper products but does not
  automatically swap meals to save money (it suggests it).
- Purchases are inferred: when the cart that the app filled is empty after the delivery
  window, its contents count as bought. picnic-api has no reliable order-history call that
  we use for this.
- Opened packages that are left over count as stock for following cycles.

## Limitations

- Cron Triggers must be supported by the host. If they are not, planning happens on the
  first app open on the cycle day (fallback above), not in the background.
- picnic-api is unofficial; endpoints can change. No endpoints were invented: only methods
  that picnic-api exposes are used.
- A real cart needs a connected Picnic account (login + SMS 2FA) in the deployed app.
