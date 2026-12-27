// Older dashboards may still request this endpoint. Never install a registry
// package or stop a running gateway on behalf of an update request.
export async function POST() {
  return Response.json(
    { success: false, message: "Automatic updates are unavailable. Rebuild Vela from local source." },
    { status: 410 },
  );
}
