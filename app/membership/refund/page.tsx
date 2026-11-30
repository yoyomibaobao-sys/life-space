import { redirect } from "next/navigation";

// Legacy URL only: the user refund application page has been removed.
export default function MembershipRefundRedirect() {
  redirect("/profile");
}
