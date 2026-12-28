import { useState } from "react";
import { useTranslation } from "react-i18next";
import DownloadProgressBar from "@/components/downloaders/DownloadProgressBar";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import ConfirmActionDialog from "@/components/settings/ConfirmActionDialog";
import { SettingsActionRow } from "@/components/settings/SettingsRows";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import {
  type AnalysisOutcome,
  useLibraryAnalysis,
} from "@/hooks/audioMuse/useLibraryAnalysis";
import { useSettingsToast } from "@/hooks/useSettingsToast";
import type { AnalysisProgress } from "@/services/audioMuse/analysis";

// The last stretch of a scan, once every album is done: AudioMuse rebuilds its
// indexes from here on.
const INDEXING_PERCENT = 95;

const POLL_ERROR_KEYS = {
  unauthorized: "app.settings.integrations.audiomuse.tokenRejected",
  unreachable: "app.settings.integrations.audiomuse.connectionFailed",
} as const;

export default function LibraryAnalysisRow() {
  const { t } = useTranslation();
  const { showSuccessToast, showInfoToast, showErrorToast } =
    useSettingsToast();
  const [confirming, setConfirming] = useState<"start" | "cancel" | null>(null);

  const handleEnded = (outcome: AnalysisOutcome) => {
    const message = t(
      `app.settings.integrations.audiomuse.analysis.${outcome}`,
    );
    if (outcome === "succeeded") showSuccessToast(message);
    else if (outcome === "failed") showErrorToast(message);
    else showInfoToast(message);
  };

  const { progress, pollError, start, cancel, isStarting, isCancelling } =
    useLibraryAnalysis({ onEnded: handleEnded });

  const handleStart = async () => {
    setConfirming(null);
    try {
      const result = await start();
      if (result === "busy") {
        showInfoToast(t("app.settings.integrations.audiomuse.analysis.busy"));
      } else {
        showSuccessToast(
          t("app.settings.integrations.audiomuse.analysis.started"),
        );
      }
    } catch {
      showErrorToast(
        t("app.settings.integrations.audiomuse.analysis.startFailed"),
      );
    }
  };

  const handleCancel = async () => {
    setConfirming(null);
    try {
      if (await cancel()) {
        showInfoToast(
          t("app.settings.integrations.audiomuse.analysis.stopped"),
        );
      }
    } catch {
      showErrorToast(
        t("app.settings.integrations.audiomuse.analysis.cancelFailed"),
      );
    }
  };

  const progressDetail = ({ percent, albums }: AnalysisProgress) => {
    if (albums) {
      return t("app.settings.integrations.audiomuse.analysis.albums", albums);
    }
    return percent >= INDEXING_PERCENT
      ? t("app.settings.integrations.audiomuse.analysis.finishing")
      : t("app.settings.integrations.audiomuse.analysis.inProgress");
  };

  return (
    <>
      {progress ? (
        <VStack className="py-4 gap-y-3">
          <HStack className="items-center justify-between gap-x-4">
            <VStack className="flex-1 gap-y-1">
              <Heading className="text-white font-normal" size="md">
                {t("app.settings.integrations.audiomuse.analysis.running")}
              </Heading>
              <Text className="text-primary-100 text-sm">
                {pollError
                  ? t(POLL_ERROR_KEYS[pollError])
                  : `${progressDetail(progress)} · ${progress.percent}%`}
              </Text>
            </VStack>
            <FadeOutScaleDown
              onPress={() => setConfirming("cancel")}
              disabled={isCancelling}
              className="items-center justify-center py-2 px-8 border border-white rounded-full"
            >
              <Text className="text-white font-bold text-lg">
                {t("app.settings.integrations.audiomuse.analysis.cancelAction")}
              </Text>
            </FadeOutScaleDown>
          </HStack>
          <DownloadProgressBar percent={progress.percent} />
        </VStack>
      ) : (
        <SettingsActionRow
          label={t("app.settings.integrations.audiomuse.analysis.label")}
          description={t(
            "app.settings.integrations.audiomuse.analysis.description",
          )}
          actionLabel={t("app.settings.integrations.audiomuse.analysis.action")}
          onPress={() => setConfirming("start")}
          disabled={isStarting}
        />
      )}
      <ConfirmActionDialog
        isOpen={confirming === "start"}
        onClose={() => setConfirming(null)}
        title={t("app.settings.integrations.audiomuse.analysis.confirmTitle")}
        description={t(
          "app.settings.integrations.audiomuse.analysis.confirmDescription",
        )}
        cancelLabel={t("app.shared.cancel")}
        confirmLabel={t("app.settings.integrations.audiomuse.analysis.action")}
        onConfirm={handleStart}
      />
      <ConfirmActionDialog
        isOpen={confirming === "cancel"}
        onClose={() => setConfirming(null)}
        title={t(
          "app.settings.integrations.audiomuse.analysis.cancelConfirmTitle",
        )}
        description={t(
          "app.settings.integrations.audiomuse.analysis.cancelConfirmDescription",
        )}
        cancelLabel={t("app.shared.cancel")}
        confirmLabel={t(
          "app.settings.integrations.audiomuse.analysis.cancelAction",
        )}
        confirmVariant="danger"
        onConfirm={handleCancel}
      />
    </>
  );
}
