// src/shared/components/Footer.js
import Link from "next/link";
import { APP_CONFIG } from "@/shared/constants/config";
import VelaIcon from "./VelaIcon";

export default function Footer() {
  return (
    <footer className="border-t border-current/10">
      <div className="mx-auto max-w-7xl px-6 py-10 flex flex-wrap items-center justify-between gap-6">
        <Link href="/dashboard" className="inline-flex items-center gap-2 font-semibold">
          <VelaIcon size={32} />
          {APP_CONFIG.name}
          <span className="text-xs font-normal opacity-70">v{APP_CONFIG.version}</span>
        </Link>
        <nav aria-label="Footer" className="flex flex-wrap gap-6 text-sm">
          <Link href="/dashboard/providers" className="hover:underline">Providers</Link>
          <Link href="/dashboard/agent-profiles" className="hover:underline">Agent Profiles</Link>
        </nav>
      </div>
    </footer>
  );
}
