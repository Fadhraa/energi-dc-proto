import { redirect } from "next/navigation";

export default function ForecastRedirectPage() {
  redirect("/history?tab=forecast");
}
