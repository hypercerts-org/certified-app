import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Social graph" };

export default function PersonalBlueskySyncSettingsPage(): never {
  redirect("/settings#social-graph");
}
