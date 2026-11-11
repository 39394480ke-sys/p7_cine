"""Download official tracking weights, verifying SHA256 before atomic replacement."""
from __future__ import annotations

import hashlib
import logging
from pathlib import Path
from urllib.request import urlopen

MODELS = Path(__file__).with_name("models")
# Commit recorded in the experimental official GitHub source archive's PAX header.
EDGETAM_COMMIT = "7711e012a30a2402c4eaab637bdb00a521302c91"
# DaSiamRPN URLs: opencv/opencv_extra testdata/dnn/download_models.py.
ARTIFACTS = {
    "dasiamrpn_model.onnx": (
        "https://www.dropbox.com/s/rr1lk9355vzolqv/dasiamrpn_model.onnx?dl=1",
        "e88370b85cbad914a5eb414d9d9e0820f87fd0cd89b65205a766174206c35719",
    ),
    "dasiamrpn_kernel_cls1.onnx": (
        "https://www.dropbox.com/s/qvmtszx5h339a0w/dasiamrpn_kernel_cls1.onnx?dl=1",
        "d85b03e2aeded6cc9be945dfdc3ed6b8f4151f101e485037b6c5d5b36a6c4204",
    ),
    "dasiamrpn_kernel_r1.onnx": (
        "https://www.dropbox.com/s/999cqx5zrfi7w4p/dasiamrpn_kernel_r1.onnx?dl=1",
        "082c85d231b88b97a1b2a50e73b640a332c5d98d7c1d80b5da9ab534fa7a9e5b",
    ),
    "edgetam.pt": (
        f"https://raw.githubusercontent.com/facebookresearch/EdgeTAM/{EDGETAM_COMMIT}/checkpoints/edgetam.pt",
        "ed2d4850b8792c239689b043c47046ec239b6e808a3d9b6ae676c803fd8780df",
    ),
}


def checksum(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verify_models() -> None:
    for name, (_, expected) in ARTIFACTS.items():
        path = MODELS / name
        if not path.is_file() or checksum(path) != expected:
            raise RuntimeError(
                f"Missing or invalid tracking model: {path}. "
                "Run python -m computer.tracking.fetch_models"
            )


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    MODELS.mkdir(parents=True, exist_ok=True)
    for name, (url, expected) in ARTIFACTS.items():
        target = MODELS / name
        if target.is_file() and checksum(target) == expected:
            logging.info("Verified, skipping %s (%d bytes)", name, target.stat().st_size)
            continue
        partial = target.with_suffix(target.suffix + ".part")
        try:
            logging.info("Downloading %s", name)
            with urlopen(url, timeout=60) as source, partial.open("wb") as output:
                for chunk in iter(lambda: source.read(1024 * 1024), b""):
                    output.write(chunk)
            actual = checksum(partial)
            if actual != expected:
                raise RuntimeError(f"SHA256 mismatch for {name}: {actual} != {expected}")
            partial.replace(target)
            logging.info("Verified %s (%d bytes)", name, target.stat().st_size)
        finally:
            partial.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
