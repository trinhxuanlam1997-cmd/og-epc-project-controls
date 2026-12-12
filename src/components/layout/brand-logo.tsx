import Image from "next/image";
import { BRANDING } from "@/config/branding";

/** Company logo block for the top-left of the sidebar (white panel, same height as the header). */
export function BrandLogo() {
  const { logo, appTitle } = BRANDING;
  return (
    <div className="shrink-0">
      <div className="flex h-16 items-center border-b border-border bg-white px-4">
        <Image src={logo.src} alt={logo.alt} width={logo.width} height={logo.height} priority className="h-11 w-auto" />
      </div>
      <div className="border-b border-sidebar-border px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-white/90">
        {appTitle}
      </div>
    </div>
  );
}
