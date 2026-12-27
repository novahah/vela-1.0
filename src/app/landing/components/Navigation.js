"use client";
import VelaIcon from "@/shared/components/VelaIcon";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function Navigation() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const router = useRouter();

  return (
    <nav className="fixed top-0 z-50 w-full bg-[#131016]/95 border-b border-[#3a2f42]">
      <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
        {/* Logo */}
        <button
          type="button"
          className="flex items-center gap-3 cursor-pointer bg-transparent border-none p-0"
          onClick={() => router.push("/")}
          aria-label="Navigate to home"
        >
          <VelaIcon size={36} />
          <h2 className="text-white text-xl font-bold tracking-tight">Vela</h2>
        </button>

        {/* Desktop menu */}
        <div className="hidden md:flex items-center gap-8">
          <a className="text-white/70 hover:text-white text-sm font-medium transition-colors" href="#features">Features</a>
          <a className="text-white/70 hover:text-white text-sm font-medium transition-colors" href="#how-it-works">How it Works</a>
          <a className="text-white/70 hover:text-white text-sm font-medium transition-colors" href="#get-started">Quick start</a>
        </div>

        {/* CTA + Mobile menu */}
        <div className="flex items-center gap-4">
          <button 
            onClick={() => router.push("/dashboard")}
            className="hidden sm:flex h-9 items-center justify-center rounded-lg px-4 bg-[#a85a8e] hover:bg-[#8b4474] transition-all text-white text-sm font-bold shadow-[var(--shadow-soft)] hover:shadow-[var(--shadow-soft)]"
          >
            Open dashboard
          </button>
          <button
            type="button"
            className="md:hidden text-white p-2 -mr-2"
            aria-label={mobileMenuOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={mobileMenuOpen}
            aria-controls="landing-mobile-menu"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          >
            <span className="material-symbols-outlined">{mobileMenuOpen ? "close" : "menu"}</span>
          </button>
        </div>
      </div>

      {/* Mobile menu dropdown */}
      {mobileMenuOpen && (
        <div id="landing-mobile-menu" className="md:hidden border-t border-[#3a2f42] bg-[#131016]">
          <div className="flex flex-col gap-4 p-6">
            <a className="text-white/70 hover:text-white text-sm font-medium transition-colors" href="#features" onClick={() => setMobileMenuOpen(false)}>Features</a>
            <a className="text-white/70 hover:text-white text-sm font-medium transition-colors" href="#how-it-works" onClick={() => setMobileMenuOpen(false)}>How it Works</a>
            <a className="text-white/70 hover:text-white text-sm font-medium transition-colors" href="#get-started" onClick={() => setMobileMenuOpen(false)}>Quick start</a>
            <button 
              onClick={() => router.push("/dashboard")}
              className="h-9 rounded-lg bg-[#a85a8e] hover:bg-[#8b4474] text-white text-sm font-bold"
            >
              Open dashboard
            </button>
          </div>
        </div>
      )}
    </nav>
  );
}

