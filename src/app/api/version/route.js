import pkg from "../../../../package.json" with { type: "json" };
import { isLocalRequest } from "@/dashboardGuard.js";
import { latestRelease, releaseInfo } from "@/lib/velaReleases.js";

export const dynamic = "force-dynamic";

export async function GET(request) {
  // A plain public version probe must never cause an outbound request.
  const check = request?.headers.get("x-vela-check-update") === "1" && isLocalRequest(request) &&
    process.env.VELA_CHECK_UPDATES !== "0" && process.env.VELA_PREVIEW !== "1";
  return Response.json(releaseInfo(pkg.version, check ? await latestRelease() : null), {
    headers: { "Cache-Control": "no-store" },
  });
}
