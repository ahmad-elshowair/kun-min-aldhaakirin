import { useCounterStore } from "@/store/useCounterStore";
import { useLanguageStore } from "@/store/useLanguageStore";
import { beforeEach, describe, expect, it } from "vitest";

describe("Zustand persisted stores", () => {
  beforeEach(() => {
    localStorage.clear();
    useCounterStore.setState({ counts: {} });
    useLanguageStore.setState({ language: "ar", _hasHydrated: true });
  });

  it("persists dhikr counts to localStorage under kun-min-aldhaakirin-counts", () => {
    useCounterStore.getState().setCount("dhikr-1", 3);

    expect(useCounterStore.getState().counts["dhikr-1"]).toBe(3);

    const raw = localStorage.getItem("kun-min-aldhaakirin-counts");
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    expect(parsed.state.counts).toEqual({ "dhikr-1": 3 });
  });

  it("persists language preference without persisting _hasHydrated", () => {
    useLanguageStore.getState().setLanguage("en");
    expect(useLanguageStore.getState().language).toBe("en");

    useLanguageStore.getState().toggleLanguage();
    expect(useLanguageStore.getState().language).toBe("ar");

    useLanguageStore.getState().setLanguage("en");

    const raw = localStorage.getItem("kun-min-aldhaakirin-language");
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    expect(parsed.state).toEqual({ language: "en" });
    expect(parsed.state).not.toHaveProperty("_hasHydrated");
  });
});
