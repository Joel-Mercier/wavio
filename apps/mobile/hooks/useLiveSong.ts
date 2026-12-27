import { useEffect, useState } from "react";
import type { Child } from "@/services/openSubsonic/types";
import { subscribeSongAnnotations } from "@/services/songAnnotations";

// A song held as a copy, such as the one the track menu was opened with, that
// still follows a like or a rating made since: from the menu itself, the media
// notification or the car.
export function useLiveSong() {
  const [song, setSong] = useState<Child | null>(null);
  useEffect(
    () =>
      subscribeSongAnnotations((id, annotation) =>
        setSong((current) =>
          current?.id === id ? { ...current, ...annotation } : current,
        ),
      ),
    [],
  );
  return [song, setSong] as const;
}
