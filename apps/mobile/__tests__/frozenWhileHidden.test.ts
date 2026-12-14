import * as React from "react";
import TestRenderer, { act } from "react-test-renderer";
import FrozenWhileHidden from "@/components/FrozenWhileHidden";

const renders: string[] = [];

function Row({ label }: { label: string }) {
  renders.push(label);
  return React.createElement("Text", null, label);
}

function render(visible: boolean, label: string) {
  return React.createElement(
    FrozenWhileHidden,
    { visible },
    React.createElement(Row, { label }),
  );
}

beforeEach(() => {
  renders.length = 0;
});

it("renders its children on mount", () => {
  act(() => {
    TestRenderer.create(render(false, "a"));
  });
  expect(renders).toEqual(["a"]);
});

it("skips every parent re-render while hidden, even when the children change", () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(render(false, "a"));
  });
  renders.length = 0;
  act(() => renderer.update(render(false, "b")));
  act(() => renderer.update(render(false, "c")));
  expect(renders).toEqual([]);
  expect(renderer.toJSON()).toMatchObject({ children: ["a"] });
});

it("renders the latest children as soon as it becomes visible", () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(render(false, "a"));
  });
  act(() => renderer.update(render(false, "b")));
  renders.length = 0;
  act(() => renderer.update(render(true, "c")));
  expect(renders).toEqual(["c"]);
  expect(renderer.toJSON()).toMatchObject({ children: ["c"] });
});

it("passes every re-render through while visible", () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(render(true, "a"));
  });
  renders.length = 0;
  act(() => renderer.update(render(true, "b")));
  act(() => renderer.update(render(true, "c")));
  expect(renders).toEqual(["b", "c"]);
});

it("does not re-render on the render that hides it", () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(render(true, "a"));
  });
  renders.length = 0;
  act(() => renderer.update(render(false, "b")));
  expect(renders).toEqual([]);
});

describe("updateOnHide", () => {
  function renderUpdating(visible: boolean, label: string) {
    return React.createElement(
      FrozenWhileHidden,
      { visible, updateOnHide: true },
      React.createElement(Row, { label }),
    );
  }

  it("renders once more on the update that hides it", () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(renderUpdating(true, "a"));
    });
    renders.length = 0;
    act(() => renderer.update(renderUpdating(false, "b")));
    expect(renders).toEqual(["b"]);
  });

  it("then skips every re-render while hidden", () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(renderUpdating(true, "a"));
    });
    act(() => renderer.update(renderUpdating(false, "b")));
    renders.length = 0;
    act(() => renderer.update(renderUpdating(false, "c")));
    act(() => renderer.update(renderUpdating(false, "d")));
    expect(renders).toEqual([]);
    expect(renderer.toJSON()).toMatchObject({ children: ["b"] });
  });
});
