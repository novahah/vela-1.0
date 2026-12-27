"use client";

import { useState, useEffect } from "react";
import { CardSkeleton } from "@/shared/components";
import { CLI_TOOLS, MITM_TOOLS } from "@/shared/constants/cliTools";
import { MitmLinkCard } from "./components";
import QuickCommands from "./components/QuickCommands";
import ToolSummaryCard from "./components/ToolSummaryCard";

const ALL_STATUSES_URL = "/api/cli-tools/all-statuses";

export default function CLIToolsPageClient({ machineId }) {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [toolStatuses, setToolStatuses] = useState({});

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetch(ALL_STATUSES_URL);
        if (res.ok && mounted) setToolStatuses(await res.json());
      } catch (error) {
        console.log("Error fetching tool statuses:", error);
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, []);

  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
      </div>
    );
  }

  const matches = ([id, tool]) => `${id} ${tool.name}`.toLowerCase().includes(query.trim().toLowerCase());
  const regularTools = Object.entries(CLI_TOOLS).filter(matches).sort(([a],[b]) =>
    Number(!!toolStatuses[b]?.hasVela) - Number(!!toolStatuses[a]?.hasVela) || Number(!!toolStatuses[b]?.installed) - Number(!!toolStatuses[a]?.installed));
  const mitmTools = Object.entries(MITM_TOOLS).filter(matches);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-1 sm:px-0">
      <QuickCommands />
      <input className="lg-inset p-3 rounded-xl" type="search" aria-label="Tìm công cụ" placeholder="Tìm công cụ đã cài hoặc muốn kết nối…" value={query} onChange={e => setQuery(e.target.value)} />
      {!regularTools.length && !mitmTools.length && <p role="status">Không tìm thấy công cụ phù hợp.</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
        {regularTools.map(([toolId, tool]) => (
          <ToolSummaryCard key={toolId} toolId={toolId} tool={tool} status={toolStatuses[toolId]} />
        ))}
      </div>
      {mitmTools.length > 0 && <div className="flex flex-col gap-3 sm:gap-4">
        <div className="flex items-center gap-2 px-1">
          <span className="material-symbols-outlined text-[18px] text-primary">security</span>
          <h2 className="text-sm font-semibold text-text-main">MITM Tools</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          {mitmTools.map(([toolId, tool]) => (
            <MitmLinkCard key={toolId} tool={tool} />
          ))}
        </div>
      </div>}
    </div>
  );
}
