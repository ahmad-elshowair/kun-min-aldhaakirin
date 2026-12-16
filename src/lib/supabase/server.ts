import { supabaseStaticConfigSchema } from "./config";
import configs from "@/configs";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export const createServerSupabaseClient = async () => {
  const cookieStore = await cookies();

  return createServerClient(configs.supabaseUrl, configs.supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // The `setAll` method was called from a Server Component.
          // This can be ignored if you have middleware refreshing sessions.
        }
      },
    },
  });
};

export const createStaticSupabaseClient = () => {
  return createServerClient(configs.supabaseUrl, configs.supabaseAnonKey, {
    cookies: {
      getAll() {
        return [];
      },
      setAll() {},
    },
  });
};

type TValidatedSupabaseClientResult =
  | { ok: true; client: ReturnType<typeof createServerClient> }
  | { ok: false; message: string };

export const createValidatedStaticSupabaseClient =
  (): TValidatedSupabaseClientResult => {
    const parsed = supabaseStaticConfigSchema.safeParse({
      supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
      supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    });

    if (!parsed.success) {
      return {
        ok: false,
        message: "Supabase URL or anon key is missing or malformed",
      };
    }

    return {
      ok: true,
      client: createServerClient(
        parsed.data.supabaseUrl,
        parsed.data.supabaseAnonKey,
        {
          cookies: {
            getAll() {
              return [];
            },
            setAll() {},
          },
        },
      ),
    };
  };
