import { Suspense } from "react";
import { CardSkeleton } from "@/shared/components/Loading";
import ProviderLimits from "../usage/components/ProviderLimits";
import GeminiWebGoQuotaSection from "./GeminiWebGoQuotaSection";
import Web2ApiQuotaSection from "./Web2ApiQuotaSection";

export default function QuotaPage() {
  return (
    <Suspense fallback={<CardSkeleton />}>
      <ProviderLimits />
      <GeminiWebGoQuotaSection />
      <Web2ApiQuotaSection
        endpoint="/api/providers/claude-web2api"
        title="Claude Web (Go)"
        loginHint="Chưa có tài khoản Claude Web. Mở Providers → Claude Web (Go) và bấm Login Claude."
      />
      <Web2ApiQuotaSection
        endpoint="/api/providers/chatgpt-web2api"
        title="ChatGPT Web (Go)"
        loginHint="Chưa có tài khoản ChatGPT Web. Mở Providers → ChatGPT Web (Go) và bấm Login ChatGPT."
      />
    </Suspense>
  );
}
