"""Reads angiogram films with DeepCORO-CLIP on an ordinary processor. Research only, not for patient care.
Films are only read. Nothing is sent anywhere.
  python read_films.py --films D:/LTMGH-AI/films --models D:/LTMGH-AI/models --out D:/LTMGH-AI/results
One folder per case inside --films. A case already in results is skipped, so it can be stopped and started again."""
import argparse, csv, json, os, sys, time, traceback
from pathlib import Path
here = Path(__file__).resolve().parent
sys.path.insert(0, str(here / "authors"))
import numpy as np, pydicom, torch, torch.nn as nn, torch.nn.functional as F
import torchvision.transforms.functional as TF
from models.video_encoder import VideoEncoder
from models.multi_instance_linear_probing import MultiInstanceLinearProbing

STRUCT = ["Left Coronary", "Right Coronary", "Other", "Graft", "Catheter", "Femoral", "LV", "TAVR", "Aorta", "Radial", "TEE probe", "Pigtail"]
SEG = "prox_rca mid_rca dist_rca pda posterolateral left_main prox_lad mid_lad dist_lad D1 D2 prox_lcx mid_lcx dist_lcx om1 om2 bx lvp".split()
MAX_SHOOTS = 10

def find(root, name):
    hit = sorted(Path(root).rglob(name))
    if not hit: sys.exit(f"Model file missing: {name} under {root}")
    return hit[0]

class Head(nn.Module):
    def __init__(s, n):
        super().__init__(); s.fc1 = nn.Conv3d(192, 2048, 1); s.regress = nn.Linear(2048, n)
    def forward(s, x): return s.regress(F.relu(s.fc1(x)).mean([2, 3, 4]))

class Heads(nn.Module):
    def __init__(s):
        super().__init__()
        s.heads = nn.ModuleDict({k: nn.Sequential(Head(n)) for k, n in dict(contrast_agent=1, main_structure=12, stent_presence=1, dominance=1).items()})
    def forward(s, x): return {k: h(x) for k, h in s.heads.items()}

def load_sorter(path):
    if not hasattr(torch.jit, "script"): torch.jit.script = lambda f, *a, **k: f   # gone from new PyTorch; only the import needs it
    from pytorchvideo.models.x3d import create_x3d
    m = create_x3d(input_clip_length=16, input_crop_size=224, depth_factor=2.2)
    m.blocks[-1] = Heads()
    sd = torch.load(path, map_location="cpu", weights_only=True)["model_state_dict"]
    m.load_state_dict({k.removeprefix("module."): v for k, v in sd.items()}, strict=True)
    return m.eval()

def load_reader(path):
    sd = {k.replace("module.", ""): v for k, v in torch.load(path, map_location="cpu", weights_only=True)["linear_probing"].items()}
    enc = VideoEncoder(backbone="mvit", num_frames=16, pretrained=False, num_heads=16, aggregator_depth=1, aggregate_videos_tokens=False)
    heads = {k.split(".")[2]: 1 for k in sd if k.startswith("mil_model.heads.") and k.endswith("weight")}
    mil = MultiInstanceLinearProbing(embedding_dim=512, head_structure=heads, pooling_mode="attention+cls_token", attention_hidden=256)
    enc.load_state_dict({k[14:]: v for k, v in sd.items() if k.startswith("video_encoder.")}, strict=True)
    mil.load_state_dict({k[10:]: v for k, v in sd.items() if k.startswith("mil_model.")}, strict=True)
    return enc.eval(), mil.eval()

def header(p):
    try: d = pydicom.dcmread(p, stop_before_pixels=True)
    except Exception: return None
    if int(getattr(d, "NumberOfFrames", 1) or 1) < 2: return None
    g = lambda k: str(getattr(d, k, "") or "")
    return dict(path=p, frames=int(d.NumberOfFrames), rows=int(d.Rows), fps=g("CineRate") or g("RecommendedDisplayFrameRate"),
                when=g("SeriesDate") + g("AcquisitionTime") + g("ContentTime") + g("SeriesTime"), num=int(g("InstanceNumber") or 0),
                key=(g("SeriesInstanceUID"), g("InstanceNumber")), a1=g("PositionerPrimaryAngle"), a2=g("PositionerSecondaryAngle"))

def pixels(p):
    d = pydicom.dcmread(p); v = d.pixel_array
    if v.ndim == 4: v = v.mean(-1)
    if v.ndim != 3: raise ValueError(f"unexpected picture shape {v.shape}")
    v = v.astype(np.float32); bits = int(d.BitsStored)
    if d.PhotometricInterpretation == "MONOCHROME1": v = (2 ** bits - 1) - v
    if bits > 8: v = v / (2 ** bits - 1) * 255
    return torch.from_numpy(v)

def clip(v, size, mean, std):           # [T,H,W] -> [T,1,size,size], as the authors resize and normalise
    return (TF.resize(v.unsqueeze(1), [size, size], antialias=True) - mean) / std

def sort_shoot(m, v):
    need = 144                          # 72 pictures, every second one; short shoots are filled with zeros
    if len(v) > need: s = (len(v) - need) // 2; v = v[s:s + need]   # the authors take a random part; the middle keeps it repeatable
    x = clip(v[::2], 256, 112.24039459228516, 39.012229919433594)
    x = torch.cat([x, torch.zeros(72 - len(x), 1, 256, 256)]) if len(x) < 72 else x
    o = m(x.permute(1, 0, 2, 3).expand(3, -1, -1, -1).unsqueeze(0))
    k = int(o["main_structure"].argmax())
    return dict(structure=STRUCT[k], contrast=float(o["contrast_agent"].sigmoid()), stent=float(o["stent_presence"].sigmoid()), left_dominant=float(o["dominance"].sigmoid()))

def read_shoot(enc, v):
    if len(v) < 16: v = torch.cat([v, v[-1:].repeat(16 - len(v), 1, 1)])
    v = v[torch.linspace(0, len(v) - 1, 16).long()]
    x = clip(v, 224, 122.09012603759766, 28.790834426879883)
    # the authors' loader hands over [batch, videos, frames, height, width, channels]
    return enc(x.permute(0, 2, 3, 1).expand(-1, -1, -1, 3)[None, None])[0]

def do_case(folder, sorter, enc, mil, thr, out, keep_stents=False):
    t0 = time.time(); best = {}
    for p in sorted(x for x in folder.rglob("*") if x.is_file()):
        h = header(p)
        if h and (h["key"] not in best or h["rows"] > best[h["key"]]["rows"]): best[h["key"]] = h   # same shoot at 1024 and 512: one copy
    shoots = sorted(best.values(), key=lambda h: (h["when"], h["num"])); feats, seen = [], set()
    for h in shoots:
        try: v = pixels(h["path"]); h.update(sort_shoot(sorter, v))
        except Exception as e: h["used"] = f"could not be read: {e}"[:200]; continue
        side, pci = h["structure"], h["stent"] > 0.5 and not keep_stents
        if pci: seen.add(side)
        if side not in STRUCT[:2]: h["used"] = "no: " + side
        elif pci or side in seen: h["used"] = "no: stenting shoot or after it"
        elif h["contrast"] <= 0.5: h["used"] = "no: no contrast"
        elif len(feats) >= MAX_SHOOTS: h["used"] = "no: over 10 shoots"
        else: feats.append(read_shoot(enc, v)); h["used"] = "yes"
    rec = dict(case=folder.name, shoots=[{k: str(v) if k == "path" else v for k, v in h.items() if k != "key"} for h in shoots], used=len(feats))
    if feats:
        x = torch.stack(feats); pred = {k: float(v) for k, v in mil(x[None]).items()}
        rec["values"] = {k: round(v if k.endswith("_stenosis") else 1 / (1 + np.exp(-v)), 5) for k, v in pred.items()}
        rec["flagged"] = [k for k, v in rec["values"].items() if k in thr and v > thr[k]]
        cor = [h for h in shoots if h["used"] == "yes" and h["structure"] == "Right Coronary"] or [h for h in shoots if h["used"] == "yes"]
        rec["left_dominant"] = round(float(np.mean([h["left_dominant"] for h in cor])), 3)
        tmp = out / "features" / (folder.name + ".tmp.npy"); np.save(tmp, x.half().numpy()); os.replace(tmp, out / "features" / (folder.name + ".npy"))
    rec["seconds"] = round(time.time() - t0, 1)
    if not shoots: return rec            # nothing there yet: look again next time
    tmp = out / "cases" / (folder.name + ".tmp"); tmp.write_text(json.dumps(rec, indent=1), encoding="utf-8"); os.replace(tmp, out / "cases" / (folder.name + ".json"))
    return rec

def table(out):
    recs = [json.loads(p.read_text(encoding="utf-8")) for p in sorted((out / "cases").glob("*.json"))]
    with open(out / "results.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f); w.writerow(["Case", "Shoots", "Used", "Seconds", "Left dominant (0-1)"] + [f"{s} {x}" for s in SEG for x in ("%", "significant")] + ["All findings above the cut-off"])
        for r in recs:
            v = r.get("values", {}); row = [r["case"], len(r["shoots"]), r["used"], r["seconds"], r.get("left_dominant", "")]
            for s in SEG: row += [round(v[s + "_stenosis"]) if v else "", ("yes" if s + "_stenosis_binary" in r["flagged"] else "no") if v else ""]
            w.writerow(row + [", ".join(r.get("flagged", []))])
    keys = sorted({k for r in recs for k in r.get("values", {})})
    with open(out / "all figures.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f); w.writerow(["Case"] + keys)
        for r in recs: w.writerow([r["case"]] + [r.get("values", {}).get(k, "") for k in keys])

def thresholds(path):
    out = {}
    def walk(d, name=""):
        if isinstance(d, dict):
            if isinstance(d.get("threshold"), (int, float)) and d.get("derived", True) is not False: out[name] = float(d["threshold"])
            for k, v in d.items(): walk(v, k)
        elif isinstance(d, (int, float)) and not isinstance(d, bool) and name.split("_")[-1] in ("binary", "cto", "thrombus"): out[name] = float(d)
    walk(json.loads(Path(path).read_text(encoding="utf-8"))); return {k.removesuffix("_pred"): v for k, v in out.items() if v != 0.5}

if __name__ == "__main__":
    a = argparse.ArgumentParser(); a.add_argument("--films", required=True); a.add_argument("--models", required=True); a.add_argument("--out", required=True)
    a.add_argument("--limit", type=int, default=0); a.add_argument("--threads", type=int, default=4); a.add_argument("--keep-stents", action="store_true", help="for CAG-only folders: use shoots that show a stent, and later ones"); a = a.parse_args()
    torch.set_num_threads(a.threads); out = Path(a.out); [(out / d).mkdir(parents=True, exist_ok=True) for d in ("cases", "features")]
    thr = thresholds(find(a.models, "thresholds.json")); sorter = load_sorter(find(a.models, "vaso_vision.pt")); enc, mil = load_reader(find(a.models, "best_model_epoch_11.pt"))
    print(f"Models loaded, {len(thr)} cut-offs.", flush=True)
    todo = [d for d in sorted(Path(a.films).iterdir()) if d.is_dir() and not (out / "cases" / (d.name + ".json")).exists()]
    todo = todo[:a.limit] if a.limit else todo; failed = 0
    with torch.inference_mode():
        for i, d in enumerate(todo, 1):
            try: r = do_case(d, sorter, enc, mil, thr, out, a.keep_stents); print(f"{i}/{len(todo)}  {r['used']} of {len(r['shoots'])} shoots used, {r['seconds']} s", flush=True)
            except Exception: failed += 1; print(f"{i}/{len(todo)}  FAILED", flush=True); (out / "errors.txt").open("a", encoding="utf-8").write(d.name + "\n" + traceback.format_exc() + "\n")
    table(out); print(f"Done. {len(todo) - failed} cases read, {failed} failed. Table: {out / 'results.csv'}")
