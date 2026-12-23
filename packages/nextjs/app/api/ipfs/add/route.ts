import { addToIPFS } from "~~/utils/tokenization/ipfs";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "请提交有效的 JSON 元数据。" }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return Response.json({ error: "元数据必须是 JSON 对象或数组。" }, { status: 400 });
  }
  try {
    const res = await addToIPFS(body);
    return Response.json(res);
  } catch (error) {
    const message = error instanceof Error ? error.message : "IPFS 上传失败，请稍后重试。";
    console.error("IPFS upload failed:", message);
    return Response.json({ error: message }, { status: 502 });
  }
}
