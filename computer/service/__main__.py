"""Start the Mac local service:  python -m computer.service   then open http://localhost:8001"""

import argparse
import logging

import uvicorn

from .app import create_app

parser = argparse.ArgumentParser(description="reBot_cine Mac local service")
parser.add_argument("--host", default="127.0.0.1")
parser.add_argument("--port", type=int, default=8001)
args = parser.parse_args()

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
print(f"控制台：http://localhost:{args.port}")
uvicorn.run(create_app(), host=args.host, port=args.port, log_level="warning")
