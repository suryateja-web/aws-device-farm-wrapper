import express from "express";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();

const PORT = Number(process.env.PORT || 4200);
const RESULTS_ROOT = path.resolve(
  process.env.RESULTS_ROOT || path.join(__dirname, "../../devicefarm-results"),
);

function exists(filePath) {
  try {
    fs.accessSync(filePath);
    return true;
  } catch {
    return false;
  }
}

function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function walkFiles(root, predicate, limit = 400) {
  const matches = [];
  const stack = [root];

  while (stack.length && matches.length < limit) {
    const current = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (predicate(fullPath, entry.name)) {
        matches.push(fullPath);
      }
    }
  }

  return matches.sort();
}

function safeRunPath(runName) {
  if (!/^[A-Za-z0-9._-]+$/.test(runName)) return null;
  const runPath = path.resolve(RESULTS_ROOT, runName);
  if (!runPath.startsWith(`${RESULTS_ROOT}${path.sep}`)) return null;
  if (!exists(runPath) || !fs.statSync(runPath).isDirectory()) return null;
  return runPath;
}

function safeAssetPath(runPath, relativePath) {
  const assetPath = path.resolve(runPath, relativePath || "");
  if (assetPath !== runPath && !assetPath.startsWith(`${runPath}${path.sep}`)) {
    return null;
  }
  return assetPath;
}

function rel(runPath, filePath) {
  return path.relative(runPath, filePath).split(path.sep).join("/");
}

function fileUrl(runName, relativePath) {
  return `/api/runs/${encodeURIComponent(runName)}/assets/${relativePath
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
}

function parseOcrCropName(name) {
  const match = /^([0-9]+)_(.+)_(before|after)\.(jpe?g|png)$/i.exec(name);
  if (!match) {
    return {
      frameBaseName: "",
      label: "",
      stage: "",
    };
  }

  return {
    frameBaseName: match[1],
    label: match[2],
    stage: match[3].toLowerCase(),
  };
}

function findOcrDetection(frames, cropInfo) {
  if (!cropInfo.frameBaseName || !cropInfo.label) return null;

  const frame = frames.find((item) =>
    path.basename(item.name, path.extname(item.name)) === cropInfo.frameBaseName,
  );
  const detection = frame?.detections?.find(
    (item) => item.category?.label === cropInfo.label && item.ocrText,
  );

  return detection
    ? {
        frameName: frame.name,
        label: detection.category?.label || cropInfo.label,
        confidence: detection.category?.confidence ?? null,
        text: detection.ocrText || "",
        blocks: detection.ocrBlocks || [],
        boundingBox: detection.boundingBox || null,
      }
    : {
        frameName: frame?.name || "",
        label: cropInfo.label,
        confidence: null,
        text: "",
        blocks: [],
        boundingBox: null,
      };
}

function listRunNames() {
  if (!exists(RESULTS_ROOT)) return [];
  return fs
    .readdirSync(RESULTS_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const runPath = path.join(RESULTS_ROOT, entry.name);
      const stat = fs.statSync(runPath);
      return { name: entry.name, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function extractDebugZipIfNeeded(runPath) {
  const existing = walkFiles(runPath, (_filePath, name) => name === "detection.json", 4);
  if (existing.length) return;

  const zip = walkFiles(
    runPath,
    (_filePath, name) => /passport_debug\.zip$/i.test(name),
    1,
  )[0];
  if (!zip) return;

  try {
    execFileSync("unzip", ["-q", "-o", zip, "-d", path.dirname(zip)]);
  } catch {
    // The UI will surface missing JSON instead of failing the whole run list.
  }
}

function findDebugDir(runPath) {
  extractDebugZipIfNeeded(runPath);
  const detectionJson = walkFiles(
    runPath,
    (_filePath, name) => name === "detection.json",
    1,
  )[0];
  return detectionJson ? path.dirname(detectionJson) : null;
}

function summarizeRun(runName) {
  const runPath = safeRunPath(runName);
  if (!runPath) return null;

  const jobs = readJson(path.join(runPath, "jobs.json"), { jobs: [] });
  const job = jobs.jobs?.[0] || {};
  const debugDir = findDebugDir(runPath);
  const detectionJson = debugDir ? path.join(debugDir, "detection.json") : null;
  const detections = detectionJson ? readJson(detectionJson, []) : [];
  const totalDetections = Array.isArray(detections)
    ? detections.reduce((total, item) => total + (item.detections?.length || 0), 0)
    : 0;

  return {
    name: runName,
    result: job.result || "UNKNOWN",
    status: job.status || "UNKNOWN",
    device: job.device?.name || "",
    started: job.started || "",
    stopped: job.stopped || "",
    hasDebugBundle: Boolean(debugDir),
    frameCount: debugDir
      ? walkFiles(path.join(debugDir, "captured_frames"), (_filePath, name) =>
          /\.(jpe?g|png)$/i.test(name),
        ).length
      : 0,
    detectionFrameCount: Array.isArray(detections) ? detections.length : 0,
    totalDetections,
  };
}

function loadRun(runName) {
  const runPath = safeRunPath(runName);
  if (!runPath) return null;

  const debugDir = findDebugDir(runPath);
  const jobs = readJson(path.join(runPath, "jobs.json"), { jobs: [] });
  const artifacts = readJson(path.join(runPath, "artifacts.json"), {
    artifacts: [],
  });
  const detectionResults = debugDir
    ? readJson(path.join(debugDir, "detection.json"), [])
    : [];
  const metadata = debugDir ? readJson(path.join(debugDir, "metadata.json"), {}) : {};
  const debugLogsPath = debugDir ? path.join(debugDir, "passport_debug_logs.txt") : "";
  const debugLogs = exists(debugLogsPath)
    ? fs.readFileSync(debugLogsPath, "utf8")
    : "";

  const resultByFrame = new Map();
  for (const item of Array.isArray(detectionResults) ? detectionResults : []) {
    if (!item.fileName) continue;
    resultByFrame.set(path.basename(item.fileName), item);
  }

  const capturedRoot = debugDir ? path.join(debugDir, "captured_frames") : "";
  const frameFiles = capturedRoot
    ? walkFiles(capturedRoot, (_filePath, name) => /\.(jpe?g|png)$/i.test(name))
    : [];
  const detectionOnlyFrames = Array.from(resultByFrame.keys()).filter(
    (name) => !frameFiles.some((filePath) => path.basename(filePath) === name),
  );

  const frames = [
    ...frameFiles.map((filePath) => {
      const name = path.basename(filePath);
      const item = resultByFrame.get(name);
      const relativePath = rel(runPath, filePath);
      return {
        name,
        url: fileUrl(runName, relativePath),
        path: relativePath,
        detections: item?.detections || [],
        fileName: item?.fileName || "",
      };
    }),
    ...detectionOnlyFrames.map((name) => {
      const item = resultByFrame.get(name);
      return {
        name,
        url: "",
        path: "",
        detections: item?.detections || [],
        fileName: item?.fileName || "",
      };
    }),
  ].sort((a, b) => a.name.localeCompare(b.name));

  const ocrCrops = debugDir
    ? walkFiles(path.join(debugDir, "ocr_debug_crops"), (_filePath, name) =>
        /\.(jpe?g|png)$/i.test(name),
      ).map((filePath) => {
        const name = path.basename(filePath);
        const cropInfo = parseOcrCropName(name);
        return {
          name,
          path: rel(runPath, filePath),
          url: fileUrl(runName, rel(runPath, filePath)),
          ...cropInfo,
          detection: findOcrDetection(frames, cropInfo),
        };
      })
    : [];

  const labels = new Map();
  for (const frame of frames) {
    for (const detection of frame.detections) {
      const label = detection.category?.label || "Unknown";
      labels.set(label, (labels.get(label) || 0) + 1);
    }
  }

  return {
    summary: summarizeRun(runName),
    metadata,
    frames,
    ocrCrops,
    labels: Array.from(labels, ([label, count]) => ({ label, count })).sort(
      (a, b) => b.count - a.count || a.label.localeCompare(b.label),
    ),
    jobs: jobs.jobs || [],
    artifacts: artifacts.artifacts || [],
    debugLogs,
    detectionJsonPath: debugDir ? rel(runPath, path.join(debugDir, "detection.json")) : "",
  };
}

app.use(express.json());

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, resultsRoot: RESULTS_ROOT });
});

app.get("/favicon.ico", (_req, res) => {
  res.status(204).end();
});

app.get("/api/runs", (_req, res) => {
  res.json({
    resultsRoot: RESULTS_ROOT,
    runs: listRunNames()
      .map((item) => summarizeRun(item.name))
      .filter(Boolean),
  });
});

app.get("/api/runs/:runName", (req, res) => {
  const run = loadRun(req.params.runName);
  if (!run) {
    res.status(404).json({ error: "Run not found" });
    return;
  }
  res.json(run);
});

app.get("/api/runs/:runName/assets/*", (req, res) => {
  const runPath = safeRunPath(req.params.runName);
  if (!runPath) {
    res.status(404).json({ error: "Run not found" });
    return;
  }

  const assetPath = safeAssetPath(runPath, req.params[0]);
  if (!assetPath || !exists(assetPath) || !fs.statSync(assetPath).isFile()) {
    res.status(404).json({ error: "Asset not found" });
    return;
  }

  res.set("Cache-Control", "public, max-age=3600");
  res.sendFile(assetPath);
});

const distPath = path.resolve(__dirname, "../dist");
if (exists(distPath)) {
  app.use(express.static(distPath));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(distPath, "index.html"));
  });
}

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Device Farm visualizer API on http://0.0.0.0:${PORT}`);
  console.log(`Reading results from ${RESULTS_ROOT}`);
});
