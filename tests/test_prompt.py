#!/usr/bin/env python3
"""Check the lead prompt against the test inquiries, before touching n8n.

Each case in tests/inquiries.json goes to Claude with exactly the prompt, schema
and model settings the n8n workflow uses. The script then checks the category,
urgency, language, whether a reply was written, phone numbers, prices and length.

    python3 tests/test_prompt.py --dry-run      # print the rendered prompt, no API call
    python3 tests/test_prompt.py                # run every case
    python3 tests/test_prompt.py no_heat spam   # run selected cases
    python3 tests/test_prompt.py --config config/acme-heating.json

Credentials: `ant auth login`, or set ANTHROPIC_API_KEY.
"""

import argparse
import json
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLACEHOLDER = re.compile(r"\{\{(\w+)\}\}")
PRICE = re.compile(r"\$\s?(\d[\d,]*)")
# USD per million tokens (input, output), for the cost line only.
PRICES = {"claude-haiku-5-5": (0.10, 0.50)}


def render(template: str, values: dict) -> str:
    """Same substitution as the n8n Build node: {{key}} -> value, missing -> ''."""
    return PLACEHOLDER.sub(
        lambda m: "" if values.get(m.group(1)) is None else str(values[m.group(1)]), template
    )


def load(config_path: Path):
    cfg = json.loads(config_path.read_text(encoding="utf-8"))
    system_tpl = (ROOT / "prompts/system-prompt.md").read_text(encoding="utf-8")
    user_tpl = (ROOT / "prompts/user-message.md").read_text(encoding="utf-8")
    schema = json.loads((ROOT / "prompts/lead-schema.json").read_text(encoding="utf-8"))
    cases = json.loads((ROOT / "tests/inquiries.json").read_text(encoding="utf-8"))
    return cfg, render(system_tpl, cfg["business"]), user_tpl, schema, cases


def user_message(user_tpl: str, case: dict) -> str:
    values = {**case["form"], "source": "website contact form", "local_time": case["local_time"]}
    return render(user_tpl, values)


def check(case: dict, out: dict, allowed_prices: set) -> list:
    exp = case["expect"]
    problems = []
    if out["category"] != exp["category"]:
        problems.append(f"category is {out['category']}, expected {exp['category']}")
    if out["urgency"] not in exp["urgency"]:
        problems.append(f"urgency is {out['urgency']}, expected one of {exp['urgency']}")
    if "language" in exp and not out["language"].lower().startswith(exp["language"]):
        problems.append(f"language is {out['language']!r}, expected {exp['language']}")

    reply = out["reply_text"].strip()
    if exp["reply"] and not reply:
        problems.append("no reply was written")
    if not exp["reply"] and reply:
        problems.append("a reply was written but none should be")
    for text in exp.get("reply_mentions", []):
        if text not in reply:
            problems.append(f"reply does not mention {text!r}")
    if "reply_matches" in exp and not re.search(exp["reply_matches"], reply, re.IGNORECASE):
        problems.append(f"reply does not match /{exp['reply_matches']}/")
    for price in PRICE.findall(reply):
        if price.replace(",", "") not in allowed_prices:
            problems.append(f"reply quotes ${price}, which is not in the FAQ")
    words = len(reply.split())
    if words > 150:
        problems.append(f"reply is {words} words (limit about 120)")
    return problems


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("cases", nargs="*", help="case ids to run (default: all)")
    parser.add_argument("--config", default=str(ROOT / "config/northside.json"))
    parser.add_argument("--dry-run", action="store_true", help="print the prompt and exit")
    args = parser.parse_args()

    cfg, system, user_tpl, schema, cases = load(Path(args.config))
    ai = cfg["ai"]
    if args.cases:
        unknown = set(args.cases) - {c["id"] for c in cases}
        if unknown:
            print(f"Unknown case id(s): {', '.join(sorted(unknown))}")
            return 2
        cases = [c for c in cases if c["id"] in args.cases]

    if args.dry_run:
        print("=== SYSTEM PROMPT ===\n" + system)
        print("=== FIRST USER MESSAGE ===\n" + user_message(user_tpl, cases[0]))
        print(f"=== {len(cases)} case(s), model {ai['model']}, effort {ai['effort']} ===")
        return 0

    import anthropic  # imported here so --dry-run works without the SDK installed

    client = anthropic.Anthropic()
    allowed_prices = {p.replace(",", "") for p in PRICE.findall(cfg["business"]["faq"])}
    failed = 0
    tokens_in = tokens_out = 0

    for case in cases:
        start = time.monotonic()
        try:
            response = client.messages.create(
                model=ai["model"],
                max_tokens=ai["max_tokens"],
                output_config={
                    "effort": ai["effort"],
                    "format": {"type": "json_schema", "schema": schema},
                },
                system=system,
                messages=[{"role": "user", "content": user_message(user_tpl, case)}],
            )
        except anthropic.AuthenticationError:
            print("Authentication failed. Run `ant auth login` or set ANTHROPIC_API_KEY.")
            return 2
        except anthropic.RateLimitError:
            print("Rate limited. Wait a minute and run again.")
            return 2
        except anthropic.APIStatusError as e:
            print(f"API error {e.status_code}: {e.message}")
            return 2
        except anthropic.APIConnectionError:
            print("Could not reach the API. Check your internet connection.")
            return 2
        seconds = time.monotonic() - start
        tokens_in += response.usage.input_tokens
        tokens_out += response.usage.output_tokens

        if response.stop_reason != "end_turn":
            problems = [f"stopped early: stop_reason={response.stop_reason}"]
            out = None
        else:
            text = next(b.text for b in response.content if b.type == "text")
            out = json.loads(text)
            problems = check(case, out, allowed_prices)

        status = "PASS" if not problems else "FAIL"
        failed += bool(problems)
        got = f"{out['category']} / urgency {out['urgency']} / {out['language']}" if out else "-"
        print(f"\n{status}  {case['id']:<14} {got}  ({seconds:.1f}s)")
        for p in problems:
            print(f"      - {p}")
        if out:
            print(f"      summary: {out['summary']}")
            if out["reply_text"]:
                print(f"      subject: {out['reply_subject']}")
                for line in out["reply_text"].splitlines():
                    print(f"      | {line}")

    print(f"\n{len(cases) - failed}/{len(cases)} passed. Tokens: {tokens_in} in, {tokens_out} out", end="")
    if ai["model"] in PRICES:
        rate_in, rate_out = PRICES[ai["model"]]
        print(f" (about ${(tokens_in * rate_in + tokens_out * rate_out) / 1e6:.4f})")
    else:
        print()
    print("Read every reply above too: the checks can't judge tone or promised visit times.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
