#!/usr/bin/env python3
"""Post the demo inquiries to a live n8n webhook, the way a contact form would.

The test customers use @example.com addresses, which can't receive mail. Pass
--inbox with your own address and each case gets a plus-address such as
you+no_heat@gmail.com, so you can watch the replies arrive (good for the video).

    python3 tests/send_test_leads.py WEBHOOK_URL --inbox you@gmail.com
    python3 tests/send_test_leads.py WEBHOOK_URL --inbox you@gmail.com --only no_heat
    python3 tests/send_test_leads.py WEBHOOK_URL --all --delay 10
"""

import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def plus_address(inbox: str, tag: str) -> str:
    local, _, domain = inbox.partition("@")
    return f"{local}+{tag}@{domain}"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("webhook_url")
    parser.add_argument("--inbox", help="your email; replies go to plus-addresses of it")
    parser.add_argument("--only", nargs="+", metavar="ID", help="send only these case ids")
    parser.add_argument("--all", action="store_true", help="include cases not shown in the demo video")
    parser.add_argument("--delay", type=float, default=6, help="seconds between leads (default 6)")
    args = parser.parse_args()

    if args.inbox and "@" not in args.inbox:
        print("--inbox must be an email address")
        return 2

    cases = json.loads((ROOT / "tests/inquiries.json").read_text(encoding="utf-8"))
    if args.only:
        cases = [c for c in cases if c["id"] in args.only]
    elif not args.all:
        cases = [c for c in cases if c["in_demo"]]
    if not cases:
        print("No matching cases.")
        return 2

    for i, case in enumerate(cases):
        form = dict(case["form"], source="website contact form")
        if args.inbox:
            form["email"] = plus_address(args.inbox, case["id"])
        data = urllib.parse.urlencode(form).encode()
        request = urllib.request.Request(args.webhook_url, data=data, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                print(f"sent {case['id']:<14} -> HTTP {response.status}  ({form['email']})")
        except urllib.error.HTTPError as e:
            print(f"sent {case['id']:<14} -> HTTP {e.code}: {e.read().decode(errors='replace')[:200]}")
            if e.code == 404:
                print("  404 means the workflow isn't active, or this is the test URL while no test is listening.")
                return 1
        except urllib.error.URLError as e:
            print(f"could not reach the webhook: {e.reason}")
            return 1
        if i < len(cases) - 1:
            time.sleep(args.delay)
    return 0


if __name__ == "__main__":
    sys.exit(main())
