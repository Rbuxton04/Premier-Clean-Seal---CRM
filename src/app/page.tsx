import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";

// Phase 3, section 5 -- technician-only users land on My day; everyone else on the dashboard.
export default async function Home() {
  const user = await getCurrentUser();
  const roles = user?.roles ?? [];
  if (roles.length > 0 && roles.every((r) => r === "TECHNICIAN")) redirect("/my-day");
  redirect("/dashboard");
}
