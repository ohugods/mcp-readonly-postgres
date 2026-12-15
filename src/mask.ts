import type { MaskKind } from "./config.js";

const keepFirst = (s: string, n = 1) => (s.length <= n ? "*".repeat(s.length) : s.slice(0, n) + "*".repeat(Math.min(6, s.length - n)));

export function maskValue(value: unknown, kind: MaskKind): unknown {
  if (value === null || value === undefined) return value;
  const s = String(value);
  switch (kind) {
    case "email": {
      const at = s.lastIndexOf("@");
      if (at < 1) return keepFirst(s);
      const [domain, ...tld] = s.slice(at + 1).split(".");
      return `${keepFirst(s.slice(0, at))}@${keepFirst(domain ?? "")}${tld.length ? "." + tld.join(".") : ""}`;
    }
    case "phone": {
      const digits = s.replace(/\D/g, "");
      return digits.length <= 4 ? "****" : `***${digits.slice(-4)}`;
    }
    case "name":
      return s
        .split(/\s+/)
        .filter(Boolean)
        .map((part) => keepFirst(part))
        .join(" ");
    case "redact":
      return "[redacted]";
  }
}

export function maskRow(row: Record<string, unknown>, masked: Record<string, MaskKind>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const [col, kind] of Object.entries(masked)) if (col in out) out[col] = maskValue(out[col], kind);
  return out;
}
