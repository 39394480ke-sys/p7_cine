# Tracking model weights

Run `python -m computer.tracking.fetch_models` in the cine environment before
starting the local service. The downloader verifies SHA256 and skips verified
files. Weights are intentionally excluded from Git.

DaSiamRPN uses the three ONNX files listed by OpenCV's official
`opencv_extra/testdata/dnn/download_models.py`. EdgeTAM uses the official
checkpoint at commit `7711e012a30a2402c4eaab637bdb00a521302c91`.
URLs and SHA256 digests live in `computer/tracking/fetch_models.py`.
