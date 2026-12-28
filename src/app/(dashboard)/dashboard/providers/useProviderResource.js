import { useCallback, useEffect, useRef, useState } from "react";

// Each reader handles its own error display; undefined retains the last data.
export default function useProviderResource(read, apply) {
  const requests = useRef({ issued: 0, applied: 0 });
  const [phase, setPhase] = useState("loading");

  const publish = useCallback((data, id = ++requests.current.issued) => {
    // Compare completed reads, not starts: slow polls can overlap indefinitely.
    if (id <= requests.current.applied) return null;
    requests.current.applied = id;
    if (data !== undefined) apply(data);
    setPhase("ready");
    return data;
  }, [apply]);

  const load = useCallback((isRefresh = false) => {
    const id = ++requests.current.issued;
    return read(isRefresh).then((data) => publish(data, id));
  }, [read, publish]);

  useEffect(() => {
    const current = requests.current;
    load();
    return () => { current.applied = current.issued; };
  }, [load]);

  const refresh = useCallback(() => {
    requests.current.applied = requests.current.issued;
    setPhase("refreshing");
    return load(true);
  }, [load]);

  return { loading: phase === "loading", refreshing: phase === "refreshing", load, refresh, publish };
}
