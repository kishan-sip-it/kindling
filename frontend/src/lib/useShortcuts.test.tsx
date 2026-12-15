import { fireEvent, render, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useShortcuts } from "./useShortcuts";

function press(key: string, target: Element = document.body, init: KeyboardEventInit = {}) {
  fireEvent.keyDown(target, { key, ...init });
}

describe("useShortcuts", () => {
  it("ignores keys typed in inputs and when disabled", () => {
    const newLead = vi.fn();
    const { rerender } = renderHook(({ enabled }) => useShortcuts({ c: newLead }, { enabled }), {
      initialProps: { enabled: true },
    });
    const { getByLabelText } = render(
      <div>
        <label htmlFor="q">Search</label>
        <input id="q" />
        <label htmlFor="n">Note</label>
        <textarea id="n" />
        <div contentEditable aria-label="Editor" suppressContentEditableWarning />
      </div>,
    );

    press("c");
    expect(newLead).toHaveBeenCalledTimes(1);

    press("c", getByLabelText("Search"));
    press("c", getByLabelText("Note"));
    press("c", getByLabelText("Editor"));
    press("c", document.body, { ctrlKey: true });
    expect(newLead).toHaveBeenCalledTimes(1);

    rerender({ enabled: false });
    press("c");
    expect(newLead).toHaveBeenCalledTimes(1);
  });

  it("supports g-sequences and mod+k", () => {
    const today = vi.fn();
    const palette = vi.fn();
    renderHook(() => useShortcuts({ "g t": today, "mod+k": palette }));
    press("g");
    press("t");
    expect(today).toHaveBeenCalledTimes(1);
    press("t");
    expect(today).toHaveBeenCalledTimes(1);
    press("k", document.body, { ctrlKey: true });
    expect(palette).toHaveBeenCalledTimes(1);
  });
});
