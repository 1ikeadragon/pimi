// Pimi. PolyForm-Noncommercial-1.0.0.
import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { PaperReaderApp, type PaperReaderProps } from "./PaperReaderApp.js";

let root: Root | null = null;
let mountedContainer: HTMLElement | null = null;

function mount(container: HTMLElement, props: PaperReaderProps) {
  if (mountedContainer !== container) {
    if (root) {
      root.unmount();
      root = null;
    }
    mountedContainer = container;
    root = createRoot(container);
  }
  root?.render(React.createElement(PaperReaderApp, props));
}

function unmount() {
  if (root) {
    root.unmount();
    root = null;
  }
  mountedContainer = null;
}

declare global {
  interface Window {
    PimiPaperReader?: {
      mount: typeof mount;
      unmount: typeof unmount;
    };
  }
}

window.PimiPaperReader = { mount, unmount };
export { mount, unmount };
