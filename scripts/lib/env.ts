import { z } from "zod";

/** A view of environment variables: name to value, `undefined` when unset. */
export type TEnvSource = Readonly<Record<string, string | undefined>>;

export interface IReadOnlyEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export interface ISeedEnv {
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
}

export interface IEmbedEnv extends ISeedEnv {
  googleApiKey: string;
}

// ───── SCHEMAS ──────────────────────────────

// Mirrors the unexported nonEmptyEnvString in src/lib/supabase/config.ts: that module
// keeps it private and this pipeline must not edit src/, so the rule lives twice.
const nonEmptyEnvString = z
  .string()
  .trim()
  .min(1)
  .refine((val) => val !== "undefined" && val !== "null", {
    message: "Missing environment variable value",
  });

const httpsOrLocalhostUrl = nonEmptyEnvString.refine((value) => {
  try {
    const { protocol, hostname } = new URL(value);
    return (
      protocol === "https:" ||
      (protocol === "http:" && hostname === "localhost")
    );
  } catch {
    return false;
  }
});

// ───── KEY SHAPES ──────────────────────────────

// Shape checks stay purely local: a truncated or wrong key is caught before any
// network call, and the check reveals nothing about a valid key.
const GOOGLE_API_KEY_REGEX = /^AIza[0-9A-Za-z_-]{35}$/;
const SUPABASE_SECRET_KEY_REGEX = /^sb_secret_[0-9A-Za-z_-]+$/;

const serviceRolePayloadSchema = z.object({ role: z.literal("service_role") });

/** A legacy Supabase JWT whose payload grants `service_role`, or a new-format `sb_secret_` key. */
function isServiceRoleKey(key: string): boolean {
  if (SUPABASE_SECRET_KEY_REGEX.test(key)) return true;

  const segments = key.split(".");
  if (segments.length !== 3) return false;
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(segments[1], "base64url").toString("utf8"),
    );
    return serviceRolePayloadSchema.safeParse(payload).success;
  } catch {
    return false;
  }
}

const serviceRoleKeyString = nonEmptyEnvString.refine(isServiceRoleKey, {
  message: "Not a service-role key",
});

const googleApiKeyString = nonEmptyEnvString.refine(
  (value) => GOOGLE_API_KEY_REGEX.test(value),
  { message: "Not a Google API key" },
);

// ───── PARSING ──────────────────────────────

/**
 * Validates `source` and returns only the named keys.
 * The thrown message lists failing variable names and nothing else, so a malformed
 * key value can never reach a log through it.
 */
function readEnv<S extends z.ZodRawShape>(
  shape: S,
  source: TEnvSource,
): z.output<z.ZodObject<S>> {
  const result = z.object(shape).safeParse(source);
  if (result.success) return result.data;

  const missing = new Set<string>();
  const invalid = new Set<string>();
  for (const issue of result.error.issues) {
    const name = String(issue.path[0] ?? "");
    const raw = source[name];
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    const isMissing =
      raw === undefined ||
      typeof raw !== "string" ||
      trimmed === "" ||
      trimmed === "undefined" ||
      trimmed === "null";
    if (isMissing) {
      missing.add(name);
      invalid.delete(name);
    } else if (!missing.has(name)) {
      invalid.add(name);
    }
  }
  throw new Error(
    `Environment check failed. Missing: ${namesOrNone([...missing])}. Invalid: ${namesOrNone([...invalid])}.`,
  );
}

const namesOrNone = (names: readonly string[]): string =>
  names.length > 0 ? names.join(", ") : "none";

export function parseReadOnlyEnv(source: TEnvSource): IReadOnlyEnv {
  const env = readEnv(
    {
      NEXT_PUBLIC_SUPABASE_URL: httpsOrLocalhostUrl,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: nonEmptyEnvString,
    },
    source,
  );
  return {
    supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
    supabaseAnonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };
}

export function parseSeedEnv(source: TEnvSource): ISeedEnv {
  const env = readEnv(
    {
      NEXT_PUBLIC_SUPABASE_URL: httpsOrLocalhostUrl,
      SUPABASE_SERVICE_ROLE_KEY: serviceRoleKeyString,
    },
    source,
  );
  return {
    supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
    supabaseServiceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
  };
}

export function parseEmbedEnv(source: TEnvSource): IEmbedEnv {
  const env = readEnv(
    {
      NEXT_PUBLIC_SUPABASE_URL: httpsOrLocalhostUrl,
      SUPABASE_SERVICE_ROLE_KEY: serviceRoleKeyString,
      GOOGLE_GENERATIVE_AI_API_KEY: googleApiKeyString,
    },
    source,
  );
  return {
    supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
    supabaseServiceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
    googleApiKey: env.GOOGLE_GENERATIVE_AI_API_KEY,
  };
}

/**
 * The provider key on its own, for a read-only run that still calls Gemini:
 * such a run must not have to hold the privileged Supabase credential.
 */
export function parseGoogleApiKey(source: TEnvSource): string {
  const env = readEnv(
    { GOOGLE_GENERATIVE_AI_API_KEY: googleApiKeyString },
    source,
  );
  return env.GOOGLE_GENERATIVE_AI_API_KEY;
}

// ───── REDACTION & CLI WRAPPER ──────────────────────────────

const REDACTED = "[REDACTED]";
const BEARER_TOKEN_REGEX = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const KEY_QUERY_VALUE_REGEX = /\bkey=[^\s&"'<>]+/gi;

/**
 * Removes secret values from text that is about to reach a log: every listed
 * secret, plus credentials that arrive unlisted inside an Authorization header
 * or a `key=` URL parameter.
 */
export function redactSecrets(
  message: string,
  secrets: readonly string[],
): string {
  const withoutListedSecrets = secrets.reduce(
    (text, secret) => (secret ? text.split(secret).join(REDACTED) : text),
    message,
  );
  return withoutListedSecrets
    .replace(BEARER_TOKEN_REGEX, `Bearer ${REDACTED}`)
    .replace(KEY_QUERY_VALUE_REGEX, `key=${REDACTED}`);
}

/**
 * Runs a CLI body; any thrown error becomes one redacted stderr message and
 * exit code 1, so no entrypoint can forget the redaction step.
 */
export async function runCli(
  fn: () => Promise<void>,
  getSecrets?: () => readonly string[],
): Promise<void> {
  try {
    await fn();
  } catch (error) {
    const details =
      error instanceof Error
        ? error.stack?.includes(error.message)
          ? error.stack
          : [error.message, error.stack].filter(Boolean).join("\n")
        : String(error);
    process.stderr.write(`${redactSecrets(details, getSecrets?.() ?? [])}\n`);
    process.exit(1);
  }
}
