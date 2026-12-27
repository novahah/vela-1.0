"use client";
import Link from "next/link";
import Navigation from "./components/Navigation";
import HeroSection from "./components/HeroSection";
import FlowAnimation from "./components/FlowAnimation";
import HowItWorks from "./components/HowItWorks";
import Features from "./components/Features";
import GetStarted from "./components/GetStarted";
import Footer from "@/shared/components/Footer";

export default function LandingPage() {
  return (
    <div className="relative text-white font-sans overflow-x-hidden antialiased selection:bg-[#a85a8e] selection:text-white">
      {/* Animated Background */}
      <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none bg-[#131016]">
        {/* Grid pattern */}
        <div className="absolute inset-0 opacity-[0.06]" style={{
          backgroundImage: `linear-gradient(to right, #a85a8e 1px, transparent 1px), linear-gradient(to bottom, #a85a8e 1px, transparent 1px)`,
          backgroundSize: '50px 50px'
        }}></div>
        
        {/* Static gradient orbs */}
        <div className="absolute inset-0" style={{
          background: 'radial-gradient(700px circle at 25% 0%, rgba(168, 90, 142,0.12), transparent 70%), radial-gradient(600px circle at 75% 33%, rgba(168,85,247,0.10), transparent 70%), radial-gradient(650px circle at 50% 100%, rgba(59,130,246,0.08), transparent 70%)'
        }}></div>

        {/* Vignette effect */}
        <div className="absolute inset-0" style={{
          background: 'radial-gradient(circle at center, transparent 0%, rgba(24, 20, 17, 0.4) 100%)'
        }}></div>
      </div>

      <div className="relative z-10">
        <Navigation />
        
        <main>
          <HeroSection />
          <div className="flex justify-center pb-20">
            <FlowAnimation />
          </div>
          <GetStarted />
          <HowItWorks />
          <Features />

          <section className="py-24 px-6 bg-linear-to-t from-[#a85a8e]/5 to-transparent text-center">
            <h2 className="text-3xl md:text-4xl font-semibold mb-4">Give each agent a role</h2>
            <p className="text-lg text-white/70 mb-8 max-w-2xl mx-auto">
              Use two aliases for the same model to give a reviewer and a developer different instructions.
            </p>
            <Link href="/dashboard/agent-profiles" className="inline-flex items-center gap-2 py-3 px-6 rounded-lg bg-[#a85a8e] hover:bg-[#cf8ab7] text-white font-semibold">
              Agent Profiles
              <span aria-hidden="true" className="material-symbols-outlined">arrow_forward</span>
            </Link>
          </section>
        </main>
        
        <Footer />
      </div>
      
      {/* Global styles for keyframes */}
      <style jsx global>{`
        @keyframes float {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-10px); }
        }
        @keyframes dash {
          to { stroke-dashoffset: -20; }
        }
      `}</style>
    </div>
  );
}

