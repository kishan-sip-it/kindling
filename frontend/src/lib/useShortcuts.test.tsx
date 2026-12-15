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

  it("ignores Shift (except ?) and keys pressed while a dialog is open", () => {
    const newLead = vi.fn();
    const help = vi.fn();
    const today = vi.fn();
    const palette = vi.fn();
    renderHook(() => useShortcuts({ c: newLead, "?": help, "g t": today, "mod+k": palette }));

    press("C", document.body, { shiftKey: true });
    press("k", document.body, { ctrlKey: true, shiftKey: true });
    expect(newLead).not.toHaveBeenCalled();
    expect(palette).not.toHaveBeenCalled();
    press("?", document.body, { shiftKey: true });
    expect(help).toHaveBeenCalledTimes(1);

    const { getByRole, unmount } = render(
      <div role="dialog" data-state="open" aria-label="Edit lead">
        <button type="button">Save</button>
      </div>,
    );
    press("c", getByRole("button", { name: "Save" }));
    press("g");
    press("t");
    press("?", document.body, { shiftKey: true });
    expect(newLead).not.toHaveBeenCalled();
    expect(today).not.toHaveBeenCalled();
    expect(help).toHaveBeenCalledTimes(1);
    press("k", document.body, { ctrlKey: true });
    expect(palette).toHaveBeenCalledTimes(1);

    unmount();
    press("c");
    expect(newLead).toHaveBeenCalledTimes(1);
  });
});
