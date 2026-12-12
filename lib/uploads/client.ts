"use client"

/**
 * Uploads an image through /api/upload-image (stored in Cloudflare R2) and
 * returns its public URL. Uses XHR rather than fetch to report progress.
 */
export function uploadImage(file: File, onProgress?: (percent: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("POST", "/api/upload-image")
    xhr.responseType = "json"
    if (onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100))
      }
    }
    xhr.onload = () => {
      const body = xhr.response as { url?: string; error?: string } | null
      if (xhr.status >= 200 && xhr.status < 300 && body?.url) resolve(body.url)
      else reject(new Error(body?.error ?? `Upload failed (${xhr.status})`))
    }
    xhr.onerror = () => reject(new Error("Network error during upload"))
    const form = new FormData()
    form.append("file", file)
    xhr.send(form)
  })
}
