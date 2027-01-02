# AI film reader (test only)

Reads CAG films with [DeepCORO-CLIP](https://github.com/HeartWise-AI/DeepCORO_CLIP) and VasoVision on a computer without an NVIDIA card.
Research only: the model weights are CC BY-NC 4.0 and must not be used for patient care.

- `read_films.py`: one folder per case in, a table and the saved film features out. Films are only read.
  With `--keep-stents`, shoots that show a stent, and shoots after them, are also read. Use it for folders that hold only a CAG.
- `self_test.py`: checks the set-up with made-up films.
- `authors/`: unchanged model code from DeepCORO_CLIP (Apache-2.0, see `authors/LICENSE`).

Packages: torch, torchvision, pytorchvideo, pydicom, pylibjpeg, pylibjpeg-libjpeg, numpy. Weights are not in this repository.
Never commit films, results or anything with patient details.
