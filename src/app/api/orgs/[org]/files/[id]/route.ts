import { NextResponse } from "next/server";
import { safeMessage } from "@/lib/errors";
import { loadOrgContext } from "@/modules/access/context";
import { readFile } from "@/modules/files/service";

// Files are never public: every download checks the session, membership and the organisation.
export async function GET(_req: Request, { params }: { params: Promise<{ org: string; id: string }> }) {
  try {
    const { org, id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
    const ctx = await loadOrgContext(org);
    const { file, content } = await readFile(ctx, id);
    return new NextResponse(new Uint8Array(content), { headers: {
      "content-type": file.mimeType, "content-length": String(content.length), "cache-control": "private, max-age=300",
      "content-disposition": `inline; filename="${encodeURIComponent(file.originalName)}"`, "x-content-type-options": "nosniff",
    } });
  } catch (e) {
    return NextResponse.json({ error: safeMessage(e) }, { status: (e as { status?: number }).status ?? 500 });
  }
}
