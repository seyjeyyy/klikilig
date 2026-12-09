import { redirect } from "next/navigation";

/** Settings moved to the Profile page. */
export default function SettingsPage() {
  redirect("/profile");
}
