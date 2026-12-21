'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV = [['/care-plan', '📝 照顧計畫專家'], ['/genogram', '👪 家系圖／生態圖']] as const;

export function NavLinks() {
  const path = usePathname();
  return (
    <>
      {NAV.map(([h, t]) => {
        const on = path.startsWith(h);
        return (
          <Link key={h} href={h}
            className={`text-sm px-3 py-1.5 rounded-lg transition-colors ${on ? 'bg-[#e8f3f0] text-[#2B6A5E] font-medium' : 'text-[#4e7397] hover:bg-[#f6f7f8] hover:text-[#0e141b]'}`}>
            {t}
          </Link>
        );
      })}
    </>
  );
}
