import Undo2 from "lucide-react-native/icons/undo-2";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  Toast,
  ToastDescription,
  ToastTitle,
  useToast,
} from "@/components/ui/toast";
import useQueue, { type QueueTrack } from "@/stores/queue";
import { TOAST_DURATION } from "@/utils/toastDuration";

export type RemovedQueueEntry = { track: QueueTrack; index: number };

// Only the latest removal is undoable, whichever screen it came from: a stack of
// undo toasts would leave the user guessing which one brings back which track.
let undoToastId: string | null = null;

export function useQueueRemovalToast() {
  const { t } = useTranslation();
  const toast = useToast();

  return useCallback(
    (removed: RemovedQueueEntry[]) => {
      if (removed.length === 0) return;
      // Ascending, so each copy goes back into the slot it had before the ones
      // after it are reinserted.
      const entries = [...removed].sort((a, b) => a.index - b.index);
      if (undoToastId) toast.close(undoToastId);
      undoToastId = toast.show({
        placement: "top",
        duration: TOAST_DURATION.long,
        render: ({ id }) => (
          <Toast
            action="success"
            button={{
              label: t("app.queue.undo"),
              icon: Undo2,
              testID: "queue-undo-remove-button",
              onPress: () => {
                // Still pressable while it fades out.
                if (undoToastId !== id) return;
                undoToastId = null;
                toast.close(id);
                const { restoreAt } = useQueue.getState();
                for (const { track, index } of entries) {
                  restoreAt(track, index);
                }
              },
            }}
          >
            <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
            <ToastDescription numberOfLines={2}>
              {t("app.queue.removedTrackFromQueueMessage", {
                title: entries[0].track.title ?? "",
              })}
            </ToastDescription>
          </Toast>
        ),
      });
    },
    [toast, t],
  );
}
