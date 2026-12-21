import type { Metadata } from 'next';
import Link from 'next/link';
import { Noto_Sans_TC } from 'next/font/google';
import './globals.css';

const notoSansTC = Noto_Sans_TC({ subsets: ['latin'], weight: ['400', '500', '700'], display: 'swap', variable: '--font-noto', preload: false });

export const metadata: Metadata = {
  title: '長照督導小幫手',
  description: '給居家長照督導的免費工具：照顧計畫撰寫、家系圖與生態圖。資料只在你的瀏覽器處理。',
};

const NAV = [['/', '首頁'], ['/care-plan', '照顧計畫專家'], ['/genogram', '家系圖／生態圖']] as const;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-TW" className={notoSansTC.variable}>
      <body>
        <header className="border-b border-[#e7edf3] bg-white sticky top-0 z-30">
          <nav className="max-w-[1400px] mx-auto px-4 py-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link href="/" className="font-bold text-[#2B6A5E]">🧭 長照督導小幫手</Link>
            {NAV.slice(1).map(([h, t]) => <Link key={h} href={h} className="text-sm hover:underline">{t}</Link>)}
          </nav>
        </header>
        <main className="max-w-[1400px] mx-auto p-4 md:p-6">{children}</main>
        <footer className="max-w-[1400px] mx-auto px-4 pb-8 text-xs text-[#8a97a6]">
          本站不保存任何個案資料；AI 產出僅供參考，內容請由督導確認後使用。
        </footer>
      </body>
    </html>
  );
}
