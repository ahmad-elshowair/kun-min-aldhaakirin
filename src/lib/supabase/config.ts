import { z } from "zod";

const nonEmptyEnvString = z
  .string()
  .trim()
  .min(1)
  .refine((val) => val !== "undefined" && val !== "null", {
    message: "Missing environment variable value",
  });

export const supabaseStaticConfigSchema = z.object({
  supabaseUrl: nonEmptyEnvString.pipe(
    z.url().refine((url) => /^https?:\/\//i.test(url), {
      message: "Supabase URL must use http or https",
    }),
  ),
  supabaseAnonKey: nonEmptyEnvString,
});
