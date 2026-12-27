import pkg from "../../../../package.json" with { type: "json" };

// Vela is built locally. Keep the version contract without contacting a registry.
export async function GET() {
  return Response.json({ currentVersion: pkg.version, latestVersion: null, hasUpdate: false });
}
