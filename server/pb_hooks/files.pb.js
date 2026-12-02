/// <reference path="../pb_data/types.d.ts" />
// files.upload (SA-2026-004 S4, D4, T-49). The shell posts multipart `file` plus `app` (the calling
// subapp's id, stamped by the shell) and optional `tags` (JSON array). Owner only; 25 MB per file.
routerAdd(
  "POST",
  "/api/sa/files",
  (e) => {
    const MAX = 26214400;
    const info = e.requestInfo();
    const appId = String(info.body.app || "");
    if (!/^[a-z][a-z0-9]{1,31}$/.test(appId)) return e.json(400, { message: "app must be a subapp id." });
    let tags;
    try {
      tags = info.body.tags ? JSON.parse(String(info.body.tags)) : [];
    } catch (_) {
      return e.json(400, { message: "tags must be a JSON array." });
    }
    if (!Array.isArray(tags) || tags.length > 20 || !tags.every((t) => typeof t === "string" && t.length <= 64)) return e.json(400, { message: "tags must be up to 20 strings." });
    const files = e.findUploadedFiles("file");
    if (!files || files.length !== 1) return e.json(400, { message: "Send exactly one file." });
    const f = files[0];
    if (f.size > MAX) return e.json(413, { message: "Files are limited to 25 MB." });
    const name =
      String(info.body.name || f.originalName || "file")
        .split("")
        .filter((c) => c.charCodeAt(0) >= 32)
        .join("")
        .slice(0, 200) || "file";
    const mime = String(info.body.mime || "application/octet-stream").slice(0, 200);
    const rec = new Record(e.app.findCollectionByNameOrId("core_files"));
    rec.set("owner", e.auth.id);
    rec.set("version", 1);
    rec.set("deleted", false);
    rec.set("file", f);
    rec.set("name", name);
    rec.set("mime", mime);
    rec.set("size", f.size);
    rec.set("tags", tags);
    rec.set("sourceApp", appId);
    e.app.save(rec);
    console.log(JSON.stringify({ level: "info", msg: "files.uploaded", app: appId, size: f.size }));
    return e.json(200, { id: rec.id, name: name, mime: mime, size: f.size });
  },
  $apis.requireAuth("users"),
  $apis.bodyLimit(27262976),
);
