"""Build and test the standalone game. No browser or deployment credentials needed."""

import argparse
from pathlib import Path
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]
WORKER = 'dist/_worker.js'


def run(*args):
    print('+', *args, flush=True)
    subprocess.run(args, cwd=ROOT, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--frontend', action='store_true',
                        help='also exercise the Canvas renderer with jsdom and Skia')
    parser.add_argument('--gpu', action='store_true',
                        help='also exercise both Canvas and WebGPU with Dawn')
    args = parser.parse_args()

    run(sys.executable, 'scripts/build.py')
    run('node', '--check', WORKER)
    suites = sorted((ROOT / 'tests').glob('*.[cm]js'))
    worker_tests = {'boards.cjs', 'cache.mjs', 'multiplayer.cjs', 'tidebound.cjs'}
    for suite in suites:
        if suite.name not in {'frontend.cjs','chat-ui.cjs'}:
            extra = [WORKER] if suite.name in worker_tests else []
            run('node', 'tests/' + suite.name, *extra)
    if args.frontend or args.gpu:
        run('node', 'tests/chat-ui.cjs')
        run('node', 'tests/frontend.cjs')
    if args.gpu:
        run('node', 'tests/frontend.cjs', '--gpu')


if __name__ == '__main__':
    try:
        main()
    except subprocess.CalledProcessError as error:
        sys.exit(error.returncode)
