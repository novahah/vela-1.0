import { useCallback, useMemo, useSyncExternalStore } from "react";

const noLock = () => null;

export default function useModelLockUntil(connection) {
  const locks = useMemo(() => Object.entries(connection)
    .filter(([key, value]) => key.startsWith("modelLock_") && value)
    .map(([, value]) => ({ value, time: new Date(value).getTime() }))
    .filter((lock) => Number.isFinite(lock.time))
    .sort((a, b) => a.time - b.time), [connection]);

  const nextLock = useCallback(() => {
    const now = Date.now();
    return locks.find((lock) => lock.time > now) ?? null;
  }, [locks]);

  // The countdown renders its own ticks. Only notify the row at lock boundaries.
  const subscribe = useCallback((notify) => {
    let timer;
    const schedule = () => {
      const next = nextLock();
      if (!next) return;
      timer = setTimeout(() => {
        schedule();
        notify();
      }, Math.min(next.time - Date.now(), 2_147_483_647));
    };
    schedule();
    return () => clearTimeout(timer);
  }, [nextLock]);

  return useSyncExternalStore(subscribe, nextLock, noLock)?.value ?? null;
}
