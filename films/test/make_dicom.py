"""Made-up films for the tests: moving bars, no patient. python3 make_dicom.py OUT  (needs pydicom, numpy, pylibjpeg-libjpeg is not needed: frames are written with ffmpeg's ljpeg)"""
import sys, os, subprocess, numpy as np
from pydicom.dataset import Dataset, FileMetaDataset
from pydicom.encaps import encapsulate
from pydicom.uid import generate_uid, ExplicitVRLittleEndian, ImplicitVRLittleEndian
LOSSLESS = "1.2.840.10008.1.2.4.70"
def sof3(a, P=8):
    """one grey frame of P bits as JPEG lossless, predictor 1 (what the Philips machine writes)"""
    h, w = a.shape; x = a.astype(int); d = np.zeros_like(x)
    d[0, 0] = x[0, 0] - (1 << P - 1); d[0, 1:] = x[0, 1:] - x[0, :-1]; d[1:, 0] = x[1:, 0] - x[:-1, 0]; d[1:, 1:] = x[1:, 1:] - x[1:, :-1]
    bits = []
    for v in d.ravel():
        s = int(abs(v)).bit_length(); bits.append(format(s, "04b"))       # 16 codes of 4 bits... the last may not be all ones, so 0 to P + 1 only
        if s: bits.append(format(v if v > 0 else v + (1 << s) - 1, "0%db" % s))
    b = "".join(bits); b += "1" * (-len(b) % 8)
    raw = int(b, 2).to_bytes(len(b) // 8, "big").replace(b"\xff", b"\xff\x00")
    seg = lambda m, p: bytes([0xFF, m]) + (len(p) + 2).to_bytes(2, "big") + p
    return (b"\xff\xd8" + seg(0xC3, bytes([P]) + h.to_bytes(2, "big") + w.to_bytes(2, "big") + bytes([1, 1, 0x11, 0]))
            + seg(0xC4, bytes([0, 0, 0, 0, P + 2] + [0] * 12) + bytes(range(P + 2))) + seg(0xDA, bytes([1, 1, 0, 1, 0, 0])) + raw + b"\xff\xd9")
def film(path, name, pid, date, study, n=1, frames=8, ts=LOSSLESS, desc="Left Coronary 15 fps", pixels=True, size=64, series=None, deep=0, window=None, modality="XA", bare=""):
    m = FileMetaDataset(); m.TransferSyntaxUID = ts if pixels else ExplicitVRLittleEndian; m.MediaStorageSOPClassUID = "1.2.840.10008.5.1.4.1.1.12.1"; m.MediaStorageSOPInstanceUID = generate_uid()
    d = Dataset(); d.file_meta = m; d.SOPClassUID = m.MediaStorageSOPClassUID; d.SOPInstanceUID = m.MediaStorageSOPInstanceUID
    d.StudyDate = date; d.StudyTime = "101500"; d.ContentTime = "1015%02d" % n; d.Modality = modality; d.SeriesDescription = desc; d.PatientName = name; d.PatientID = pid; d.PatientAge = ""; d.PatientSex = ""
    d.StudyInstanceUID = study; d.SeriesInstanceUID = series or generate_uid(); d.SeriesNumber = n; d.InstanceNumber = 1; d.PositionerPrimaryAngle = "31.01"; d.PositionerSecondaryAngle = "-2.53"
    seq = Dataset(); seq.CodeValue = "X"; seq.CodeMeaning = "made up"; d.ProcedureCodeSequence = [seq]; d["ProcedureCodeSequence"].is_undefined_length = True; seq.is_undefined_length_sequence_item = True
    if pixels:
        a = np.zeros((frames, size, size), np.uint8)
        for i in range(frames): a[i] = np.add.outer(np.arange(size), np.arange(size)) % 200 + 20; a[i][:, 4 * i:4 * i + 6] = 250
        d.CineRate = "15"; d.NumberOfFrames = frames; d.Rows = d.Columns = size; d.SamplesPerPixel = 1; d.PhotometricInterpretation = "MONOCHROME2"; d.BitsAllocated = d.BitsStored = 8; d.HighBit = 7; d.PixelRepresentation = 0
        if deep:                                                                 # more shades than a screen shows: a ramp from 0 to the top, the bar at the top
            a = np.zeros((frames, size, size), "<u2"); a[:] = np.arange(size) * ((1 << deep) - 1) // (size - 1); d.BitsAllocated = 16; d.BitsStored = deep; d.HighBit = deep - 1
            if window: d.WindowCenter, d.WindowWidth = window
        if ts == LOSSLESS: d.PixelData = encapsulate([sof3(x, deep or 8) for x in a]); d["PixelData"].VR = "OB"; d["PixelData"].is_undefined_length = True
        else: d.PixelData = a.tobytes(); d["PixelData"].VR = "OW"
    os.makedirs(os.path.dirname(path), exist_ok=True); d.save_as(path, enforce_file_format=True)
    if bare:                                                                     # as an archive keeps it: "meta" without the first 132 bytes, "data" also without the transfer syntax
        b = open(path, "rb").read()[132:]; n = 12 + int.from_bytes(b[8:12], "little"); open(path, "wb").write(b if bare == "meta" else b[n:])
if __name__ == "__main__":
    o = sys.argv[1]; j = lambda *a: os.path.join(o, *a)
    if sys.argv[2:] == ["stray"]:                                               # one run of a case filed in the neighbour's folder
        u = generate_uid()
        for n in (1, 2, 3, 4): film(j("CATH_9109_2026" if n == 4 else "CATH_9108_2026", "001", "SERIES00%d" % n, "HDNXA000"), "SPLIT CASE M/60", "CATH/9108/2026", "20261209", u, n)
        film(j("CATH_9109_2026", "001", "SERIES001", "HDNXA000"), "NEIGHBOUR CASE F/40", "CATH/9109/2026", "20261209", generate_uid(), 1); sys.exit()
    if sys.argv[2:3] == ["older"]:                                              # an archive's folder: everything flat, named after nothing; argv[3] = a study kept already
        u = generate_uid(); D = lambda n: j("CSTORE_SCP", n)
        film(D("a1"), "OLDA SAMPLE M/50", "CATH/9201/2025", "20251201", u, 1, bare="data"); film(D("a2"), "OLDA SAMPLE M/50", "CATH/9201/2025", "20251201", u, 2, bare="meta", desc="Fluoroscopy")
        film(D("b1"), "OLDB SAMPLE F/51", "CATH/9202/AP-77/2025", "20251202", generate_uid(), 1, ts=ImplicitVRLittleEndian, bare="data")
        film(D("c1"), "OLDC SAMPLE F/52", "CATH/9203/2025", "20251203", generate_uid(), 1, ts=ImplicitVRLittleEndian, bare="data", deep=12, window=(2048, 2048))
        film(D("d1"), "OLDD SAMPLE F/53", "OLDD SAMPLE", "20251204", generate_uid(), 1, bare="data", deep=10)
        film(D("e1"), "KEPT ALREADY M/49", "CATH/9101/AP-501/2026", "20261201", sys.argv[3], 1); film(D("f1"), "HEAD SCAN M/40", "77", "20251204", generate_uid(), 1, modality="CT", bare="data")
        film(D("g1"), "CUT FILM M/40", "CATH/9204/2025", "20251205", generate_uid(), 1, bare="data"); b = open(D("g1"), "rb").read(); open(D("g1"), "wb").write(b[:300])
        open(D("note.txt"), "wb").write(b"\x08\x00\x05\x00 something else " * 9000); open(D("h1"), "wb").write(bytes(range(256)) * 900); sys.exit()
    if len(sys.argv) > 2:                                                       # a case sent in two sizes: two shoots, four files
        u = generate_uid()
        for n in (1, 2):
            r = generate_uid()
            for i, z in enumerate((128, 64)): film(j("CATH_9107_2026", "001", "SERIES00%d" % n, "HDNXA00%d" % i), "TWO SIZES M/60", "CATH/9107/2026", "20261209", u, n, size=z, series=r)
        sys.exit()
    u = generate_uid(); f = "CATH_9101_AP-501_2026"
    film(j(f, "001", "SERIES001", "HDNXA000"), "TESTA PATIENT  M/49^^^^", "CATH/9101/AP-501/2026", "20261201", u, 1)
    film(j(f, "001", "SERIES002", "HDNPR000"), "TESTA PATIENT  M/49^^^^", "CATH/9101/AP-501/2026", "20261201", u, 2, pixels=False)
    film(j(f, "001", "SERIES003", "HDNXA000"), "TESTA PATIENT  M/49^^^^", "CATH/9101/AP-501/2026", "20261201", u, 3, desc="Fluoroscopy")
    open(j(f, "001", "DICOMDIR"), "wb").write(b"made up")
    film(j("CATH_9102_2026", "001", "SERIES001", "HDNXA000"), "RAW SAMPLE 53/F", "CATH/9102/2026", "20261202", generate_uid(), 1, ts=ExplicitVRLittleEndian)
    film(j("CATH_9103_2026", "001", "SERIES001", "HDNXA000"), "IMPLICIT SAMPLE M/60", "CATH/9103/2026", "20261203", generate_uid(), 1, ts=ImplicitVRLittleEndian)
    film(j("CATH_9104_2026", "001", "SERIES001", "HDNXA000"), "STILL COMING M/60", "CATH/9104/2026", "20261204", generate_uid(), 1)
    p = j("CATH_9105_2026", "001", "SERIES001", "HDNXA000"); film(p, "CUT SHORT M/60", "CATH/9105/2026", "20261203", generate_uid(), 1); b = open(p, "rb").read(); open(p, "wb").write(b[:len(b) * 2 // 3])
