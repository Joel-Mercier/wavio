import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useEffect, useEffectEvent, useState } from "react";
import {
  type AnalysisState,
  cancelAnalysis,
  getAnalysisState,
  startAnalysis,
} from "@/services/audioMuse/analysis";
import { refreshAnalysisCounts } from "@/services/audioMuse/analysisCounts";
import { watchConnection } from "@/services/audioMuse/connection";
import { isUnauthorized } from "@/services/audioMuse/system";
import { retryUnlessClientError } from "@/services/retry";
import useAudioMuse, { useAudioMuseBase } from "@/stores/audioMuse";

// AudioMuse writes its own progress every 5 s, so asking more often shows
// nothing new.
const POLL_INTERVAL_MS = 5000;

export type AnalysisOutcome = Exclude<
  AnalysisState["status"],
  "idle" | "running"
>;

/**
 * Follows the library analysis while the calling screen is in view, and only
 * then: a scan can last days. The followed task is persisted, so one that ended
 * in the meantime is still reported, and its results picked up, on the next
 * visit.
 */
export function useLibraryAnalysis({
  onEnded,
}: {
  onEnded: (outcome: AnalysisOutcome) => void;
}) {
  const queryClient = useQueryClient();
  const isFocused = useIsFocused();
  const isConnected = useAudioMuse((store) => store.isConnected);
  const serverUrl = useAudioMuse((store) => store.serverUrl);
  const setAnalysisTaskId = useAudioMuse((store) => store.setAnalysisTaskId);
  const [isStarting, setIsStarting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);

  const queryKey = ["audiomuse", "analysis", serverUrl];
  const { data, error } = useQuery({
    queryKey,
    queryFn: () => getAnalysisState(useAudioMuseBase.getState().analysisTaskId),
    enabled: isFocused && isConnected,
    refetchInterval: ({ state }) =>
      state.data?.status === "running" && !isUnauthorized(state.error)
        ? POLL_INTERVAL_MS
        : false,
    refetchOnWindowFocus: true,
    staleTime: 0,
    gcTime: 0,
    retry: retryUnlessClientError,
  });
  const publish = (state: AnalysisState) =>
    queryClient.setQueryData(queryKey, state);

  // The followed id is read from the store, not from render: the screen can be
  // open in several tabs at once, and the first copy to see the end claims it.
  const follow = useEffectEvent((state: AnalysisState) => {
    if (state.status === "idle") return;
    const followed = useAudioMuseBase.getState().analysisTaskId;
    if (state.status === "running") {
      if (state.taskId === followed) return;
      setAnalysisTaskId(state.taskId);
      if (followed) refreshAnalysisCounts();
      return;
    }
    if (state.taskId !== followed) return;
    setAnalysisTaskId(null);
    onEnded(state.status);
    refreshAnalysisCounts();
  });

  useEffect(() => {
    if (data) follow(data);
  }, [data]);

  const start = async () => {
    const isSameConnection = watchConnection();
    setIsStarting(true);
    try {
      const result = await startAnalysis();
      if (result.status === "started" && isSameConnection()) {
        setAnalysisTaskId(result.taskId);
        publish({
          status: "running",
          taskId: result.taskId,
          percent: 0,
          albums: null,
        });
      }
      return result.status;
    } finally {
      // Also after a failure: a request that timed out may have been accepted.
      queryClient.invalidateQueries({ queryKey });
      setIsStarting(false);
    }
  };

  /** Resolves to false when there was nothing left to stop. */
  const cancel = async () => {
    if (data?.status !== "running") return false;
    const { taskId } = data;
    const isSameConnection = watchConnection();
    setIsCancelling(true);
    try {
      // What is on screen can be a poll old, and cancelling hits whatever
      // AudioMuse has moved on to since.
      const current = await getAnalysisState(taskId);
      if (!isSameConnection()) return false;
      if (current.status !== "running" || current.taskId !== taskId) {
        publish(current);
        return false;
      }
      await cancelAnalysis(taskId);
      if (isSameConnection()) {
        publish({ status: "idle" });
        setAnalysisTaskId(null);
        refreshAnalysisCounts();
      }
      return true;
    } finally {
      queryClient.invalidateQueries({ queryKey });
      setIsCancelling(false);
    }
  };

  const pollError = !error
    ? null
    : isUnauthorized(error)
      ? ("unauthorized" as const)
      : ("unreachable" as const);

  return {
    progress: data?.status === "running" ? data : null,
    pollError,
    start,
    cancel,
    isStarting,
    isCancelling,
  };
}
