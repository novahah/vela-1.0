export function tunnelUnavailable() {
  return Response.json(
    { success: false, error: "Vela không hỗ trợ mở đường hầm mạng." },
    { status: 410 }
  );
}
