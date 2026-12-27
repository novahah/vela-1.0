// src/shared/components/VelaIcon.js
import Image from "next/image";

// Always paired with a visible Vela wordmark. Avoid repeating it for screen readers.
export default function VelaIcon({ size = 40, className = "" }) {
  return (
    <Image
      src="/icons/icon-192.png"
      width={size}
      height={size}
      alt=""
      unoptimized
      className={`shrink-0 rounded-[26%] ring-1 ring-black/10 dark:ring-white/15 ${className}`}
    />
  );
}
