import VelaIcon from "@/shared/components/VelaIcon";

export default function HowItWorks() {
  return (
    <section className="py-24 border-y border-[#3a2f42] bg-[#211b26]/30" id="how-it-works">
      <div className="max-w-7xl mx-auto px-6">
        <div className="mb-16">
          <h2 className="text-3xl md:text-4xl font-bold mb-4">How Vela Works</h2>
          <p className="text-white/60 max-w-xl text-lg">
            Follow a request from your editor to your chosen provider.
          </p>
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 relative">
          {/* Connection line */}
          <div className="hidden md:block absolute top-12 left-[16%] right-[16%] h-[2px] bg-linear-to-r from-gray-700 via-[#a85a8e] to-gray-700 -z-10"></div>
          
          {/* Step 1: CLI & SDKs */}
          <div className="flex flex-col gap-6 relative group">
            <div className="w-24 h-24 rounded-2xl bg-[#131016] border border-[#3a2f42] flex items-center justify-center shadow-xl group-hover:border-gray-500 transition-colors z-10 mx-auto md:mx-0">
              <span className="material-symbols-outlined text-4xl text-white/70">terminal</span>
            </div>
            <div>
              <h3 className="text-xl font-bold mb-2">1. CLI &amp; SDKs</h3>
              <p className="text-sm text-white/60">
                Your client sends a request with a model ID, alias or combo name.
              </p>
            </div>
          </div>

          {/* Step 2: Vela Hub */}
          <div className="flex flex-col gap-6 relative group md:items-center md:text-center">
            <div className="w-24 h-24 rounded-2xl bg-[#131016] border-2 border-[#a85a8e] flex items-center justify-center shadow-[var(--shadow-soft)] z-10 mx-auto">
              <VelaIcon size={64} />
            </div>
            <div>
              <h3 className="text-xl font-bold mb-2 text-[#a85a8e]">2. Vela Hub</h3>
              <p className="text-sm text-white/60">
                Vela applies your routing settings, including any matching agent profile.
              </p>
            </div>
          </div>

          {/* Step 3: AI Providers */}
          <div className="flex flex-col gap-6 relative group md:items-end md:text-right">
            <div className="w-24 h-24 rounded-2xl bg-[#131016] border border-[#3a2f42] flex items-center justify-center shadow-xl group-hover:border-gray-500 transition-colors z-10 mx-auto md:mx-0">
              <div className="grid grid-cols-2 gap-2">
                <div className="w-6 h-6 rounded bg-white/10"></div>
                <div className="w-6 h-6 rounded bg-white/10"></div>
                <div className="w-6 h-6 rounded bg-white/10"></div>
                <div className="w-6 h-6 rounded bg-white/10"></div>
              </div>
            </div>
            <div>
              <h3 className="text-xl font-bold mb-2">3. AI Providers</h3>
              <p className="text-sm text-white/60">
                The selected provider processes the request and Vela returns its response to your client.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

