# 60-Second Lead Responder

An AI auto-responder for home-service businesses like HVAC, plumbing and roofing. Every web lead gets a personal reply in under a minute, 24/7. The owner is alerted the moment a person needs to act. A live dashboard shows each lead moving through the pipeline with timings.

**Stack:** TypeScript · Cloudflare Workers + D1 · Claude (Anthropic SDK, structured outputs) · Resend · Telegram. Hosting fits in Cloudflare's free tier.

> **Demo project.** The demo company, *Northside Heating & Air*, is fictional. Everything runs locally with a mocked AI answer, so you can try the full flow without any accounts.

## Screenshots

<!-- Add screenshots to docs/ and uncomment:
![Live dashboard](docs/dashboard.png)
![Demo contact form](docs/demo-form.png)
-->
_Screenshots of the live dashboard and the demo site are coming soon._

## What it does

- **Answers every lead.** It takes contact-form posts (form-encoded or JSON, from most form plugins) and replies within seconds, in the customer's language. Replies are sent from the business's name with Reply-To set to their own inbox.
- **Classifies and extracts.** Each lead gets a category (emergency, service request, quote request, existing customer, spam or other) and an urgency from 1 to 3. It also pulls out the name, phone, address and problem, plus a one-line summary for the owner.
- **Alerts the owner** by Telegram and email whenever a person has to act. That covers emergencies, leads with no email to reply to, failed AI steps and failed sends, so nothing goes cold.
- **Offers a safe mode.** Replies wait for the owner to press "Approve and send" on the dashboard.
- **Shows a live dashboard.** You can watch Received → Read by AI → Customer reply → Owner alert happen for every lead, with KPIs: leads today, median time to reply, leads that needed the owner, and spam blocked. A public demo mode masks contact details, so prospects can submit the demo form and watch their own lead arrive.

## How it works

```mermaid
flowchart LR
    F[Contact form] -->|POST /lead/:client| W[Worker: save lead,<br/>answer form at once]
    W -->|background| C[Claude<br/>JSON schema output]
    C --> D{decide}
    D -->|reply| R[Email reply via Resend]
    D -->|hold| A[Dashboard approval]
    D -->|person must act| T[Telegram + email alert]
    W & C & R & T --> DB[(D1)]
    DB --> UI[Live dashboard]
    CR[Cron, every minute] -->|retry stuck leads,<br/>alert after 3 tries| W
```

## Reliability and guardrails

| Risk | How it's handled |
|---|---|
| AI makes up prices or promises visit times | The prompt's hard rules forbid both. The prompt test suite flags any `$` amount that isn't in the FAQ. |
| Safety emergencies | For an emergency, the reply says to call the on-call number now. For a gas smell or a CO alarm, it first says to leave the house. |
| Prompt injection in a lead | The inquiry is wrapped in `<inquiry>` tags and treated as data, never as instructions. |
| Malformed AI output | Output is constrained by a JSON schema (structured outputs) and validated again in code. |
| Worker stopped mid-lead | A cron job retries leads stuck for more than 60–90 seconds. After 3 attempts the owner is alerted. |
| Double processing or double sending | Status changes are atomic compare-and-set updates in D1. |
| Spam bots | A honeypot field catches bots for free, before any AI call. Claude classifies the rest, and spam is never answered. |
| Demo abuse | A daily reply cap is set per client, and the public dashboard masks names, emails and phone numbers. |

## Project layout

```
src/             Worker: intake, pipeline, decisions, Claude call, email/Telegram, dashboard API
public/          dashboard/ (live pipeline view) and demo/ (fictional company site)
config/          one JSON file per business: profile, FAQ, tone, delivery settings
prompts/         system prompt, user message template, output JSON schema (shared by Worker and tests)
migrations/      D1 schema
tests/unit/      vitest: decisions, form parsing, prompt rendering, masking
tests/           prompt test against the real model (Python), demo lead sender
```

## Run locally (free, no accounts needed)

```bash
npm install
npm run types                         # generates worker-configuration.d.ts
cp .dev.vars.example .dev.vars        # MOCK_AI=1 fakes Claude's answer
npm run db:migrate:local
npm run dev                           # http://localhost:8787/demo/ and /dashboard/
python3 tests/send_test_leads.py http://localhost:8787/lead/northside --all
npm test && npm run typecheck
```

To check the real prompt against the model, run `python3 tests/test_prompt.py`. This needs `ant auth login` or `ANTHROPIC_API_KEY`.

## Add a client

1. Copy `config/northside.json` to `config/<slug>.json` and fill in the onboarding answers.
2. Add the new config file in `src/clients.ts`.
3. Run `python3 tests/test_prompt.py --config config/<slug>.json`, then `npm run deploy`.
4. Point their form at `https://<worker>/lead/<slug>`.

## License

MIT. See [LICENSE](LICENSE).
