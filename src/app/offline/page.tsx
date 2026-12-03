import type { Metadata } from "next";
import OfflineContent from "@/components/OfflineContent";

export const metadata: Metadata = { title: "You're Offline" };

export default function OfflinePage() {
  return <OfflineContent />;
}
