import { useWindowDimensions } from "react-native";

// `width:100%`+`maxWidth` constrains the sheet (and is needed for its content to
// measure/render). gorhom pins it with left:0/right:0 *after* the style, so it
// sits flush-left; symmetric horizontal margins then shift it to center. Both
// are 0/no-op in portrait.
export function useCenteredSheetStyle() {
  const { width, height } = useWindowDimensions();
  const maxWidth = Math.min(width, height);
  const margin = Math.max(0, (width - maxWidth) / 2);
  return {
    width: "100%",
    maxWidth,
    marginLeft: margin,
    marginRight: margin,
  } as const;
}
