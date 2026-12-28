"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import VelaIcon from "./VelaIcon";
import { APP_CONFIG } from "@/shared/constants/config";
import useSettingsStore from "@/store/settingsStore";

const sections = [
  ["Không gian làm việc", [
    ["providers", "Kết nối AI", "dns"], ["endpoint", "Địa chỉ và khóa API", "api"],
    ["ruler", "Ruler", "description"],
    ["agent-profiles", "Hồ sơ trợ lý", "smart_toy"], ["skills", "Thư viện kỹ năng", "extension"],
  ]],
  ["Theo dõi", [["usage", "Lịch sử sử dụng", "bar_chart"], ["quota", "Hạn mức", "data_usage"], ["token-saver", "Tiết kiệm token", "savings"]]],
  ["Hệ thống", [["cli-tools", "Công cụ dòng lệnh", "terminal"], ["proxy-pools", "Nhóm proxy", "lan"], ["console-log", "Nhật ký máy chủ", "monitor"], ["translator", "Chuyển đổi định dạng", "translate"], ["profile", "Cài đặt", "settings"]]],
];

export default function Sidebar({ onClose }) {
  const pathname = usePathname();
  const [translator, setTranslator] = useState(false);
  useEffect(() => {
    useSettingsStore.getState().fetchSettings().then(data => setTranslator(Boolean(data?.enableTranslator))).catch(() => {});
  }, []);
  return <aside className="vela-sidebar lg-glass-strong lg-pane" aria-label="Thanh điều hướng">
    <div className="vela-signature">
      <Link href="/dashboard/providers" onClick={onClose}><VelaIcon size={40} />Vela <small>v{APP_CONFIG.version}</small></Link>
      {onClose && <button type="button" onClick={onClose} aria-label="Đóng trình đơn"><span className="material-symbols-outlined" aria-hidden="true">close</span></button>}
    </div>
    <nav aria-label="Điều hướng chính" className="custom-scrollbar">
      {sections.map(([heading, links]) => <section key={heading}>
        <h2>{heading}</h2>
        {links.filter(([slug]) => slug !== "translator" || translator).map(([slug, label, icon]) => {
          const href = `/dashboard/${slug}`;
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return <Link className={active ? "lg-nav-item lg-nav-active" : "lg-nav-item"} key={slug} href={href} prefetch={false} onClick={onClose} aria-current={active ? "page" : undefined}>
            <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>{label}
          </Link>;
        })}
      </section>)}
    </nav>
  </aside>;
}
