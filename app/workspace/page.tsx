import { AIWorkspace } from "@/components/ai-workspace";

export const dynamic = "force-dynamic";

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<{ projectId?: string; referenceId?: string; sessionId?: string }> }) {
  const query = await searchParams;
  return <AIWorkspace initialProjectId={query.projectId} initialReferenceId={query.referenceId} initialSessionId={query.sessionId} />;
}
