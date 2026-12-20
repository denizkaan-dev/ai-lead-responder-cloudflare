import { describe, expect, it } from "vitest";
import northside from "../../config/northside.json";
import { maskLead } from "../../src/api";
import { readForm, toLead } from "../../src/form";
import { buildPrompt, localTime, render } from "../../src/prompt";
import type { ClientConfig, LeadRow } from "../../src/types";

const client = northside as ClientConfig;

describe("form", () => {
  it("reads form-encoded and JSON posts", async () => {
    const encoded = new Request("http://x/lead/northside", {
      method: "POST",
      body: new URLSearchParams({ "your-name": "Ana", email: "ana@example.com", message: "Hi" }),
    });
    expect(await readForm(encoded)).toMatchObject({ "your-name": "Ana", email: "ana@example.com" });

    const json = new Request("http://x/lead/northside", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Bo", phone: 6145550100, nested: { ignored: true } }),
    });
    expect(await readForm(json)).toEqual({ name: "Bo", phone: "6145550100" });
  });

  it("maps plugin field names, trims, caps length and defaults the source", () => {
    const lead = toLead({ "your-name": "  Ana Diaz ", tel: "614", comments: "x".repeat(5000) });
    expect(lead.name).toBe("Ana Diaz");
    expect(lead.phone).toBe("614");
    expect(lead.message).toHaveLength(4000);
    expect(lead.source).toBe("website contact form");
  });
});

describe("prompt", () => {
  it("fills every placeholder", () => {
    const lead = toLead({ name: "Ana", email: "a@example.com", message: "No heat {{phone}}" });
    const { system, user } = buildPrompt(client, lead, Date.UTC(2026, 11, 6, 2, 14));
    expect(system).toContain("(614) 555-0142");
    expect(system).not.toMatch(/\{\{\w+\}\}/);
    // A placeholder typed by the customer is left alone, not filled in.
    expect(user).toContain("No heat {{phone}}");
    expect(user).toContain("Saturday 9:14 PM");
  });

  it("renders missing values as empty strings", () => {
    expect(render("a{{x}}b{{y}}", { x: 1 })).toBe("a1b");
  });

  it("uses the company's time zone", () => {
    expect(localTime(Date.UTC(2026, 11, 3, 12, 0), "America/New_York")).toBe("Thursday 7:00 AM");
  });
});

describe("maskLead", () => {
  it("hides contact details for public demo visitors", () => {
    const masked = maskLead({
      name: "Jessica Moreno",
      email: "jessica.moreno@example.com",
      phone: "(614) 555-0187",
      address: "2214 Maple Ridge Dr, Westerville",
      error: "secret",
    } as LeadRow);
    expect(masked).toMatchObject({
      name: "Jessica M.",
      email: "j•••@example.com",
      phone: "•••-0187",
      address: "Westerville",
      error: null,
    });
    expect(maskLead({ name: "", email: "", phone: "", address: "12 Elm St", error: null } as LeadRow).address).toBe("•••");
  });

  it("copes with NULL columns from the database", () => {
    const row = { name: null, email: null, phone: null, address: null } as unknown as LeadRow;
    expect(maskLead(row)).toMatchObject({ name: "", email: "", phone: "", address: "" });
  });
});
