import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  notes: vi.fn(), planograms: vi.fn(), steps: vi.fn(), remove: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: {
  nightNotePhoto: { findMany: mocks.notes },
  planogramPhoto: { findMany: mocks.planograms },
  protocolStep: { findMany: mocks.steps },
} }));
vi.mock("@/lib/storage", () => ({ deleteStoredFiles: mocks.remove }));
import { discardUnusedFiles } from "@/lib/discard-unused-files";

describe("limpieza de fotos sin referencias", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.notes.mockResolvedValue([{ pathname: "reports/nota.jpg" }]);
    mocks.planograms.mockResolvedValue([{ pathname: "reports/lineal.jpg" }]);
    mocks.steps.mockResolvedValue([{ photoPathname: "reports/paso.jpg" }]);
  });
  it("conserva las fotos de los tres tipos y rechaza rutas inseguras", async () => {
    await discardUnusedFiles(["reports/nota.jpg", "reports/lineal.jpg", "reports/paso.jpg", "reports/libre.jpg", "reports/../secreto.jpg"]);
    expect(mocks.remove).toHaveBeenCalledWith(["reports/libre.jpg"]);
  });
});
