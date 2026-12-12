import { NextResponse } from "next/server"
import { randomUUID } from "crypto"
import { requireUser, handleRouteError } from "@/lib/auth/server"
import { putObject } from "@/lib/storage/r2"

const MAX_BYTES = 8 * 1024 * 1024
const TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
}

// Magic bytes, so a renamed file cannot pass as an image.
function looksLike(type: string, b: Uint8Array) {
  if (type === "image/jpeg") return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
  if (type === "image/png") return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
  if (type === "image/webp") return String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP"
  return false
}

export async function handleImageUpload(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser()

    const file = (await request.formData()).get("file")
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "File not found" }, { status: 400 })
    }
    const ext = TYPES[file.type]
    if (!ext) {
      return NextResponse.json({ error: "Only JPEG, PNG or WebP images" }, { status: 415 })
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "Image larger than 8 MB" }, { status: 413 })
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (!looksLike(file.type, bytes)) {
      return NextResponse.json({ error: "File content is not a valid image" }, { status: 415 })
    }

    // Server-chosen key: the user's file name never becomes a storage path.
    const url = await putObject(`uploads/${user.id}/${randomUUID()}.${ext}`, bytes, file.type)
    return NextResponse.json({ url })
  } catch (err) {
    return handleRouteError(err)
  }
}
