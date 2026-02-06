import base64
import numpy as np
import cv2
import torch
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from ultralytics import YOLO

# ---------------------------------------------------------------------------
# App & CORS
# ---------------------------------------------------------------------------
app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

# ---------------------------------------------------------------------------
# Model initialisation
# ---------------------------------------------------------------------------
print("Loading YOLO-World model (yolov8l-world.pt)...")
model = YOLO("yolov8l-world.pt")

# Cross-platform device: CUDA (Windows NVIDIA) > MPS (Apple Silicon) > CPU
if torch.cuda.is_available():
    model.to("cuda")
    print("Device: CUDA (NVIDIA GPU)")
elif hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
    model.to("mps")
    print("Device: MPS (Apple Silicon GPU)")
else:
    print("Device: CPU")

DEFAULT_CLASSES = ["person", "phone", "pencil", "dog", "cat", "book", "helmet"]
model.set_classes(DEFAULT_CLASSES)
print(f"Default classes set: {DEFAULT_CLASSES}")

# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------
class SetClassesRequest(BaseModel):
    classes: list[str]

class DetectRequest(BaseModel):
    frame: str  # base64-encoded JPEG

class Detection(BaseModel):
    label: str
    confidence: float
    box: list[float]  # [x1, y1, x2, y2] normalised 0-1

class DetectResponse(BaseModel):
    detections: list[Detection]

# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@app.post("/set-classes")
async def set_classes(body: SetClassesRequest):
    """Update the classes YOLO-World should detect."""
    classes = [c.strip().lower() for c in body.classes if c.strip()]
    if not classes:
        raise HTTPException(status_code=400, detail="At least one class is required.")
    model.set_classes(classes)
    print(f"Classes updated to: {classes}")
    return {"status": "ok", "classes": classes}


@app.post("/detect", response_model=DetectResponse)
async def detect(body: DetectRequest):
    """Receive a base64 JPEG frame, run YOLO inference, return bounding boxes."""
    try:
        raw = body.frame
        if "," in raw:
            raw = raw.split(",", 1)[1]
        img_bytes = base64.b64decode(raw)
        img_array = np.frombuffer(img_bytes, dtype=np.uint8)
        frame = cv2.imdecode(img_array, cv2.IMREAD_COLOR)
        if frame is None:
            raise ValueError("cv2.imdecode returned None")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Bad image: {e}")

    results = model.predict(source=frame, conf=0.3, verbose=False)

    detections: list[Detection] = []
    boxes = results[0].boxes
    for i in range(len(boxes)):
        label = results[0].names[int(boxes.cls[i].item())]
        confidence = round(float(boxes.conf[i].item()), 3)
        x1, y1, x2, y2 = boxes.xyxyn[i].tolist()
        detections.append(
            Detection(
                label=label,
                confidence=confidence,
                box=[round(v, 4) for v in [x1, y1, x2, y2]],
            )
        )

    return DetectResponse(detections=detections)


# ---------------------------------------------------------------------------
# Health check
# ---------------------------------------------------------------------------
@app.get("/health")
async def health():
    return {"status": "ok"}
