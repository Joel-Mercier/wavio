// Issue #225: the Integrations entry was hidden on WebDAV and SMB by a rule that
// only knew about MusicBrainz and AudioMuse-AI, so the ListenBrainz and Last.fm
// screens were unreachable on exactly the libraries no server scrobbles for.

const mockAuth = { serverType: "navidrome" };
let mockFeatures = { podcasts: true, internetRadio: true, audiobooks: true };

jest.mock("@/config/storage", () => ({
  storage: { set: () => {}, getString: () => null, remove: () => {} },
  zustandStorage: {
    setItem: () => {},
    getItem: () => null,
    removeItem: () => {},
  },
}));
jest.mock("uniwind", () => ({
  Uniwind: { getCSSVariable: () => ["#fff"] },
}));
jest.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock("@/stores/auth", () => ({
  useAuthBase: (selector: (state: typeof mockAuth) => unknown) =>
    selector(mockAuth),
}));
jest.mock("@/services/features", () => ({
  useEnabledFeatures: () => mockFeatures,
}));
jest.mock("@/hooks/useCapabilities", () => ({
  useCapabilities: () =>
    jest
      .requireActual("@/services/backend/capabilities")
      .getCapabilities(mockAuth.serverType),
}));
jest.mock("lucide-react-native/icons/archive", () => () => null);
jest.mock("lucide-react-native/icons/audio-lines", () => () => null);
jest.mock("lucide-react-native/icons/bluetooth", () => () => null);
jest.mock("lucide-react-native/icons/car", () => () => null);
jest.mock("lucide-react-native/icons/cloud-download", () => () => null);
jest.mock("lucide-react-native/icons/download", () => () => null);
jest.mock("lucide-react-native/icons/hard-drive", () => () => null);
jest.mock("lucide-react-native/icons/library", () => () => null);
jest.mock("lucide-react-native/icons/life-buoy", () => () => null);
jest.mock("lucide-react-native/icons/mic-signal", () => () => null);
jest.mock("lucide-react-native/icons/palette", () => () => null);
jest.mock("lucide-react-native/icons/radio", () => () => null);
jest.mock("lucide-react-native/icons/refresh-cw", () => () => null);
jest.mock("lucide-react-native/icons/shield-check", () => () => null);
jest.mock("lucide-react-native/icons/workflow", () => () => null);
jest.mock("@/components/settings/SettingsLinkRow", () => () => null);
jest.mock(
  "@/components/settings/SettingsScreenScaffold",
  () =>
    ({ children }: { children: unknown }) =>
      children,
);
jest.mock("@/components/ui/vstack", () => ({
  VStack: ({ children }: { children: unknown }) => children,
}));

import * as React from "react";
import TestRenderer from "react-test-renderer";
import SettingsLinkRow from "@/components/settings/SettingsLinkRow";
import SettingsMenu from "@/components/settings/SettingsMenu";
import { serverTypeSchema } from "@/stores/servers";

const menuHrefs = () => {
  let root!: TestRenderer.ReactTestRenderer;
  TestRenderer.act(() => {
    root = TestRenderer.create(React.createElement(SettingsMenu));
  });
  return root.root
    .findAllByType(SettingsLinkRow)
    .map((row) => row.props.href as string);
};

describe("settings menu", () => {
  test.each(serverTypeSchema.options)("offers Integrations on %s", (type) => {
    mockAuth.serverType = type;
    expect(menuHrefs()).toContain("/settings/integrations");
  });
});

describe("settings menu features", () => {
  beforeEach(() => {
    mockAuth.serverType = "navidrome";
    mockFeatures = { podcasts: true, internetRadio: true, audiobooks: true };
  });

  test("offers Podcasts and Radio while they are on", () => {
    expect(menuHrefs()).toEqual(
      expect.arrayContaining(["/settings/podcasts", "/settings/radio"]),
    );
  });

  test("hides the settings of a feature that is turned off", () => {
    mockFeatures = { podcasts: false, internetRadio: false, audiobooks: true };
    const hrefs = menuHrefs();
    expect(hrefs).not.toContain("/settings/podcasts");
    expect(hrefs).not.toContain("/settings/radio");
    expect(hrefs).toContain("/settings/appearance");
  });
});
