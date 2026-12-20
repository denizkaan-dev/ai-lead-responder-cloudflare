import northside from "../config/northside.json";
import type { ClientConfig } from "./types";

// Add each new client's config file here.
const all = [northside] as ClientConfig[];

export const CLIENTS: Record<string, ClientConfig> = Object.fromEntries(all.map((c) => [c.slug, c]));
