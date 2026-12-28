"use client";

import { useEffect, useEffectEvent, useReducer, useState } from "react";

// An empty string, false or an empty list can be a deliberate edit. Until the
// first edit, follow the config even when it arrives after the form mounts.
export function useToolField(configuredValue) {
  const [draft, setDraft] = useState();
  const update = (next) => {
    if (typeof next === "function") {
      setDraft((previous) => next(previous ?? configuredValue));
    } else {
      setDraft(next);
    }
  };
  return [draft ?? configuredValue, update];
}

export function useApiKey(apiKeys, configuredKey) {
  const [choice, setChoice] = useState();
  // An explicit clear falls back to the dashboard, not the deleted preset.
  return [(choice ?? configuredKey) || apiKeys?.[0]?.key || "", setChoice];
}

async function readStatus(url, signal) {
  const response = await fetch(url, { signal });
  return response.json();
}

// Keep status across collapses. A new parent snapshot supersedes local reads;
// a refresh keeps the badge visible while replacing the settings form.
export function useToolStatus(isExpanded, initialStatus, resourceKey, loadStatus) {
  const [snapshot, setSnapshot] = useState(null);
  const current = snapshot?.resourceKey === resourceKey && snapshot?.initialStatus === initialStatus ? snapshot : null;
  const status = current?.data ?? initialStatus ?? null;
  const request = current?.request;
  const checking = isExpanded && (!status || !!request);

  const load = useEffectEvent((signal) => (
    loadStatus ? loadStatus(signal) : readStatus(resourceKey, signal)
  ));

  useEffect(() => {
    if (!checking) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function read() {
      try {
        const data = await load(signal);
        if (!signal.aborted) setSnapshot({ resourceKey, initialStatus, data });
      } catch (error) {
        if (signal.aborted) return;
        const data = { installed: false, error: error.message };
        setSnapshot({ resourceKey, initialStatus, data });
      }
    }
    read();
    return () => controller.abort();
  }, [checking, initialStatus, resourceKey, request]);

  const refresh = () => setSnapshot((prev) => ({
    resourceKey, initialStatus, data: status, request: (prev?.request || 0) + 1,
  }));
  return [status, checking, refresh];
}

// Unlike status, aliases and profile lists refresh on every expansion.
export function useExpandedResource(isExpanded, url) {
  const [data, setData] = useState(null);
  const [revision, refresh] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    if (!isExpanded) return;
    const controller = new AbortController();
    const { signal } = controller;
    fetch(url, { signal })
      .then((response) => response.ok ? response.json() : null)
      .then((result) => {
        if (!signal.aborted && result) setData(result);
      })
      .catch((error) => {
        if (!signal.aborted) console.log(`Error fetching ${url}:`, error);
      });
    return () => controller.abort();
  }, [isExpanded, url, revision]);
  return [data, refresh];
}

export function useModelAliases(isExpanded) {
  const [data] = useExpandedResource(isExpanded, "/api/models/alias");
  return data?.aliases || {};
}
