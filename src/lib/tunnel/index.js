// Compatibility for older Vela clients. Never import host drivers or read saved URLs here.
export function getLocalOnlyStatus() {
  const disabled = { enabled: false, settingsEnabled: false, running: false, tunnelUrl: "" };
  return {
    tunnel: { ...disabled, shortId: "", publicUrl: "" },
    tailscale: { ...disabled, loggedIn: false },
    download: { downloading: false, progress: 0 },
  };
}
