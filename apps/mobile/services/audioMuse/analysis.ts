import axios from "axios";
import { audioMuseRequest } from "@/services/audioMuse";
import type { AudioMuseTask } from "@/services/audioMuse/types";

const ANALYSIS_TASK_TYPE = "main_analysis";

// 3.x before the Postgres queue reported RQ's own job states next to the
// database ones, so one outcome goes by several names depending on the version.
// Anything unlisted is a task still in flight.
const SUCCEEDED_STATES = new Set(["SUCCESS", "FINISHED"]);
const FAILED_STATES = new Set(["FAIL", "FAILURE", "FAILED"]);
const ENDED_STATES = new Set(["REVOKED", "CANCELED", "UNKNOWN"]);

export interface AnalysisProgress {
  /** 0-100. */
  percent: number;
  /** null while queued and during the final index build. */
  albums: { done: number; total: number } | null;
}

export type AnalysisState =
  | { status: "idle" }
  | ({ status: "running"; taskId: string } & AnalysisProgress)
  /**
   * `ended` is an unknown outcome. AudioMuse revokes or deletes a finished task,
   * successful or not, as soon as another one starts, which then looks exactly
   * like a cancelled one.
   */
  | { status: "succeeded" | "failed" | "ended"; taskId: string };

export type StartAnalysisResult =
  | { status: "started"; taskId: string }
  /** AudioMuse runs one main task at a time, whoever started it. */
  | { status: "busy" };

export async function startAnalysis(): Promise<StartAnalysisResult> {
  try {
    // An empty body keeps the deployment's own album limit and settings.
    const task = await audioMuseRequest<{ task_id: string }>(
      "/api/analysis/start",
      {
        method: "post",
        data: {},
        skipServerScope: true,
        unauthorizedIsExpected: true,
        conflictIsExpected: true,
      },
    );
    return { status: "started", taskId: task.task_id };
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 409) {
      return { status: "busy" };
    }
    throw error;
  }
}

/** Stops everything AudioMuse is running, not only the given task. */
export async function cancelAnalysis(taskId: string): Promise<void> {
  await audioMuseRequest(`/api/cancel/${encodeURIComponent(taskId)}`, {
    method: "post",
    data: {},
    skipServerScope: true,
    unauthorizedIsExpected: true,
  });
}

/**
 * The analysis running on the deployment, whoever started it, or how the one
 * this app was following ended.
 */
export async function getAnalysisState(
  followedTaskId: string | null,
): Promise<AnalysisState> {
  const active = await audioMuseRequest<AudioMuseTask>("/api/active_tasks", {
    skipServerScope: true,
    unauthorizedIsExpected: true,
  });
  if (active?.task_id && active.task_type === ANALYSIS_TASK_TYPE) {
    return {
      status: "running",
      taskId: active.task_id,
      ...readProgress(active),
    };
  }
  if (!followedTaskId) return { status: "idle" };

  const followed = await getTask(followedTaskId);
  const state = (followed?.state ?? "UNKNOWN").toUpperCase();
  if (SUCCEEDED_STATES.has(state)) {
    return { status: "succeeded", taskId: followedTaskId };
  }
  if (FAILED_STATES.has(state)) {
    return { status: "failed", taskId: followedTaskId };
  }
  if (!followed || ENDED_STATES.has(state)) {
    return { status: "ended", taskId: followedTaskId };
  }
  return {
    status: "running",
    taskId: followedTaskId,
    ...readProgress(followed),
  };
}

async function getTask(taskId: string): Promise<AudioMuseTask | null> {
  try {
    return await audioMuseRequest<AudioMuseTask>(
      `/api/status/${encodeURIComponent(taskId)}`,
      {
        skipServerScope: true,
        unauthorizedIsExpected: true,
        notFoundIsExpected: true,
      },
    );
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      return null;
    }
    throw error;
  }
}

function readProgress(task: AudioMuseTask): AnalysisProgress {
  const percent = Math.round(Math.min(100, Math.max(0, task.progress ?? 0)));
  const message = task.details?.status_message ?? task.details?.message ?? "";
  // The album total is only ever reported inside this message.
  const albums = /^Albums (\d+)\/(\d+)$/.exec(message);
  return {
    percent,
    albums: albums
      ? { done: Number(albums[1]), total: Number(albums[2]) }
      : null,
  };
}
