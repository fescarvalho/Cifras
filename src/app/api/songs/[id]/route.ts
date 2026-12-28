import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: any) {
  try {
    const resolvedParams = await Promise.resolve(context.params);
    const id = resolvedParams.id;

    const song = await prisma.song.findUnique({
      where: { id },
      select: {
        id: true,
        annotationDataUrl: true,
        updatedAt: true,
      },
    });

    if (!song) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json(song, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: any) {
  try {
    const session = await getAuthSession();
    if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const resolvedParams = await Promise.resolve(context.params);
    const id = resolvedParams.id;
    const body = await request.json();

    const data: Record<string, any> = {};

    if (typeof body.originalKey === "string" && body.originalKey.trim()) {
      data.originalKey = body.originalKey;
    }

    if ("annotationDataUrl" in body) {
      if (body.annotationDataUrl !== null && typeof body.annotationDataUrl !== "string") {
        return NextResponse.json({ error: "Invalid annotationDataUrl" }, { status: 400 });
      }
      data.annotationDataUrl = body.annotationDataUrl;
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: "No valid fields to update" }, { status: 400 });
    }

    const updated = await prisma.song.updateMany({
      where: { id, userId: session.user.id },
      data,
    });

    if (updated.count === 0) {
      return NextResponse.json({ error: "Not found or unauthorized" }, { status: 404 });
    }

    return NextResponse.json({ success: true, ...data });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
