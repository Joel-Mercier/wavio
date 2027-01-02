const mockRequest = jest.fn();

jest.mock("@/services/audioMuse", () => ({
  audioMuseRequest: (...args: unknown[]) => mockRequest(...args),
}));

import {
  cancelAnalysis,
  getAnalysisState,
  startAnalysis,
} from "@/services/audioMuse/analysis";

const httpError = (status: number) =>
  Object.assign(new Error(`HTTP ${status}`), {
    isAxiosError: true,
    response: { status },
  });

const respond = (responses: Record<string, unknown>) =>
  mockRequest.mockImplementation(async (path: string) => {
    const response = responses[path];
    if (response instanceof Error) throw response;
    return response ?? {};
  });

beforeEach(() => mockRequest.mockReset());

describe("startAnalysis", () => {
  it("returns the queued task and leaves the album limit to the server", async () => {
    respond({ "/api/analysis/start": { task_id: "a", status: "NEW" } });

    await expect(startAnalysis()).resolves.toEqual({
      status: "started",
      taskId: "a",
    });
    expect(mockRequest).toHaveBeenCalledWith(
      "/api/analysis/start",
      expect.objectContaining({ method: "post", data: {} }),
    );
  });

  it("reads a 409 as the deployment being busy", async () => {
    respond({ "/api/analysis/start": httpError(409) });

    await expect(startAnalysis()).resolves.toEqual({ status: "busy" });
  });

  it("raises any other refusal", async () => {
    respond({ "/api/analysis/start": httpError(401) });

    await expect(startAnalysis()).rejects.toThrow("HTTP 401");
  });
});

it("cancels the given task", async () => {
  respond({});

  await cancelAnalysis("a b");

  expect(mockRequest).toHaveBeenCalledWith(
    "/api/cancel/a%20b",
    expect.objectContaining({ method: "post" }),
  );
});

describe("getAnalysisState", () => {
  it("is idle when nothing runs and nothing is followed", async () => {
    respond({ "/api/active_tasks": {} });

    await expect(getAnalysisState(null)).resolves.toEqual({ status: "idle" });
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it("reports an analysis started elsewhere, with its album progress", async () => {
    respond({
      "/api/active_tasks": {
        task_id: "other",
        task_type: "main_analysis",
        status: "RUNNING",
        progress: 66.4,
        details: { status_message: "Albums 21/29" },
      },
    });

    await expect(getAnalysisState(null)).resolves.toEqual({
      status: "running",
      taskId: "other",
      percent: 66,
      albums: { done: 21, total: 29 },
    });
  });

  it("has no album progress outside the album phase", async () => {
    respond({
      "/api/active_tasks": {
        task_id: "a",
        task_type: "main_analysis",
        progress: 96,
        details: { status_message: "Building song map projection... (7/10)" },
      },
    });

    await expect(getAnalysisState("a")).resolves.toMatchObject({
      percent: 96,
      albums: null,
    });
  });

  it("does not mistake another kind of task for an analysis", async () => {
    respond({
      "/api/active_tasks": { task_id: "c", task_type: "main_clustering" },
    });

    await expect(getAnalysisState(null)).resolves.toEqual({ status: "idle" });
  });

  it("keeps following an analysis hidden behind another active task", async () => {
    respond({
      "/api/active_tasks": { task_id: "s", task_type: "server_sweep" },
      "/api/status/a": {
        state: "RUNNING",
        progress: 5,
        details: { message: "Albums 0/3" },
      },
    });

    await expect(getAnalysisState("a")).resolves.toEqual({
      status: "running",
      taskId: "a",
      percent: 5,
      albums: { done: 0, total: 3 },
    });
  });

  it.each([
    ["SUCCESS", "succeeded"],
    ["finished", "succeeded"],
    ["FAIL", "failed"],
    ["FAILURE", "failed"],
    ["failed", "failed"],
    ["REVOKED", "ended"],
    ["canceled", "ended"],
  ])("reads the final state %s as %s", async (state, status) => {
    respond({ "/api/active_tasks": {}, "/api/status/a": { state } });

    await expect(getAnalysisState("a")).resolves.toEqual({
      status,
      taskId: "a",
    });
  });

  it("doesn't claim to know how a task the server forgot ended", async () => {
    respond({ "/api/active_tasks": {}, "/api/status/a": httpError(404) });

    await expect(getAnalysisState("a")).resolves.toEqual({
      status: "ended",
      taskId: "a",
    });
  });

  it("raises when the server can't answer, so a scan isn't declared over", async () => {
    respond({ "/api/active_tasks": {}, "/api/status/a": httpError(500) });

    await expect(getAnalysisState("a")).rejects.toThrow("HTTP 500");
  });
});
