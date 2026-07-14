import { mkdtemp, lstat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  assertPathContained,
  ensureProjectMediaDirectories,
  getClipOutputPath,
  getProjectMediaPaths,
  validateMediaId,
} from "@/lib/media/paths";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("media paths", () => {
  it("cria diretórios privados e caminhos determinísticos", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "clipflow-media-paths-"));
    temporaryDirectories.push(root);
    const paths = getProjectMediaPaths("project_abc123", root);
    await ensureProjectMediaDirectories(paths);

    expect(getProjectMediaPaths("project_abc123", root)).toEqual(paths);
    expect(getClipOutputPath(paths, "clip_001")).toBe(path.join(paths.outputDir, "clip_001.mp4"));
    expect((await lstat(paths.projectDir)).mode & 0o777).toBe(0o700);
  });

  it.each(["../escape", "a/b", ".", "project id", "-project", "project-"])("rejeita ID inseguro: %s", (value) => {
    expect(() => validateMediaId(value)).toThrow("inválido");
  });

  it("rejeita caminhos irmãos com prefixo semelhante", () => {
    expect(() => assertPathContained("/tmp/media/job", "/tmp/media/job-evil/file.mp4")).toThrow("fora");
  });
});
