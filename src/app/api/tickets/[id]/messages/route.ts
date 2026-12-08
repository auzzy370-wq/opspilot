import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { errorResponse } from "@/lib/http";
import { assertCan } from "@/lib/rbac";
import { addMessage } from "@/lib/tickets/service";

const schema = z.object({
  kind: z.enum(["AGENT_REPLY", "INTERNAL_NOTE"]),
  body: z.string().trim().min(1).max(20_000),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAuth();
    const input = schema.parse(await req.json());
    assertCan(auth.role, input.kind === "AGENT_REPLY" ? "ticket:reply" : "ticket:note");
    const { id } = await params;
    const message = await addMessage(auth.organizationId, id, { ...input, authorId: auth.userId });
    return NextResponse.json(message, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
