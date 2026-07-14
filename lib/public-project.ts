import type { Project } from "@/lib/types";

export function publicProject(project: Project): Project {
  const safe = { ...project };
  delete safe.sourceUrl;
  return safe;
}
