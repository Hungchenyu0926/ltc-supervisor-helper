// OpenAI 轉送：OpenAI 的 chat API 不允許瀏覽器直連（CORS），只有這一家經過本站伺服器。
// 原樣轉送使用者自己的金鑰與內容，不儲存、不記錄（連錯誤訊息都不寫 log）。
export const runtime = 'nodejs';
export const maxDuration = 300;

const MAX_BODY = 1_000_000; // 約 1MB，足夠一份照會單＋指令

export async function POST(req: Request) {
  const auth = req.headers.get('authorization') ?? '';
  if (!/^Bearer \S+/.test(auth)) return Response.json({ error: { message: '缺少 OpenAI 金鑰' } }, { status: 401 });
  const body = await req.text();
  if (body.length > MAX_BODY) return Response.json({ error: { message: '內容太長' } }, { status: 413 });
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: auth },
      body,
    });
    return new Response(res.body, {
      status: res.status,
      headers: { 'Content-Type': res.headers.get('content-type') ?? 'application/json', 'Cache-Control': 'no-store' },
    });
  } catch {
    return Response.json({ error: { message: '本站連不到 OpenAI，請稍後再試' } }, { status: 502 });
  }
}
