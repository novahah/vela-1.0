// src/app/landing/components/GetStarted.js
"use client";

import Link from "next/link";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";

const steps = [
  { title: "Connect a provider", href: "/dashboard/providers", detail: "Choose an account or API key, then select a model." },
  { title: "Copy your endpoint", href: "/dashboard/endpoint", detail: "Use the base URL and key shown for this instance of Vela." },
  { title: "Configure your client", href: "/dashboard/cli-tools", detail: "Choose a tool and set its endpoint and model." },
];

const command = "npm install && npm run build && npm start";

export default function GetStarted() {
  const { copied, copy } = useCopyToClipboard();
  return (
    <section id="get-started" className="py-24 px-6 bg-[#131016]">
      <div className="max-w-7xl mx-auto grid gap-12 lg:grid-cols-2 items-center">
        <div>
          <h2 className="text-3xl md:text-4xl font-bold mb-8">Get started with Vela</h2>
          <ol className="space-y-6">
            {steps.map(({ title, href, detail }, index) => (
              <li key={href} className="flex gap-4">
                <span aria-hidden="true" className="flex-none size-8 rounded-full bg-[#a85a8e]/20 text-[#cf8ab7] flex items-center justify-center font-bold">{index + 1}</span>
                <div>
                  <Link href={href} className="font-semibold text-lg hover:underline">{title}</Link>
                  <p className="text-sm text-white/65 mt-1">{detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <div className="rounded-xl overflow-hidden bg-[#1e1e1e] border border-[#3a2f42] shadow-xl min-w-0">
          <div className="flex items-center justify-between gap-3 py-3 px-5 bg-[#252526] border-b border-white/10">
            <h3 className="font-medium">Run from the Vela source directory</h3>
            <button
              type="button"
              onClick={() => copy(command, "landing")}
              className="shrink-0 inline-flex items-center gap-1.5 text-sm hover:text-[#cf8ab7]"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[16px]">{copied === "landing" ? "check" : "content_copy"}</span>
              {copied === "landing" ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="p-5 text-sm leading-relaxed">
            <code className="break-words"><span aria-hidden="true" className="text-[#cf8ab7]">$ </span>{command}</code>
            <p className="mt-4 text-white/70">Default address: <code className="text-blue-300 break-all">http://127.0.0.1:20127/dashboard</code></p>
            <p className="mt-2 text-white/70">Set <code>DATA_DIR</code> to choose another location for Vela data.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
