import { getLocalOnlyStatus } from "@/lib/tunnel";

export function GET() {
  return Response.json(getLocalOnlyStatus());
}
