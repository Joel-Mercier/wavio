jest.mock("lucide-react-native/icons/chevrons-up-down", () => () => null);
jest.mock("@/components/ui/input", () => {
  const { TextInput, View } = require("react-native");
  return { InputField: TextInput, InputSlot: View };
});
jest.mock("@/components/ui/pressable", () => ({
  Pressable: require("react-native").Pressable,
}));
jest.mock("@/components/ui/text", () => ({
  Text: require("react-native").Text,
}));

import { TextInput } from "react-native";
import TestRenderer, { act } from "react-test-renderer";
import UrlInputField from "@/components/forms/UrlInputField";

function typeInto(text: string, value = "https://") {
  const onChangeText = jest.fn();
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <UrlInputField value={value} onChangeText={onChangeText} />,
    );
  });
  act(() => {
    renderer.root.findByType(TextInput).props.onChangeText(text);
  });
  return onChangeText;
}

describe("UrlInputField host input", () => {
  it("removes the spaces a keyboard inserts around the dots", () => {
    expect(typeInto("music. example. com")).toHaveBeenCalledWith(
      "https://music.example.com",
    );
  });

  it("does not stack a second scheme on a pasted URL with a leading space", () => {
    expect(typeInto(" https://music.example.com")).toHaveBeenCalledWith(
      "https://music.example.com",
    );
  });

  it("removes the spaces from the host of a pasted URL", () => {
    expect(
      typeInto("https://music. example. com/My Music"),
    ).toHaveBeenCalledWith("https://music.example.com/My Music");
  });

  it("keeps the selected scheme when a URL with another scheme is pasted", () => {
    expect(typeInto("http://nas.local", "https://")).toHaveBeenCalledWith(
      "https://nas.local",
    );
  });
});
