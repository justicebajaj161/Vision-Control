import React, { useState, useEffect, useRef, useCallback } from "react";
import Webcam from "react-webcam";
import axios from "axios";
import "./App.css";

const BACKEND = "";

// Colours for drawing boxes — cycles through these
const BOX_COLORS = [
  "#00ff00", "#ff3333", "#3399ff", "#ff9900",
  "#cc00ff", "#00ffcc", "#ffff00", "#ff6699",
];

function App() {
  // --- refs ---
  const webcamRef = useRef(null);
  const canvasRef = useRef(null);
  const isProcessingRef = useRef(false);   // prevents request pile-up
  const detectionsRef = useRef([]);        // latest detections (no re-render needed)
  const animFrameRef = useRef(null);       // for the draw loop
  const intervalRef = useRef(null);        // for the capture loop

  // --- state (only things that need to trigger a re-render) ---
  const [inputValue, setInputValue] = useState("");
  const [activeClasses, setActiveClasses] = useState([]);
  const [status, setStatus] = useState("Waiting for classes…");
  const [videoReady, setVideoReady] = useState(false);
  const [facingMode, setFacingMode] = useState("user"); // "user" = front, "environment" = back

  const videoConstraints = { width: 1920, height: 1080, facingMode };

  // ---------------------------------------------------------------------------
  // Send classes to backend
  // ---------------------------------------------------------------------------
  const sendClasses = useCallback(async (classes) => {
    try {
      setStatus("Updating classes…");
      await axios.post(`${BACKEND}/set-classes`, { classes });
      setActiveClasses(classes);
      setStatus(`Detecting: ${classes.join(", ")}`);
    } catch (e) {
      setStatus("Error setting classes — is the backend running?");
      console.error(e);
    }
  }, []);

  const handleInputKeyDown = (e) => {
    if (e.key === "Enter") {
      // Split by comma or space, trim, filter empties, dedupe, merge with existing
      const raw = inputValue.split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
      const merged = [...new Set([...activeClasses, ...raw])];
      if (merged.length > activeClasses.length) {
        sendClasses(merged);
        setInputValue("");
      }
    }
  };

  const removeTag = (tag) => {
    const updated = activeClasses.filter((c) => c !== tag);
    if (updated.length === 0) {
      setActiveClasses([]);
      detectionsRef.current = [];
      setStatus("Waiting for classes…");
    } else {
      sendClasses(updated);
    }
  };

  // ---------------------------------------------------------------------------
  // Capture & detect loop  (runs every 150 ms)
  // ---------------------------------------------------------------------------
  const captureAndDetect = useCallback(async () => {
    if (isProcessingRef.current) return;           // skip if previous request still in-flight
    if (!webcamRef.current) return;
    if (activeClasses.length === 0) return;        // nothing to detect yet

    const imageSrc = webcamRef.current.getScreenshot();
    if (!imageSrc) return;

    isProcessingRef.current = true;
    try {
      const { data } = await axios.post(`${BACKEND}/detect`, { frame: imageSrc });
      detectionsRef.current = data.detections;     // update silently — draw loop reads this
    } catch (e) {
      console.error("Detect request failed:", e);
    } finally {
      isProcessingRef.current = false;
    }
  }, [activeClasses]);

  // Start / restart the interval whenever activeClasses changes
  useEffect(() => {
    if (intervalRef.current) clearInterval(intervalRef.current);
    if (activeClasses.length === 0) return;

    intervalRef.current = setInterval(captureAndDetect, 150);
    return () => clearInterval(intervalRef.current);
  }, [captureAndDetect, activeClasses]);

  // ---------------------------------------------------------------------------
  // Draw loop  — runs on every animation frame to keep overlay smooth
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");

    const draw = () => {
      // Match canvas to the actual rendered video size
      const video = webcamRef.current?.video;
      if (video && videoReady) {
        const rect = video.getBoundingClientRect();
        canvas.width = rect.width;
        canvas.height = rect.height;
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const detections = detectionsRef.current;
      detections.forEach((det, i) => {
        const [x1, y1, x2, y2] = det.box;
        const w = canvas.width;
        const h = canvas.height;

        const px1 = x1 * w;
        const py1 = y1 * h;
        const px2 = x2 * w;
        const py2 = y2 * h;

        const color = BOX_COLORS[i % BOX_COLORS.length];

        // --- bounding box ---
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.strokeRect(px1, py1, px2 - px1, py2 - py1);

        // --- label background ---
        const label = `${det.label} ${(det.confidence * 100).toFixed(0)}%`;
        ctx.font = "bold 14px sans-serif";
        const textWidth = ctx.measureText(label).width;
        const labelY = py1 - 6 > 0 ? py1 - 6 : py2 + 18;

        ctx.fillStyle = color;
        ctx.fillRect(px1, labelY - 16, textWidth + 10, 22);

        // --- label text ---
        ctx.fillStyle = "#000";
        ctx.fillText(label, px1 + 5, labelY);
      });

      animFrameRef.current = requestAnimationFrame(draw);
    };

    animFrameRef.current = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animFrameRef.current);
  }, [videoReady]);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <div className="app">
      <h1 className="app-title">Vision Master</h1>

      {/* Glassmorphism control panel */}
      <div className="control-panel">
        <div className="input-row">
          <input
            type="text"
            className="class-input"
            placeholder="Type an object to detect (e.g. dog, phone, cat)"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleInputKeyDown}
          />
          <span className="enter-hint">Enter</span>
        </div>

        {/* Active class tags */}
        {activeClasses.length > 0 && (
          <div className="tags">
            {activeClasses.map((c, i) => (
              <span
                key={c}
                className="tag"
                style={{
                  borderColor: BOX_COLORS[i % BOX_COLORS.length],
                  boxShadow: `0 0 10px ${BOX_COLORS[i % BOX_COLORS.length]}44`,
                }}
              >
                {c}
                <button className="tag-remove" onClick={() => removeTag(c)}>&times;</button>
              </span>
            ))}
          </div>
        )}

        {/* Status line */}
        <div className={`status ${activeClasses.length > 0 ? "active" : ""}`}>{status}</div>
      </div>

      {/* Video + canvas overlay */}
      <div className="video-wrapper">
        <div className="video-container">
          <Webcam
            audio={false}
            ref={webcamRef}
            screenshotFormat="image/jpeg"
            videoConstraints={videoConstraints}
            className="webcam"
            onUserMediaError={() => setStatus("Camera access denied.")}
            onUserMedia={() => setVideoReady(true)}
          />
          <canvas ref={canvasRef} className="overlay-canvas" />
        </div>

        {/* Camera flip button */}
        <button
          className="camera-flip-btn"
          onClick={() => setFacingMode((prev) => (prev === "user" ? "environment" : "user"))}
          title="Flip camera"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M23 4v6h-6" />
            <path d="M1 20v-6h6" />
            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
          </svg>
        </button>
      </div>
    </div>
  );
}

export default App;
