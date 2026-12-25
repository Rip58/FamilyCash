import { agentPost } from "@/lib/agent/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Las mismas herramientas del asistente por REST: `POST { tool, args }` con `Authorization: Bearer <AGENT_TOKEN>`. */
export async function POST(req: Request) {
  return agentPost(req);
}
