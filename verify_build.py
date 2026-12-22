"""Exercise a packaged AgentGlass candidate before replacing an installation."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import subprocess
import uuid


REQUIRED = (
    'ready', 'tokens_loaded', 'backend_alive', 'fold_roundtrip', 'mode_roundtrip',
    'text_escaped', 'trend_checks', 'model_trend_checks', 'float_ball',
    'orbital_platter', 'platter_card', 'ack_offline_ssh',
)


def validate(report: dict) -> None:
    failed = [key for key in REQUIRED if report.get(key) is not True]
    if report.get('horizontal_overflow') is not False:
        failed.append('horizontal_overflow')
    if report.get('errors') != []:
        failed.append('errors')
    if failed:
        raise ValueError('打包自检未通过，失败项为 ' + ', '.join(failed))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('candidate', type=Path)
    parser.add_argument('--dpi-check', action='store_true')
    args = parser.parse_args()
    candidate = args.candidate.resolve(strict=True)
    report = candidate.with_name(f'health-{uuid.uuid4().hex}.json')
    command = [str(candidate), '--preview', '--web-health', str(report)]
    if args.dpi_check:
        command.extend(['--dpi-check', '--gesture-bridge-test'])
    subprocess.run(command, check=True, timeout=120)
    if not report.is_file():
        raise RuntimeError('未生成本次自检报告，请检查是否已有预览窗口运行')
    print(f'WebView2 health report: {report}')
    result = json.loads(report.read_text(encoding='utf-8'))
    validate(result)
    if args.dpi_check and not (result.get('dpi_size_stable') and result.get('action_bridge_disabled')):
        raise ValueError('DPI 或原生手势桥自检未通过')


if __name__ == '__main__':
    main()
