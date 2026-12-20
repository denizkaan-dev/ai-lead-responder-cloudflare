import { describe, expect, it } from "vitest";
import northside from "../../config/northside.json";
import { decide } from "../../src/decide";
import type { AiResult, ClientConfig, LeadInput } from "../../src/types";

const client = northside as ClientConfig;
const lead: LeadInput = {
  name: "Jessica Moreno",
  email: "jessica@example.com",
  phone: "614-555-0187",
  address: "Westerville",
  message: "Furnace stopped",
  source: "website contact form",
};
const ai = (over: Partial<AiResult> = {}): AiResult => ({
  category: "service_request",
  urgency: 2,
  name: "Jessica Moreno",
  phone: "",
  address: "",
  problem: "noise",
  summary: "Noisy furnace",
  language: "en",
  reply_subject: "Got it",
  reply_text: "Hi Jessica, ...",
  ...over,
});

describe("decide", () => {
  it("replies to a normal request without bothering the owner", () => {
    expect(decide(ai(), lead, client, 0)).toMatchObject({ action: "reply", alertOwner: false });
  });

  it("replies to an emergency and alerts the owner", () => {
    expect(decide(ai({ category: "emergency", urgency: 3 }), lead, client, 0)).toMatchObject({
      action: "reply",
      alertOwner: true,
    });
  });

  it("never answers spam and never alerts for it", () => {
    expect(decide(ai({ category: "spam", urgency: 1, reply_text: "" }), lead, client, 0)).toMatchObject({
      action: "skip",
      status: "spam",
      alertOwner: false,
    });
  });

  it("alerts the owner to call when there is no email to reply to", () => {
    expect(decide(ai(), { ...lead, email: "" }, client, 0)).toMatchObject({ action: "skip", alertOwner: true });
  });

  it("hands every failed AI step to the owner", () => {
    expect(decide(null, lead, client, 0)).toMatchObject({ action: "skip", status: "failed", alertOwner: true });
  });

  it("holds the reply for approval in safe mode", () => {
    const safe = { ...client, delivery: { ...client.delivery, safe_mode: true } };
    expect(decide(ai(), lead, safe, 0)).toMatchObject({ action: "hold", status: "awaiting_approval" });
  });

  it("stops replying at the daily cap", () => {
    expect(decide(ai(), lead, client, client.delivery.daily_reply_cap)).toMatchObject({
      action: "skip",
      alertOwner: true,
    });
  });
});
