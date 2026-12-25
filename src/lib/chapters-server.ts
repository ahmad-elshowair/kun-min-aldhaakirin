import { cache } from "react";
import { fetchCategories } from "@/actions";

// ───── PER-RENDER CACHED READ ──────────────────────────────

export const getCachedCategories = cache(async () => fetchCategories());
