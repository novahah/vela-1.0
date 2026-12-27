import Link from "next/link";
import VelaIcon from "@/shared/components/VelaIcon";

export default function HeroSection() {
  return (
    <section className="relative pt-32 pb-20 px-6 min-h-[90vh] flex flex-col items-center justify-center overflow-hidden">
      {/* Glow effect */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[1000px] h-[500px] pointer-events-none" style={{ background: "radial-gradient(closest-side, rgba(168, 90, 142,0.10), transparent)" }}></div>
      
      <div className="relative z-10 max-w-4xl w-full text-center flex flex-col items-center gap-8">
        <div className="inline-flex items-center gap-3 text-2xl font-semibold tracking-tight">
          <VelaIcon size={52} />
          Vela
        </div>

        {/* Main heading */}
        <h1 className="text-5xl md:text-7xl font-semibold leading-[1.1] tracking-tight">
          One endpoint for <br/>
          <span className="text-[#a85a8e]">your AI tools</span>
        </h1>

        {/* Description */}
        <p className="text-lg md:text-xl text-white/60 max-w-2xl mx-auto font-light">
          Switch models without reconfiguring your tools. Give each agent its own instructions and track usage across providers.
        </p>

        {/* CTA Buttons */}
        <div className="flex flex-wrap items-center justify-center gap-4 w-full">
          <Link href="/dashboard" className="h-12 px-8 rounded-lg bg-[#a85a8e] hover:bg-[#8b4474] text-white text-base font-bold transition-all shadow-[var(--shadow-soft)] flex items-center gap-2">
            Open dashboard
            <span aria-hidden="true" className="material-symbols-outlined">arrow_forward</span>
          </Link>
          <a
            href="#get-started"
            className="h-12 px-8 rounded-lg border border-[#3a2f42] bg-[#211b26] hover:bg-[#3a3a3a] text-white text-base font-bold transition-all flex items-center gap-2"
          >
            Quick start
          </a>
        </div>
      </div>
    </section>
  );
}

