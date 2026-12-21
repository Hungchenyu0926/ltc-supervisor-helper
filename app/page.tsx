import Link from 'next/link';

const TOOLS = [
  ['/care-plan', '📝 照顧計畫專家', '貼上照會單的「計畫目標」與「計畫執行規劃」，產出照管家「個案資料」與「服務計畫」各欄文字，一格一格複製；也可匯出 Word。'],
  ['/genogram', '👪 家系圖／生態圖', '手動編輯或貼逐字稿自動產生家系圖、生態圖，可拖曳排版，下載 PNG／SVG 上傳照管家。'],
] as const;

export default function Home() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">長照督導小幫手</h1>
        <p className="text-sm text-[#4e7397] mt-1">給居家長照督導的免費工具。不用註冊、不用登入。</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {TOOLS.map(([h, t, d]) => (
          <Link key={h} href={h} className="card hover:border-[#2B6A5E] transition-colors block">
            <h2 className="font-bold text-lg">{t}</h2>
            <p className="text-sm text-[#4e7397] mt-1">{d}</p>
          </Link>
        ))}
      </div>
      <div className="card space-y-2 text-sm">
        <h2 className="font-bold">AI 怎麼用？兩種方式</h2>
        <ul className="list-disc list-inside space-y-1">
          <li><strong>複製貼上（免費）</strong>：網站幫你組好指令，複製到免費的 ChatGPT、Claude 或 Gemini 聊天網頁，再把回覆貼回來，自動填好欄位。</li>
          <li><strong>自帶金鑰</strong>：貼上你自己申請的 Gemini、Claude 或 OpenAI API 金鑰，一鍵產生；費用由你的帳戶支付。Gemini 有免費額度。</li>
        </ul>
        <h2 className="font-bold pt-2">隱私</h2>
        <ul className="list-disc list-inside space-y-1">
          <li>本站沒有資料庫，不保存個案資料；金鑰只存在你的瀏覽器。Gemini、Claude 由瀏覽器直接連線；OpenAI 不允許瀏覽器直連，會經本站伺服器原樣轉送，不儲存、不記錄。</li>
          <li>用 AI 時，內容會送到你選的 AI 公司。送出前請把姓名、身分證字號、電話、地址改成代稱。</li>
          <li>Gemini 免費金鑰送出的內容可能被 Google 用來改進產品。</li>
          <li>家系圖的「本機解析」完全離線，不送到任何地方。</li>
        </ul>
      </div>
    </div>
  );
}
