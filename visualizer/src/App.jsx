import React, { useEffect, useMemo, useState } from "react";

const API =
  import.meta.env.VITE_API_BASE ||
  (window.location.port === "5173"
    ? `${window.location.protocol}//${window.location.hostname}:4200`
    : window.location.origin);
const MODEL_SPACE_SIZE = 640;

async function fetchJson(path) {
  const response = await fetch(`${API}${path}`);
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`);
  }
  return response.json();
}

function number(value) {
  return new Intl.NumberFormat("en-US").format(value || 0);
}

function pct(value) {
  return `${Math.round((value || 0) * 100)}%`;
}

function colorFor(label) {
  let hash = 0;
  for (const char of label || "Unknown") {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  const colors = [
    "#e23b3b",
    "#0077c8",
    "#0f8b4c",
    "#b36b00",
    "#7a43b6",
    "#008c95",
    "#c2185b",
    "#5f7f00",
  ];
  return colors[hash % colors.length];
}

function mapModelBoxToImage(box, imageSize) {
  const imageWidth = imageSize.width || MODEL_SPACE_SIZE;
  const imageHeight = imageSize.height || MODEL_SPACE_SIZE;
  const left = ((box.left || 0) / MODEL_SPACE_SIZE) * imageWidth;
  const top = ((box.top || 0) / MODEL_SPACE_SIZE) * imageHeight;
  const right = ((box.right || 0) / MODEL_SPACE_SIZE) * imageWidth;
  const bottom = ((box.bottom || 0) / MODEL_SPACE_SIZE) * imageHeight;

  return {
    x: Math.max(0, Math.min(imageWidth, left)),
    y: Math.max(0, Math.min(imageHeight, top)),
    right: Math.max(0, Math.min(imageWidth, right)),
    bottom: Math.max(0, Math.min(imageHeight, bottom)),
  };
}

function boxText(box) {
  if (!box) return "-";
  return `${box.left}, ${box.top}, ${box.right}, ${box.bottom}`;
}

function DetectionOverlay({ frame, threshold, showLabels, showOcr }) {
  const [size, setSize] = useState({ width: 640, height: 640 });
  const detections = useMemo(
    () =>
      (frame?.detections || []).filter(
        (detection) => (detection.category?.confidence || 0) >= threshold,
      ),
    [frame, threshold],
  );

  if (!frame?.url) {
    return <div className="empty">No captured image for this detection result.</div>;
  }

  return (
    <div className="stage">
      <img
        className="stage-image"
        src={`${API}${frame.url}`}
        alt={frame.name}
        onLoad={(event) => {
          setSize({
            width: event.currentTarget.naturalWidth || 640,
            height: event.currentTarget.naturalHeight || 640,
          });
        }}
      />
      <svg
        className="overlay"
        viewBox={`0 0 ${size.width} ${size.height}`}
        preserveAspectRatio="none"
      >
        {detections.map((detection, index) => {
          const box = mapModelBoxToImage(detection.boundingBox || {}, size);
          const label = detection.category?.label || "Unknown";
          const confidence = detection.category?.confidence || 0;
          const color = colorFor(label);
          const x = box.x;
          const y = box.y;
          const width = Math.max(1, box.right - x);
          const height = Math.max(1, box.bottom - y);
          const text = `${label} ${pct(confidence)}${
            showOcr && detection.ocrText ? ` "${detection.ocrText}"` : ""
          }`;

          return (
            <g key={`${label}-${index}`}>
              <rect
                x={x}
                y={y}
                width={width}
                height={height}
                fill="transparent"
                stroke={color}
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
              {showLabels ? (
                <>
                  <rect
                    x={x}
                    y={Math.max(0, y - 18)}
                    width={Math.min(size.width - x, Math.max(92, text.length * 6))}
                    height="18"
                    fill={color}
                    opacity="0.92"
                  />
                  <text
                    x={x + 4}
                    y={Math.max(13, y - 5)}
                    fill="#fff"
                    fontSize="12"
                    fontFamily="Arial, Helvetica, sans-serif"
                  >
                    {text}
                  </text>
                </>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function App() {
  const [runs, setRuns] = useState([]);
  const [resultsRoot, setResultsRoot] = useState("");
  const [selectedRunName, setSelectedRunName] = useState("");
  const [run, setRun] = useState(null);
  const [selectedFrameName, setSelectedFrameName] = useState("");
  const [query, setQuery] = useState("");
  const [threshold, setThreshold] = useState(0);
  const [showLabels, setShowLabels] = useState(true);
  const [showOcr, setShowOcr] = useState(true);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState("");

  useEffect(() => {
    let live = true;
    setLoading("runs");
    fetchJson("/api/runs")
      .then((data) => {
        if (!live) return;
        setRuns(data.runs || []);
        setResultsRoot(data.resultsRoot || "");
        if (!selectedRunName && data.runs?.length) {
          setSelectedRunName(data.runs[0].name);
        }
      })
      .catch((err) => {
        if (live) setError(err.message);
      })
      .finally(() => {
        if (live) setLoading("");
      });
    return () => {
      live = false;
    };
  }, [selectedRunName]);

  useEffect(() => {
    if (!selectedRunName) return;
    let live = true;
    setLoading("run");
    fetchJson(`/api/runs/${encodeURIComponent(selectedRunName)}`)
      .then((data) => {
        if (!live) return;
        setRun(data);
        const firstDetectedFrame =
          data.frames?.find((frame) => frame.detections?.length)?.name ||
          data.frames?.[0]?.name ||
          "";
        setSelectedFrameName(firstDetectedFrame);
      })
      .catch((err) => {
        if (live) setError(err.message);
      })
      .finally(() => {
        if (live) setLoading("");
      });
    return () => {
      live = false;
    };
  }, [selectedRunName]);

  const filteredRuns = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return runs;
    return runs.filter((item) =>
      [item.name, item.result, item.device].join(" ").toLowerCase().includes(q),
    );
  }, [runs, query]);

  const selectedFrame = useMemo(
    () => run?.frames?.find((frame) => frame.name === selectedFrameName),
    [run, selectedFrameName],
  );

  const visibleDetections = useMemo(
    () =>
      (selectedFrame?.detections || []).filter(
        (detection) => (detection.category?.confidence || 0) >= threshold,
      ),
    [selectedFrame, threshold],
  );

  return (
    <main>
      <header className="topbar">
        <div>
          <h1>Device Farm Visualizer</h1>
          <p>{resultsRoot || "Loading results root"}</p>
        </div>
        <div className="meta">
          <span>{number(runs.length)} runs</span>
          <span>{loading ? `Loading ${loading}` : "Ready"}</span>
        </div>
      </header>

      {error ? <div className="error">{error}</div> : null}

      <section className="filters">
        <label>
          Search runs
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="run, result, device"
          />
        </label>
        <label>
          Confidence
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={threshold}
            onChange={(event) => setThreshold(Number(event.target.value))}
          />
        </label>
        <div className="toggles">
          <label>
            <input
              type="checkbox"
              checked={showLabels}
              onChange={(event) => setShowLabels(event.target.checked)}
            />
            labels
          </label>
          <label>
            <input
              type="checkbox"
              checked={showOcr}
              onChange={(event) => setShowOcr(event.target.checked)}
            />
            OCR
          </label>
          <span>{pct(threshold)}</span>
        </div>
      </section>

      <div className="layout">
        <aside className="runs">
          <div className="section-title">
            <h2>Runs</h2>
            <span>{number(filteredRuns.length)}</span>
          </div>
          <div className="run-list">
            {filteredRuns.map((item) => (
              <button
                className={item.name === selectedRunName ? "run active" : "run"}
                key={item.name}
                onClick={() => setSelectedRunName(item.name)}
              >
                <span>{item.name}</span>
                <small>
                  {item.result} · {item.device || "device"} ·{" "}
                  {number(item.totalDetections)} dets
                </small>
              </button>
            ))}
          </div>
        </aside>

        <section className="workspace">
          {run ? (
            <>
              <div className="section-title">
                <h2>{run.summary.name}</h2>
                <span>
                  {run.summary.status} / {run.summary.result}
                </span>
              </div>

              <div className="facts">
                <div>
                  <strong>{run.summary.device || "-"}</strong>
                  <span>device</span>
                </div>
                <div>
                  <strong>{number(run.summary.frameCount)}</strong>
                  <span>frames</span>
                </div>
                <div>
                  <strong>{number(run.summary.totalDetections)}</strong>
                  <span>detections</span>
                </div>
                <div>
                  <strong>{number(run.ocrCrops.length)}</strong>
                  <span>OCR crops</span>
                </div>
              </div>

              <div className="viewer-grid">
                <div>
                  <DetectionOverlay
                    frame={selectedFrame}
                    threshold={threshold}
                    showLabels={showLabels}
                    showOcr={showOcr}
                  />
                  <div className="path-line">
                    {selectedFrame?.path || selectedFrame?.fileName || "No frame selected"}
                  </div>
                </div>

                <div className="side-panel">
                  <h3>Detections</h3>
                  <div className="detection-list">
                    {visibleDetections.map((detection, index) => {
                      const label = detection.category?.label || "Unknown";
                      return (
                        <div className="detection" key={`${label}-${index}`}>
                          <b style={{ borderColor: colorFor(label) }}>{label}</b>
                          <span>{pct(detection.category?.confidence || 0)}</span>
                          {detection.ocrText ? <em>{detection.ocrText}</em> : null}
                        </div>
                      );
                    })}
                    {!visibleDetections.length ? (
                      <div className="empty">No detections at this threshold.</div>
                    ) : null}
                  </div>

                  <h3>Labels</h3>
                  <div className="labels">
                    {run.labels.map((item) => (
                      <span key={item.label}>
                        {item.label} <b>{item.count}</b>
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="frames-head">
                <h3>Frames</h3>
                <span>{number(run.frames.length)}</span>
              </div>
              <div className="frame-grid">
                {run.frames.map((frame) => (
                  <button
                    className={
                      frame.name === selectedFrameName ? "frame active" : "frame"
                    }
                    key={frame.name}
                    onClick={() => setSelectedFrameName(frame.name)}
                  >
                    {frame.url ? <img src={`${API}${frame.url}`} alt={frame.name} /> : null}
                    <span>{frame.name}</span>
                    <small>{number(frame.detections.length)} detections</small>
                  </button>
                ))}
              </div>

              {run.ocrCrops.length ? (
                <>
                  <div className="frames-head">
                    <h3>OCR Crops</h3>
                    <span>{number(run.ocrCrops.length)}</span>
                  </div>
                  <div className="crop-grid">
                    {run.ocrCrops.map((crop) => (
                      <figure
                        className="crop-card"
                        key={crop.path}
                        onClick={() => {
                          if (crop.detection?.frameName) {
                            setSelectedFrameName(crop.detection.frameName);
                          }
                        }}
                      >
                        <div className="crop-image-wrap">
                          <img src={`${API}${crop.url}`} alt={crop.name} />
                          <span className="crop-stage">{crop.stage || "crop"}</span>
                        </div>
                        <figcaption>
                          <strong>{crop.detection?.label || crop.label || crop.name}</strong>
                          <span>{crop.name}</span>
                        </figcaption>
                        <div className="ocr-output">
                          <div>
                            <b>OCR</b>
                            <span>{crop.detection?.text || "No OCR text"}</span>
                          </div>
                          <div>
                            <b>Box</b>
                            <span>{boxText(crop.detection?.boundingBox)}</span>
                          </div>
                          <div>
                            <b>Blocks</b>
                            <span>{number(crop.detection?.blocks?.length || 0)}</span>
                          </div>
                        </div>
                      </figure>
                    ))}
                  </div>
                </>
              ) : null}

              <details>
                <summary>Debug logs</summary>
                <pre>{run.debugLogs || "No passport debug log found."}</pre>
              </details>

              <details>
                <summary>Detection JSON path</summary>
                <pre>{run.detectionJsonPath || "No detection.json found."}</pre>
              </details>
            </>
          ) : (
            <div className="empty">No Device Farm run selected.</div>
          )}
        </section>
      </div>
    </main>
  );
}

export default App;
