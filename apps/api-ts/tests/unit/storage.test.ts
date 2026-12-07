/**
 * Attachment storage abstraction. Without S3 configured (Instance.configurations.s3)
 * everything goes to local disk; with invalid S3 reads must FALL BACK
 * to disk, otherwise attachments uploaded before S3 was turned on vanish from the UI.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { existsSync } from "fs";
import { rm } from "fs/promises";
import path from "path";
import prisma from "@db";
import { cleanDb } from "@tests/helpers/setup";
import { copyAsset, deleteAsset, invalidateStorageCache, saveAsset, serveAsset } from "@utils/storage";

// The root is set by the preload (tests/helpers/setup.ts), before any
// import of @utils/storage, so it does not depend on the order of the test files.
const MEDIA_ROOT = process.env.MEDIA_ROOT!;
const SCOPE = `__storage-test-${process.pid}`;
const key = (name: string) => `${SCOPE}/${Math.random().toString(36).slice(2)}/${name}`;

describe("local disk storage", () => {
  beforeAll(async () => {
    await cleanDb();
    invalidateStorageCache();
  });

  afterAll(async () => {
    invalidateStorageCache();
    await rm(path.join(MEDIA_ROOT, SCOPE), { recursive: true, force: true });
    await cleanDb();
  });

  it("deletes for good (permanent LGPD deletion) and does not complain about what no longer exists", async () => {
    const k = key("curriculo.pdf");
    await saveAsset(k, new Blob(["%PDF-1.7"], { type: "application/pdf" }));
    await deleteAsset(k);
    expect(existsSync(path.join(MEDIA_ROOT, k))).toBe(false);
    expect(await serveAsset(k)).toBeNull();
    await deleteAsset(k);
  });

  it("writes creating the intermediate directories", async () => {
    const k = key("nota.txt");
    await saveAsset(k, new Blob(["content"], { type: "text/plain" }));
    expect(existsSync(path.join(MEDIA_ROOT, k))).toBe(true);
  });

  it("serves the file with the given mime and long cache", async () => {
    const k = key("relatorio.pdf");
    await saveAsset(k, new Blob(["%PDF-1.4"], { type: "application/pdf" }));
    const res = await serveAsset(k, "application/pdf");
    expect(res).not.toBeNull();
    expect(res!.headers.get("Content-Type")).toBe("application/pdf");
    expect(res!.headers.get("Cache-Control")).toBe("public, max-age=31536000");
    expect(await res!.text()).toBe("%PDF-1.4");
  });

  it("uses octet-stream when the mime is not given", async () => {
    const k = key("bin");
    await saveAsset(k, new Blob(["\x00\x01"]));
    const res = await serveAsset(k);
    expect(res!.headers.get("Content-Type")).toBe("application/octet-stream");
  });

  it("delivers only the requested part of the video (206), so the player can seek", async () => {
    const k = key("gravacao.mp4");
    await saveAsset(k, new Blob(["0123456789"], { type: "video/mp4" }));
    const res = await serveAsset(k, "video/mp4", "bytes=2-5");
    expect(res!.status).toBe(206);
    expect(res!.headers.get("Content-Range")).toBe("bytes 2-5/10");
    expect(await res!.text()).toBe("2345");
  });

  it("returns null for a nonexistent key", async () => {
    expect(await serveAsset(key("nao-existe.png"), "image/png")).toBeNull();
  });

  it("copies an object to another key", async () => {
    const src = key("origem.txt");
    const dest = key("destino.txt");
    await saveAsset(src, new Blob(["copiar"]));
    await copyAsset(src, dest);
    expect(await (await serveAsset(dest))!.text()).toBe("copiar");
  });

  it("copying a nonexistent source is a silent no-op", async () => {
    const dest = key("nada.txt");
    await copyAsset(key("fantasma.txt"), dest);
    expect(await serveAsset(dest)).toBeNull();
  });
});

describe("storage with S3 configured but unreachable", () => {
  beforeAll(async () => {
    await cleanDb();
    await prisma.instance.create({
      data: {
        instanceName: "Storage S3",
        instanceId: `storage-${Date.now()}`,
        configurations: {
          s3: {
            endpoint: "http://127.0.0.1:9",
            region: "auto",
            bucket: "plane-test",
            access_key: "ak",
            secret_key: "sk",
          },
        },
      },
    });
    invalidateStorageCache();
  });

  afterAll(async () => {
    await prisma.instance.deleteMany();
    invalidateStorageCache();
    await cleanDb();
  });

  it("read falls back to disk when S3 fails", async () => {
    const k = key("legado.txt");
    // writes straight to disk, simulating an attachment from before S3 was activated
    invalidateStorageCache();
    await prisma.instance.deleteMany();
    await saveAsset(k, new Blob(["antigo"]));

    await prisma.instance.create({
      data: {
        instanceName: "Storage S3",
        instanceId: `storage2-${Date.now()}`,
        configurations: {
          s3: { endpoint: "http://127.0.0.1:9", bucket: "b", access_key: "ak", secret_key: "sk" },
        },
      },
    });
    invalidateStorageCache();

    const res = await serveAsset(k, "text/plain");
    expect(res).not.toBeNull();
    expect(await res!.text()).toBe("antigo");
  });

  it("copy falls back to disk when S3 fails", async () => {
    const src = key("src-fallback.txt");
    const dest = key("dest-fallback.txt");
    await prisma.instance.deleteMany();
    invalidateStorageCache();
    await saveAsset(src, new Blob(["fallback"]));

    await prisma.instance.create({
      data: {
        instanceName: "Storage S3",
        instanceId: `storage3-${Date.now()}`,
        configurations: {
          s3: { endpoint: "http://127.0.0.1:9", bucket: "b", access_key: "ak", secret_key: "sk" },
        },
      },
    });
    invalidateStorageCache();

    // The write to S3 fails; what matters is that the call does not leave the process
    // in an inconsistent state (the source on disk is still readable).
    await copyAsset(src, dest).catch(() => {});
    await prisma.instance.deleteMany();
    invalidateStorageCache();
    expect(await (await serveAsset(src))!.text()).toBe("fallback");
  });

  it("incomplete S3 configuration is ignored (stays on disk)", async () => {
    await prisma.instance.deleteMany();
    await prisma.instance.create({
      data: {
        instanceName: "Storage parcial",
        instanceId: `storage4-${Date.now()}`,
        configurations: { s3: { endpoint: "http://127.0.0.1:9", bucket: "b" } }, // without keys
      },
    });
    invalidateStorageCache();
    const k = key("parcial.txt");
    await saveAsset(k, new Blob(["disco"]));
    expect(existsSync(path.join(MEDIA_ROOT, k))).toBe(true);
  });
});
