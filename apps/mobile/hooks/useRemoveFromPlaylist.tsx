import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  Toast,
  ToastDescription,
  ToastTitle,
  useToast,
} from "@/components/ui/toast";
import { useUpdatePlaylist } from "@/hooks/backend/usePlaylists";
import type { Child } from "@/services/openSubsonic/types";
import { logError } from "@/utils/log";
import { TOAST_DURATION } from "@/utils/toastDuration";

export function useRemoveFromPlaylist(
  id: string,
  entries: Child[] | undefined,
) {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { mutate: updatePlaylist } = useUpdatePlaylist();

  return useCallback(
    (track: Child | undefined) => {
      const serverIndex = track ? (entries ?? []).indexOf(track) : -1;
      if (serverIndex < 0) return;
      updatePlaylist(
        { id, songIndexToRemove: [String(serverIndex)] },
        {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["playlist", id] });
            queryClient.invalidateQueries({ queryKey: ["playlists"] });
            toast.show({
              placement: "top",
              duration: TOAST_DURATION.default,
              render: () => (
                <Toast action="success">
                  <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
                  <ToastDescription>
                    {t("app.playlists.removeTrackSuccessMessage")}
                  </ToastDescription>
                </Toast>
              ),
            });
          },
          onError: (error) => {
            logError(error);
            toast.show({
              placement: "top",
              duration: TOAST_DURATION.default,
              render: () => (
                <Toast action="error">
                  <ToastTitle>{t("app.shared.toastErrorTitle")}</ToastTitle>
                  <ToastDescription>
                    {t("app.playlists.removeTrackErrorMessage")}
                  </ToastDescription>
                </Toast>
              ),
            });
          },
        },
      );
    },
    [entries, updatePlaylist, id, queryClient, toast, t],
  );
}
