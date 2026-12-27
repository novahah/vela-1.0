// Shut down only this instance, never other gateways or unrelated Node processes.
export async function POST() {
  const response = Response.json({ success: true, message: "Shutting down Vela..." });
  setTimeout(() => process.exit(0), 500);
  return response;
}
