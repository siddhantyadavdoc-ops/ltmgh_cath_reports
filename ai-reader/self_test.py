"""Makes two made-up films and runs read_films.py on them. No patient data."""
import runpy, shutil, sys, tempfile
from pathlib import Path
import numpy as np
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import generate_uid, ExplicitVRLittleEndian
models = sys.argv[1]; root = Path(tempfile.mkdtemp(prefix="ai-self-test-")); rng = np.random.default_rng(0)
for i, n in enumerate((10, 60)):
    m = FileMetaDataset(); m.MediaStorageSOPClassUID = "1.2.840.10008.5.1.4.1.1.12.1"; m.MediaStorageSOPInstanceUID = generate_uid(); m.TransferSyntaxUID = ExplicitVRLittleEndian
    p = root / "films" / "MADE_UP" / f"S{i}"; p.parent.mkdir(parents=True, exist_ok=True)
    d = FileDataset(str(p), {}, file_meta=m, preamble=b"\0" * 128); d.SOPClassUID = m.MediaStorageSOPClassUID; d.SOPInstanceUID = m.MediaStorageSOPInstanceUID
    d.SeriesInstanceUID = generate_uid(); d.InstanceNumber = i + 1; d.NumberOfFrames = n; d.Rows = d.Columns = 512; d.BitsAllocated = d.BitsStored = 8; d.HighBit = 7
    d.PixelRepresentation = 0; d.SamplesPerPixel = 1; d.PhotometricInterpretation = "MONOCHROME2"; d.PixelData = rng.integers(90, 150, (n, 512, 512), dtype=np.uint8).tobytes()
    d.save_as(p, enforce_file_format=True)
g = runpy.run_path(str(Path(__file__).with_name("read_films.py"))); torch = g["torch"]; torch.set_num_threads(4)
import time
thr = g["thresholds"](g["find"](models, "thresholds.json")); sorter = g["load_sorter"](g["find"](models, "vaso_vision.pt")); enc, mil = g["load_reader"](g["find"](models, "best_model_epoch_11.pt"))
with torch.inference_mode():
    v = g["pixels"](root / "films" / "MADE_UP" / "S1"); t = time.time(); s = g["sort_shoot"](sorter, v); t1 = time.time(); x = g["read_shoot"](enc, v); t2 = time.time(); y = mil(x[None, None])
print(f"OK: {len(thr)} cut-offs, {len(y)} answers. Sorting one shoot {t1 - t:.1f} s, reading one shoot {t2 - t1:.1f} s. Made-up film sorted as '{s['structure']}'.")
shutil.rmtree(root)
