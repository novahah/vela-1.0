// Vitest runs this inside each isolated test file. Default tests must not send
// their fixture data to a provider, even if a module replaces global fetch.
import net from "node:net";
import { afterAll } from "vitest";

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof first === "object" ? first?.host : typeof args[1] === "string" ? args[1] : undefined;
  if (host && !["127.0.0.1", "localhost", "::1", "::ffff:127.0.0.1"].includes(host)) {
    throw new Error("External network disabled in Vela tests. Mock the transport or run an opt-in integration suite.");
  }
  return connect.apply(this, args);
};
afterAll(() => { net.Socket.prototype.connect = connect; });
