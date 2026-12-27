import { APP_CONFIG } from "@/shared/constants/config";

export default function manifest() {
  return {
    name: 'Vela — Cổng AI cá nhân',
    short_name: APP_CONFIG.name,
    lang: 'vi',
    description: APP_CONFIG.description,
    start_url: '/',
    display: 'standalone',
    background_color: '#201826',
    theme_color: '#201826',
    orientation: 'portrait-primary',
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  }
}
