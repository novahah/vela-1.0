// Older dashboards may still request this endpoint. Never install a registry
// package or stop a running gateway on behalf of an update request.
export async function POST() {
  return Response.json(
    { success: false, message: "Vela không tự cài đặt. Hãy tải bản mới từ https://github.com/novahah/vela-1.0/releases/latest." },
    { status: 410 },
  );
}
