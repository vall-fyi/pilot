// Scrubs secrets from logs, DB rows and AI context. Shared by the server and the extension (extension/src/redaction.ts links here).
const SENSITIVE = [
  "authorization", "cookie", "set-cookie", "x-api-key", "x-shopify-access-token",
  "api_key", "access_token", "refresh_token", "password", "secret",
  "private_key", "csrf", "token",
];

const bare = (s: string) => s.toLowerCase().replace(/[-_]/g, "");
/** apiKey, api-key and API_KEY are one name. */
const isSensitiveKey = (key: string) => { const k = bare(key); return SENSITIVE.some((s) => k.includes(bare(s))); };

// A JWT, looked for from the start of a run of its characters, and only when two more follow: trying every "eyJ" in 100 KB of page text took over a second.
const JWT = /(?<![\w-])(?=[\w-]+\.[\w-]{8,}\.[\w-])([\w-]*?)\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]+/g;
// Secret-shaped substrings inside free text (page text, console messages, stack traces).
const VALUE_PATTERNS = [
  /\bBearer\s+[A-Za-z0-9\-._~+/]{8,}=*/g,
  JWT,
  /\bsk-[A-Za-z0-9_-]{16,}\b/g, // common API-key shape
  /\b(?:vk|sk|rk)_(?:live|test)_[A-Za-z0-9_-]{8,}/g,
  /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|xox[abprs]-[A-Za-z0-9-]{10,})/g,
  /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----(?:(?!-----)[^])*(?:-----END [A-Z ]{0,30}PRIVATE KEY-----)?/g,
];
// The name may have something in front (client_secret, DB_PASSWORD) and be quoted, as in JSON. The value: a whole Authorization or Cookie header,
// something in quotes, or one word.
const KV_PATTERN = new RegExp(
  `(${SENSITIVE.map((s) => s.replace(/[-_]/g, "[-_]?")).join("|")})((?:[-_]?(?:access[-_]?)?key)?\\b(?:\\\\*["'])?\\s*[:=]\\s*)` +
  `(\\[REDACTED\\]|\\\\+"[^"\\\\]*\\\\+"|"(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|(?:Basic|Digest|Bearer|Token|Negotiate)\\s+[^\\s"'\`,;)}\\]]+` +
  `|[^\\s"'\`=,;&)}\\]]+=[^\\s"'\`;&]*(?:;\\s*[^\\s"'\`=;]+=[^\\s"'\`;]*)+|[^\\s"'\`,;&)}\\]]+)`,
  "gis",
);

/** Scrub secret-shaped values embedded in a plain string. */
export function redactText(input: string): string {
  // A picture as base64 has nothing to find, and megabytes of it take long: it once wedged the backend.
  if (input.length > 100_000 && /^(?:data:[^,]{0,100},)?[A-Za-z0-9+/_-]{1000}/.test(input)) return input;
  let out = input;
  for (const p of VALUE_PATTERNS) out = out.replace(p, p === JWT ? "$1[REDACTED]" : "[REDACTED]");
  return out.replace(KV_PATTERN, (_m, key, sep) => `${key}${sep}[REDACTED]`);
}

/** Recursively replace sensitive header/field values with [REDACTED] and scrub
 *  secret-shaped substrings inside string values. Shared by backend + extension. */
export function redactSensitiveData<T>(input: T): T {
  if (typeof input === "string") return redactText(input) as unknown as T;
  if (Array.isArray(input)) return input.map((v) => redactSensitiveData(v)) as unknown as T;
  if (input && typeof input === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      out[k] = isSensitiveKey(k) ? "[REDACTED]" : redactSensitiveData(v);
    }
    return out as T;
  }
  return input;
}
