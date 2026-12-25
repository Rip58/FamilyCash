-- Registro de los cambios que hace el asistente (Claude) con su token.
CREATE TABLE "AgentChange" (
    "id" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "before" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentChange_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AgentChange_createdAt_idx" ON "AgentChange"("createdAt");
