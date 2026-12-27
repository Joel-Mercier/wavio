import Undo2 from "lucide-react-native/icons/undo-2";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import {
  Toast,
  ToastDescription,
  ToastTitle,
  useToast,
} from "@/components/ui/toast";
import { TOAST_DURATION } from "@/utils/toastDuration";

let undoToastId: string | null = null;

// Hiding is reversible from the sheet, but the queue copies it removed are not:
// the undo here is the only way to get them back where they were.
export function useHiddenTracksToast() {
  const { t } = useTranslation();
  const toast = useToast();

  return useCallback(
    (description: string, onUndo?: () => void) => {
      if (undoToastId) toast.close(undoToastId);
      undoToastId = toast.show({
        placement: "top",
        duration: onUndo ? TOAST_DURATION.long : TOAST_DURATION.default,
        render: ({ id }) => (
          <Toast
            action="success"
            button={
              onUndo && {
                label: t("app.queue.undo"),
                icon: Undo2,
                testID: "hidden-tracks-undo-button",
                onPress: () => {
                  // Still pressable while it fades out.
                  if (undoToastId !== id) return;
                  undoToastId = null;
                  toast.close(id);
                  onUndo();
                },
              }
            }
          >
            <ToastTitle>{t("app.shared.toastSuccessTitle")}</ToastTitle>
            <ToastDescription numberOfLines={4}>{description}</ToastDescription>
          </Toast>
        ),
      });
    },
    [toast, t],
  );
}
