import { PIMI_ARTIFACT_FENCE } from "./chat-artifact.js";
import { PIMI_HTML_FENCE, PIMI_HTML_VARIABLES } from "./chat-html.js";
import { PIMI_VEGA_FENCE } from "./chat-vega.js";
import {
  FLOW_EDGE_LABEL_MAX_CHARACTERS,
  PIMI_VIEW_FENCE,
  VIEW_NODE_FIELDS,
  VIEW_TONES,
} from "./chat-view.js";

/**
 * Agents are not taught the chart node (a chart is a pimi-vega block) or the table node (a table
 * is a Markdown table, which chat renders as prose). Stored chats still draw both.
 */
const UNTAUGHT_NODES: ReadonlySet<string> = new Set(["chart", "table"]);
const TAUGHT_NODE_FIELDS = Object.entries(VIEW_NODE_FIELDS).filter(
  ([type]) => !UNTAUGHT_NODES.has(type),
);

/** The core Pimi tool that returns the block formats to a provider that cannot read skills. */
export const PIMI_VISUALIZATION_GUIDE_TOOL = "get_pimi_visualization_guide";

function brief(formats: string): string {
  return `Pimi chat renders ${PIMI_VEGA_FENCE}, ${PIMI_VIEW_FENCE}, ${PIMI_HTML_FENCE} and mermaid fenced blocks inline in a reply. To show a chart, diagram, or interactive visual, write one in the reply, not a project file unless the user asks for a file. For any diagram (flow, steps, decision tree, repo layout, what runs where, sequence) write a pimi-view block, not mermaid. For a chart of numbers write pimi-vega. Use pimi-html only for something to click, and mermaid only for a gantt, ER, or class diagram. Before you write the first block, ${formats} for the formats.`;
}

/** For providers that read the bundled pimi-visualize skill, whose SKILL.md holds the formats. */
export const PIMI_VISUALIZATION_BRIEF = brief("load the pimi-visualize skill");

/** For providers that cannot read skills but have Pimi's tools. */
export const PIMI_VISUALIZATION_TOOL_BRIEF = brief(`call ${PIMI_VISUALIZATION_GUIDE_TOOL}`);

function example(fence: string, body: unknown): string {
  return ["```" + fence, JSON.stringify(body), "```"].join("\n");
}

const FLOW_EXAMPLE = example(PIMI_VIEW_FENCE, {
  title: "From send to reply",
  root: {
    type: "flow",
    nodes: [
      { id: "a", label: "Composer", detail: "app/composer/submit.ts", kind: "code" },
      { id: "b", label: "Daemon", detail: "session.ts", kind: "service" },
      { id: "c", label: "Agent", kind: "agent" },
      { id: "d", label: "Chat view", kind: "user" },
    ],
    edges: [
      { from: "a", to: "b", label: "WebSocket" },
      { from: "b", to: "c", label: "prompt" },
      { from: "c", to: "d", label: "stream" },
    ],
  },
});

const TREE_EXAMPLE = example(PIMI_VIEW_FENCE, {
  title: "Repo layout",
  root: {
    type: "tree",
    items: [
      {
        label: "packages/",
        children: [
          { label: "app/", detail: "phone and desktop UI", kind: "code" },
          { label: "server/", detail: "the daemon", kind: "service" },
        ],
      },
      { label: "index.ts", detail: "entry point", kind: "file" },
    ],
  },
});

const DECISION_EXAMPLE = example(PIMI_VIEW_FENCE, {
  title: "Is this argument an option?",
  root: {
    type: "flow",
    direction: "down",
    nodes: [
      { id: "a", label: "Next argument", kind: "step" },
      { id: "b", label: "Starts with a dash?", kind: "decision" },
      { id: "c", label: "Known option?", kind: "decision" },
      { id: "d", label: "Parse the option", kind: "code", tone: "positive" },
      { id: "e", label: "Unknown option error", tone: "negative" },
      { id: "f", label: "Keep as a plain argument", kind: "step" },
    ],
    edges: [
      { from: "a", to: "b", label: "check" },
      { from: "b", to: "c", label: "yes" },
      { from: "b", to: "f", label: "no" },
      { from: "c", to: "d", label: "yes" },
      { from: "c", to: "e", label: "no" },
    ],
  },
});

const INFRA_EXAMPLE = example(PIMI_VIEW_FENCE, {
  title: "What runs where",
  root: {
    type: "flow",
    lanes: [
      { id: "dev", label: "Your machine" },
      { id: "cloud", label: "Cloud" },
    ],
    nodes: [
      { id: "app", label: "Desktop app", kind: "user", lane: "dev" },
      { id: "daemon", label: "Daemon", detail: "port 6767", kind: "service", lane: "dev" },
      {
        id: "relay",
        label: "Relay",
        detail: "encrypted bytes only",
        kind: "service",
        lane: "cloud",
      },
      { id: "queue", label: "Push queue", kind: "queue", lane: "cloud" },
    ],
    edges: [
      { from: "app", to: "daemon", label: "WebSocket" },
      { from: "daemon", to: "relay", label: "outbound TLS" },
      { from: "relay", to: "queue", label: "wake request" },
    ],
  },
});

const SEQUENCE_EXAMPLE = example(PIMI_VIEW_FENCE, {
  title: "Login",
  root: {
    type: "sequence",
    participants: [
      { id: "u", label: "Browser" },
      { id: "s", label: "Server" },
      { id: "d", label: "Database" },
    ],
    steps: [
      { from: "u", to: "s", label: "POST /login" },
      { from: "s", to: "d", label: "find user" },
      { from: "d", to: "s", label: "user row", reply: true },
      { from: "s", to: "u", label: "session cookie", reply: true },
    ],
  },
});

const VEGA_EXAMPLE = example(PIMI_VEGA_FENCE, {
  title: "Signups per week",
  data: {
    values: [
      { week: "W1", signups: 120 },
      { week: "W2", signups: 180 },
    ],
  },
  mark: "line",
  encoding: {
    x: { field: "week", type: "ordinal", title: "Week" },
    y: { field: "signups", type: "quantitative", title: "Signups" },
  },
});

/**
 * What each block accepts, which to pick for which job, and a short example of each. Written from
 * the parsers' own constants. The guide tool returns it, the pimi-visualize skill ships it, and a
 * provider with neither gets it inline.
 */
export const PIMI_VISUALIZATION_INSTRUCTIONS = [
  "Pimi chat renders these fenced code blocks inline in a reply. Pick the first block in this list that fits.",
  "",
  `1. ${PIMI_VIEW_FENCE} for any diagram (flow, steps, state machine, decision tree, sequence of calls, repo tree, what runs where) and a row of numbers or progress bars.`,
  `2. ${PIMI_VEGA_FENCE} for charts of numbers: line, bar, area, scatter, pie.`,
  `3. ${PIMI_HTML_FENCE} only when the reader must click, type, or drag.`,
  "4. mermaid only for a diagram pimi-view has no node for: a gantt chart, an ER diagram, a class diagram.",
  "Pimi draws the first two in its own colors, fonts, and light and dark themes, at a readable size on a phone. Mermaid text comes out small.",
  "",
  "Hard rules:",
  `- Flows: at most 12 boxes; split a bigger one into two blocks. Name boxes with the real names from the code. Label an edge with at most 3 words that say what moves along it. A label over ${FLOW_EDGE_LABEL_MAX_CHARACTERS} characters is cut off, and a phone cuts sooner, so put longer notes in the box detail.`,
  "- Sequences: at most 5 participants. A phone gives each one about 60 px, room for one short word.",
  "- Charts: at most 6 series. Label both axes.",
  "- All blocks: One diagram or one chart per block. Never set colors, fonts, or sizes. Write plain text in every label.",
  "",
  "Which view to use (the full list of nodes is below):",
  `- Flow (what happens, step by step): a flow with kind on each box. Use "user", "agent", "service", "data", "code" so the boxes get icons and colors.`,
  '- Decision tree or logic: a flow with direction "down". Use kind decision for each question box, and label each edge from it yes or no.',
  "- Repo explainer (files, modules, entry points): for a repo or folder layout use a tree. Put what each item is for in detail. Use a flow with edges only when the point is which package depends on which.",
  "- Infra or architecture (services, queues, databases, networks): a flow with lanes. One lane per place something runs (phone, your machine, cloud). Edges that cross lanes are the network calls.",
  "- Calls between things over time: a sequence.",
  "",
  "Which way a flow runs:",
  "- Leave direction out. Pimi draws a chain of steps left to right when it fits the reply, and a tree or a set of branches top to bottom. Example: browser, CDN, load balancer, API, database is drawn left to right; one question with a yes branch and a no branch is drawn top to bottom.",
  '- Set direction only in two cases: "down" for a decision tree, and "right" or "down" when the user asks for that direction. Pimi then keeps it, and a "right" flow wider than the reply scrolls sideways.',
  "- Edge labels take up room along a left to right flow. In a chain of 5 or more boxes, label only the edges where the label says something the boxes do not, like HTTPS or SQL. Leave out labels like next, then, pass.",
  "",
  `${PIMI_VIEW_FENCE}: JSON {"title", "root", optional "id"} where root is a node. Each node is an object with a "type" and these fields:`,
  ...TAUGHT_NODE_FIELDS.map(([type, fields]) => `- ${type}: ${fields}`),
  `A tone is one of ${VIEW_TONES.join(", ")}. Every text field is plain text: no Markdown, HTML, links, images, or colors. Pimi lays out flows and sequences itself. Put several nodes in a stack, grid, or section to show a diagram next to its numbers.`,
  "A later block with the same id replaces the earlier one in the same reply.",
  "",
  "Flow example:",
  FLOW_EXAMPLE,
  "Repo tree example:",
  TREE_EXAMPLE,
  "Decision tree example:",
  DECISION_EXAMPLE,
  "Infra example (lanes):",
  INFRA_EXAMPLE,
  "Sequence example:",
  SEQUENCE_EXAMPLE,
  "",
  `${PIMI_VEGA_FENCE}: one Vega-Lite v6 spec as JSON.`,
  '- Rows go inline in data.values. Nothing can load: a "url" or "href" property anywhere in the spec fails the block, and so does a raw Vega spec.',
  "- Pimi fits the width, shows tooltips, and shows the spec's title above the chart.",
  "- Pimi applies its theme's series palette, axis colors, and fonts for light and dark. Omit colors, fonts, and config: a fixed color is drawn as written in both themes.",
  "Example:",
  VEGA_EXAMPLE,
  "",
  `${PIMI_HTML_FENCE}: one HTML document or fragment, run in a sandboxed frame.`,
  "- No network, storage, or navigation: remote scripts, styles, fonts, images, and fetch fail. Put the CSS, JavaScript, and data in the block.",
  `- Pimi sets the page background, text color, and font for its light and dark themes. Use these custom properties, not fixed colors: ${PIMI_HTML_VARIABLES.map((name) => `--pimi-${name}`).join(", ")}.`,
  "- Set width to 100% of the frame. The frame is the reply's width, about 360 px on a phone. It follows the content's height up to 640 px, then scrolls, so 100vh has no meaning.",
  "- The <title> is shown above the frame. Three backticks inside the block end it.",
  `- ${PIMI_ARTIFACT_FENCE} holds {"title", "path"} and runs a saved .html file the same way, with the path relative to the working directory.`,
  "",
  "mermaid: a Mermaid diagram, scaled down to fit the reply's width. Node and edge labels do not wrap.",
  "",
  "Chat Markdown renders GFM tables. Write a table as a Markdown table.",
  "Chat Markdown does not render math. Write formulas in Unicode, not LaTeX.",
].join("\n");
