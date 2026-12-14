import { redirect } from "next/navigation";

export default function EnergyRedirectPage() {
  redirect("/history?tab=analysis");
}
