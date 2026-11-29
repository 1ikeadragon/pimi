import mermaid from "mermaid";
import {
  parseMermaidRuntimeRenderMessage,
  type MermaidRuntimeMessage,
  type MermaidRuntimeRenderMessage,
} from "./messages";

declare global {
  interface Window {
    ReactNativeWebView?: {
      postMessage?: (data: string) => void;
    };
    __PIMI_MERMAID_RUNTIME_RECEIVE__?: (message: unknown) => void;
  }
}

function sendToHost(message: MermaidRuntimeMessage): void {
  window.ReactNativeWebView?.postMessage?.(JSON.stringify(message));
  if (window.parent !== window) {
    window.parent.postMessage(message, "*");
  }
}

/**
 * The app's Workbench surfaces, text and borders for each scheme, so a diagram sits on the chat
 * like the rest of the reply instead of in Mermaid's yellow and grey defaults. The chart colors
 * are the app's series colors, for the pie and the colored sequence parts.
 */
const PALETTES = {
  light: {
    node: "#f1f1f3",
    nodeBorder: "#c9c9d0",
    cluster: "#f7f7f8",
    clusterBorder: "#d9d9de",
    text: "#17171a",
    line: "#5f5f67",
    labelBackground: "#ffffff",
    note: "#fff6d6",
    series: [
      "#2a78d6",
      "#eb6834",
      "#1baf7a",
      "#eda100",
      "#e87ba4",
      "#008300",
      "#6250d6",
      "#e34948",
    ],
  },
  dark: {
    node: "#26262a",
    nodeBorder: "#46464c",
    cluster: "#19191c",
    clusterBorder: "#35353a",
    text: "#ececef",
    line: "#9a9aa2",
    labelBackground: "#111113",
    note: "#3a3320",
    series: [
      "#3987e5",
      "#d95926",
      "#199e70",
      "#c98500",
      "#d55181",
      "#008300",
      "#9085e9",
      "#e66767",
    ],
  },
} as const;

function themeVariables(colorScheme: "light" | "dark"): Record<string, string | boolean> {
  const p = PALETTES[colorScheme];
  const variables: Record<string, string | boolean> = {
    darkMode: colorScheme === "dark",
    background: "transparent",
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    fontSize: "14px",
    primaryColor: p.node,
    primaryBorderColor: p.nodeBorder,
    primaryTextColor: p.text,
    secondaryColor: p.cluster,
    secondaryBorderColor: p.clusterBorder,
    secondaryTextColor: p.text,
    tertiaryColor: p.cluster,
    tertiaryBorderColor: p.clusterBorder,
    tertiaryTextColor: p.text,
    mainBkg: p.node,
    nodeBorder: p.nodeBorder,
    nodeTextColor: p.text,
    clusterBkg: p.cluster,
    clusterBorder: p.clusterBorder,
    titleColor: p.text,
    lineColor: p.line,
    textColor: p.text,
    edgeLabelBackground: p.labelBackground,
    noteBkgColor: p.note,
    noteTextColor: p.text,
    noteBorderColor: p.clusterBorder,
    actorBkg: p.node,
    actorBorder: p.nodeBorder,
    actorTextColor: p.text,
    actorLineColor: p.line,
    signalColor: p.line,
    signalTextColor: p.text,
    labelBoxBkgColor: p.cluster,
    labelBoxBorderColor: p.clusterBorder,
    labelTextColor: p.text,
    loopTextColor: p.text,
    activationBkgColor: p.node,
    activationBorderColor: p.nodeBorder,
    sequenceNumberColor: p.labelBackground,
    pieTitleTextColor: p.text,
    pieSectionTextColor: p.labelBackground,
    pieLegendTextColor: p.text,
    pieStrokeColor: p.labelBackground,
  };
  p.series.forEach((color, index) => {
    variables[`pie${index + 1}`] = color;
  });
  return variables;
}

function initializeMermaid(colorScheme: "light" | "dark"): void {
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    suppressErrorRendering: true,
    theme: "base",
    themeVariables: themeVariables(colorScheme),
    secure: [
      "secure",
      "securityLevel",
      "startOnLoad",
      "maxTextSize",
      "suppressErrorRendering",
      "maxEdges",
      "theme",
      "themeVariables",
      "themeCSS",
    ],
    flowchart: { htmlLabels: false },
    class: { htmlLabels: false },
  });
}

function setViewport(interactive: boolean): void {
  document
    .querySelector('meta[name="viewport"]')
    ?.setAttribute(
      "content",
      interactive
        ? "width=device-width, initial-scale=1, maximum-scale=8"
        : "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no",
    );
}

let latestRevision = 0;
let pendingRender: MermaidRuntimeRenderMessage | null = null;
let isRendering = false;
let isDrainScheduled = false;

interface DiagramSize {
  height: number;
  width: number;
}

/**
 * Mermaid emits `width="100%"` with an inline `max-width` in pixels, so the diagram renders at
 * its natural width and never fills a larger box. The host sizes this frame, so let the diagram
 * follow the frame in both directions instead.
 */
function stretchToFrame(svg: SVGSVGElement): void {
  svg.style.maxWidth = "100%";
  svg.style.maxHeight = "100%";
  svg.style.width = "100%";
  svg.style.height = "100%";
}

/**
 * The reported size is the host's content size, and the host feeds it back as this frame's size.
 * Measuring the rendered box would make that a loop: every re-render lands in a frame the last
 * measurement shrank by the container's padding, so a streaming diagram ratchets down to nothing.
 * The viewBox is the diagram's own size and doesn't move.
 */
function measureDiagram(host: HTMLElement, svg: SVGSVGElement | null): DiagramSize {
  const viewBox = svg?.viewBox.baseVal;
  if (viewBox && viewBox.width > 0 && viewBox.height > 0) {
    return { height: Math.ceil(viewBox.height), width: Math.ceil(viewBox.width) };
  }
  const rect = svg?.getBoundingClientRect();
  return {
    height: Math.ceil(rect?.height ?? host.scrollHeight),
    width: Math.ceil(rect?.width ?? host.scrollWidth),
  };
}

async function render(message: MermaidRuntimeRenderMessage): Promise<void> {
  try {
    initializeMermaid(message.colorScheme);
    const { svg } = await mermaid.render(`pimi-mermaid-${message.revision}`, message.source);
    if (message.revision !== latestRevision) {
      return;
    }
    setViewport(message.interactive);
    const host = document.getElementById("diagram");
    if (!host) {
      return;
    }
    host.innerHTML = svg;
    const element = host.querySelector("svg");
    if (element) {
      stretchToFrame(element);
    }
    const size = measureDiagram(host, element);
    sendToHost({
      type: "rendered",
      revision: message.revision,
      source: message.source,
      colorScheme: message.colorScheme,
      height: size.height,
      width: size.width,
    });
  } catch {
    if (message.revision === latestRevision) {
      sendToHost({ type: "renderError", revision: message.revision });
    }
  }
}

async function drainRenderQueue(): Promise<void> {
  if (isRendering) {
    return;
  }
  isRendering = true;
  try {
    while (pendingRender) {
      const next = pendingRender;
      pendingRender = null;
      await render(next);
    }
  } finally {
    isRendering = false;
  }
}

function receiveRender(value: unknown): void {
  const message = parseMermaidRuntimeRenderMessage(value);
  if (!message) {
    return;
  }
  latestRevision = message.revision;
  pendingRender = message;
  if (isRendering || isDrainScheduled) {
    return;
  }
  isDrainScheduled = true;
  window.setTimeout(() => {
    isDrainScheduled = false;
    void drainRenderQueue();
  }, 0);
}

window.__PIMI_MERMAID_RUNTIME_RECEIVE__ = receiveRender;
window.addEventListener("message", (event) => {
  if (event.source === window.parent) {
    receiveRender(event.data);
  }
});

sendToHost({ type: "bridgeReady" });
