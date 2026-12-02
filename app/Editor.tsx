// The draw-function code pane: the CodeMirror editor, the drawing switcher, and the
// reference of built-ins. App owns the editor's state and wires it through props, so
// this module never depends back on App.

import { CodeEditor } from "./CodeEditor";
import { NEW_DRAWING_VALUE } from "./data";

export interface EditorPanelProps {
  // The text to show, and a key that changes when that text should replace what's
  // in the editor. Replacing the editor's text doesn't change the animation. To
  // animate the new text, the caller has to update the animation too.
  source: string;
  sourceKey: number;
  onChange: (text: string) => void;
  onCollapse: () => void;
  // Names in the drawing library, the one currently open, and a handler that
  // receives either a drawing name or NEW_DRAWING_VALUE.
  drawings: ReadonlyArray<{ readonly name: string }>;
  currentDrawing: string;
  onSelectDrawing: (name: string) => void;
}

/**
 * The code panel that sits beside the drawing: the live editor and a reference of
 * the built-in inputs and functions. The latest code that runs is rendered
 * continuously, so there is no explicit apply step.
 */
export function EditorPanel(props: EditorPanelProps) {
  const library = (
    <div className="library">
      <select
        data-test-id="drawing-select"
        value={props.currentDrawing}
        onChange={(e) => props.onSelectDrawing(e.target.value)}
      >
        {props.drawings.map((drawing) => (
          <option key={drawing.name} value={drawing.name}>
            {drawing.name}
          </option>
        ))}
        <option value={NEW_DRAWING_VALUE}>New drawing…</option>
      </select>
    </div>
  );
  return (
    <div className="code-panel">
      <div className="code-header">
        <span className="code-title">draw code</span>
        <button
          className="icon-btn"
          title="Hide code"
          onClick={props.onCollapse}
        >
          ⟨
        </button>
      </div>
      {library}
      {/* The editor fills this wrapper. */}
      <div className="code-editor-wrap">
        <CodeEditor
          key={props.sourceKey}
          source={props.source}
          onChange={props.onChange}
        />
      </div>
      <ReferencePanel />
    </div>
  );
}

// ── Built-in reference ────────────────────────────────────────────────────────

// One entry in the reference panel: a signature (monospace) and a plain-English
// description.
type RefEntry = readonly [signature: string, description: string];

const INPUTS: ReadonlyArray<RefEntry> = [
  ["shape_slider: Int", "the shape slider value, in [0, 100]"],
];

const FUNCTIONS: ReadonlyArray<RefEntry> = [
  ["random(min: Int, max: Int) -> Int", "a random int in [min, max)"],
  ["abs(n: Int) -> Int", "the absolute value of `n`"],
  [
    "Point(x: Int, y: Int)",
    "a point on the canvas: (0, 0) is the center, x and y run from -500 to 500, and y grows downward",
  ],
  ["Line(start: Point, end: Point)", "a straight-line shape"],
  [
    "Path(shape, start: Int, end: Int, thickness: Int)",
    "draws a shape between times `start` and `end`, in 1/10 s (end <= start draws it instantly)",
  ],
];

// The gleam/list functions the language supports, under their real names. A
// fn(...) below is any function: a fn(x) { ... } written on the spot, a
// helper's name, or a capture like add(1, _).
const LIST_FUNCTIONS: ReadonlyArray<RefEntry> = [
  ["list.map(list, fn(a) -> b) -> List(b)", "each element through `fn`"],
  [
    "list.filter(list, fn(a) -> Bool) -> List(a)",
    "only the elements `fn` says True to",
  ],
  ["list.append(list, list) -> List(a)", "one list after the other"],
  ["list.length(list) -> Int", "the number of elements"],
  ["list.flatten(List(List(a))) -> List(a)", "the inner lists, end to end"],
];

// A collapsible panel of the inputs and built-ins available to draw, with their
// types/signatures. Uses native <details>/<summary> so it needs no state, and starts
// collapsed to leave more room for the editor.
function ReferencePanel() {
  return (
    <details className="reference">
      <summary className="reference-summary">Built-ins</summary>
      <div className="reference-body">
        <RefGroup title="Inputs" entries={INPUTS} />
        <RefGroup title="Functions" entries={FUNCTIONS} />
        <RefGroup title="Lists" entries={LIST_FUNCTIONS} />
      </div>
    </details>
  );
}

function RefGroup({
  title,
  entries,
}: {
  title: string;
  entries: ReadonlyArray<RefEntry>;
}) {
  return (
    <div className="reference-group">
      <div className="reference-group-title">{title}</div>
      <div className="reference-rows">
        {entries.map(([signature, description]) => (
          <div className="reference-row" key={signature}>
            <code className="reference-sig">{signature}</code>
            <span className="reference-desc">{description}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
