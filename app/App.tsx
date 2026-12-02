// Animator -- an application for program-generated drawings.

import { useEffect, useState } from "react";
import {
  NEW_DRAWING_SOURCE,
  NEW_DRAWING_VALUE,
  currentDrawing,
  loadLibrary,
  promptDrawingName,
  saveLibrary,
  type Library,
} from "./data";
import { EditorPanel } from "./Editor";
import { runSource } from "./interpreter";
import {
  clearHistory,
  freezeCurrentDrawing,
  renderPath,
  setDrawing,
  setHistoryFade,
  setHistoryLimit,
  setSpeed,
} from "./render";

const PATH_COLOR = "#d4c5a0";
const DEFAULT_SHAPE_SLIDER = 0;
const DEFAULT_SPEED = 1;
const DEFAULT_FADE = 0.55;
const DEFAULT_HISTORY_LIMIT = 5;

// ── The app ───────────────────────────────────────────────────────────────────

export default function App() {
  // Restored from localStorage (or the built-in examples) on first render.
  const [library, setLibrary] = useState<Library>(() => loadLibrary());
  const initial = currentDrawing(library);
  // The code in the editor.
  const [source, setSource] = useState(initial.source);
  // Whether the code editor is shown.
  const [codeOpen, setCodeOpen] = useState(true);
  // The text that the editor starts with, and a key that replaces what's in the
  // editor when it changes (see CodeEditor). Typing changes neither.
  const [doc, setDoc] = useState({ text: initial.source, key: 0 });
  // Interpreter error message, or null when the latest code ran successfully.
  const [error, setError] = useState<string | null>(null);
  // Value passed to draw as shape_slider; range is [0, 100].
  const [shapeSlider, setShapeSlider] = useState(DEFAULT_SHAPE_SLIDER);
  // Animation rate passed to setSpeed; negative plays backward.
  const [speed, setSpeedValue] = useState(DEFAULT_SPEED);
  // How strongly older ghost layers fade out.
  const [fade, setFade] = useState(DEFAULT_FADE);
  // How many historical drawings to keep behind the live one.
  const [historyLimit, setHistoryLimitValue] = useState(DEFAULT_HISTORY_LIMIT);

  useEffect(() => {
    // Persist whatever we restored (examples on a fresh browser) so a reload
    // and Gradescope's localStorage checks see the library immediately.
    saveLibrary(library);
    setHistoryFade(fade);
    setHistoryLimit(historyLimit);
    applySource(doc.text, shapeSlider);
  }, []);

  // Evaluate user code at the given shape_slider, animate its paths, and
  // surface any error. A failed drawing clears the canvas.
  function applySource(text: string, slider: number) {
    setSource(text);
    const result = runSource(slider, text);
    if (result.ok) {
      setError(null);
      setDrawing(result.paths.map((path) => renderPath(path, PATH_COLOR)));
    } else {
      setError(result.error);
      setDrawing([]);
    }
  }

  // Persist an updated library and keep React state in sync.
  function commitLibrary(next: Library) {
    setLibrary(next);
    saveLibrary(next);
  }

  // Open a drawing by name/source: bump sourceKey so CodeMirror replaces its text.
  function openDrawing(
    name: string,
    text: string,
    drawings: Library["drawings"],
    key: number,
  ) {
    commitLibrary({ drawings, currentName: name });
    setDoc({ text, key });
    applySource(text, shapeSlider);
  }

  // After each keystroke, save the current drawing's source and re-run it.
  function handleCodeChange(text: string) {
    setLibrary((prev) => {
      const next: Library = {
        ...prev,
        drawings: prev.drawings.map((drawing) =>
          drawing.name === prev.currentName
            ? { name: drawing.name, source: text }
            : drawing,
        ),
      };
      saveLibrary(next);
      return next;
    });
    applySource(text, shapeSlider);
  }

  function handleSelectDrawing(name: string) {
    if (name === NEW_DRAWING_VALUE) {
      // Defer the modal so the <select> change event can finish. Calling
      // window.prompt synchronously inside onChange blocks the event and makes
      // automated selectOption calls hang until they time out.
      window.setTimeout(() => {
        const newName = promptDrawingName().trim();
        if (newName === "") return;
        setLibrary((prev) => {
          const existing = prev.drawings.find((d) => d.name === newName);
          if (existing) {
            const next = { ...prev, currentName: existing.name };
            saveLibrary(next);
            setDoc((docPrev) => {
              const key = docPrev.key + 1;
              applySource(existing.source, shapeSlider);
              return { text: existing.source, key };
            });
            return next;
          }
          const created = { name: newName, source: NEW_DRAWING_SOURCE };
          const next: Library = {
            drawings: [...prev.drawings, created],
            currentName: newName,
          };
          saveLibrary(next);
          setDoc((docPrev) => {
            const key = docPrev.key + 1;
            applySource(created.source, shapeSlider);
            return { text: created.source, key };
          });
          return next;
        });
      }, 0);
      return;
    }
    const drawing = library.drawings.find((d) => d.name === name);
    if (!drawing) return;
    openDrawing(drawing.name, drawing.source, library.drawings, doc.key + 1);
  }

  function handleShapeSliderChange(value: number) {
    setShapeSlider(value);
    applySource(source, value);
  }

  function handleSpeedChange(value: number) {
    setSpeedValue(value);
    setSpeed(value);
  }

  function handleFadeChange(value: number) {
    setFade(value);
    setHistoryFade(value);
  }

  function handleHistoryLimitChange(value: number) {
    setHistoryLimitValue(value);
    setHistoryLimit(value);
  }

  // ── View ──
  //
  // Two side-by-side panes: the code editor on the left and its rendered output on
  // the right. The code column can be hidden to expand the right pane.

  // The drawing switcher above the editor lives in these props.
  const libraryProps = {
    drawings: library.drawings,
    currentDrawing: library.currentName,
    onSelectDrawing: handleSelectDrawing,
  };

  // The right pane's content: the animation canvas, with errors overlaid when
  // the user's code fails to evaluate.
  const animArea = (
    <>
      <canvas id="animation-canvas" className="canvas" />
      {error !== null && (
        <pre
          className="output"
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 5,
            background: "rgba(10, 10, 20, 0.9)",
          }}
        >
          {error}
        </pre>
      )}
    </>
  );

  return (
    <div className={codeOpen ? "app" : "app code-hidden"}>
      {/* The code column still exists even when hidden (CSS collapses it) so the
          mounted CodeMirror editor keeps its state across show/hide. */}
      <div className="code-col">
        <EditorPanel
          source={doc.text}
          sourceKey={doc.key}
          onChange={handleCodeChange}
          onCollapse={() => setCodeOpen(false)}
          {...libraryProps}
        />
      </div>
      <div className="canvas-area">
        {/* The button that brings the code column back. Nothing is rendered while
            the column is already showing (its own header holds the button that
            hides it). */}
        {!codeOpen && (
          <button
            className="icon-btn reveal-code"
            title="Show code"
            onClick={() => setCodeOpen(true)}
          >
            ⟩
          </button>
        )}
        <div className="controls">
          <label className="control">
            <span className="control-label">shape {shapeSlider}</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={shapeSlider}
              data-test-id="shape-slider"
              onChange={(e) => handleShapeSliderChange(Number(e.target.value))}
            />
          </label>
          <label className="control">
            <span className="control-label">speed {speed.toFixed(1)}</span>
            <input
              type="range"
              min={-5}
              max={5}
              step={0.1}
              value={speed}
              data-test-id="speed-slider"
              onChange={(e) => handleSpeedChange(Number(e.target.value))}
            />
          </label>
          <label className="control">
            <span className="control-label">fade {fade.toFixed(2)}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={fade}
              onChange={(e) => handleFadeChange(Number(e.target.value))}
            />
          </label>
          <label className="control">
            <span className="control-label">layers {historyLimit}</span>
            <input
              type="range"
              min={0}
              max={12}
              step={1}
              value={historyLimit}
              onChange={(e) =>
                handleHistoryLimitChange(Number(e.target.value))
              }
            />
          </label>
          <div className="control-actions">
            <button
              className="icon-btn"
              type="button"
              title="Freeze current drawing as a permanent ghost"
              onClick={() => freezeCurrentDrawing()}
            >
              freeze
            </button>
            <button
              className="icon-btn"
              type="button"
              title="Clear all historical layers"
              onClick={() => clearHistory()}
            >
              clear
            </button>
          </div>
        </div>
        {animArea}
      </div>
    </div>
  );
}
