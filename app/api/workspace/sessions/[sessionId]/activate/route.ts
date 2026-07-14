import { validateWorkspaceRequest, workspaceError } from "@/lib/workspace/api";
import { activateWorkspaceSession } from "@/lib/workspace/store";

export async function POST(request: Request, context: { params: Promise<{ sessionId: string }> }) {
  const invalid = validateWorkspaceRequest(request);
  if (invalid) return invalid;
  try {
    const { sessionId } = await context.params;
    return Response.json({ session: activateWorkspaceSession(sessionId) });
  } catch (error) { return workspaceError(error); }
}
