"""Package the frozen web app and local runner, then verify the extracted download."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
RELEASE = ROOT / 'release'
WEB = ROOT / 'dist'
SKILL = Path(os.getenv('GOOSNAV_PRODUCTIZATION', str(Path.home() / '.agents/skills/goosnav-software-productization-2-0')))
MAC = 'Agent Office.app'
MAC_BINARY = MAC + '/Contents/MacOS/AgentOffice'
MAC_PAYLOAD = MAC + '/Contents/Resources/'
WIN = 'Agent Office.exe'
LINUX = 'Agent Office'
RUNTIMES = ['launcher/runtimes/' + target + '.gz' for target in ('linux-amd64', 'darwin-arm64', 'windows-amd64')]
EXECUTABLES = {'run.sh', 'run.command', LINUX, MAC_BINARY, WIN}
ENTRY = [*sorted(EXECUTABLES), 'run.cmd', 'run.ps1', MAC + '/Contents/Info.plist', *RUNTIMES, 'build/runner.cjs']


def read(path):
    if path.is_symlink() or not path.is_file() or not path.stat().st_size:
        raise ValueError(f'Missing, empty or linked file: {path}')
    return path.read_bytes()


def notices():
    parts = ['Agent Office / Third-party notices',
             'Design reference and interface assets from Goosnav Labs Fieldwork\nhttps://github.com/goosnav/goosnav-labs-design',
             'Pixel chimera by Goosnav\nhttps://github.com/goosnav/gsnv-paint/blob/a28cec60e4b0721af9d22ad9a41c936d14fef4de/src/shared/goosnav-mark-pixels.png',
             '3D library by Goosnav\nhttps://github.com/goosnav/goosnav-3D-assets',
             'Fieldwork Screen\n' + read(WEB / 'fonts/LICENSE.txt').decode(),
             read(ROOT / 'launcher/TRAY-NOTICES.txt').decode(),
             'Go standard library\n' + read(ROOT / 'launcher/GO-LICENSE.txt').decode(),
             'Node.js and included libraries\n' + read(ROOT / 'launcher/runtimes/NODE-LICENSE.txt').decode()]
    deps = json.loads(read(ROOT / 'package-lock.json'))['packages']
    for path, info in sorted(deps.items()):
        if path and not info.get('dev', False):
            module = ROOT / path
            licenses = [item for item in module.iterdir() if item.name.lower() in ('license', 'license.md', 'license.txt')]
            if not licenses:
                raise ValueError(f'Check the license for {path} before distributing')
            parts.append(f"{module.relative_to(ROOT / 'node_modules')} {info['version']}\n{read(licenses[0]).decode()}")
    return ('\n\n'.join(parts) + '\n').encode()


def checksums(files):
    return ''.join(f'{sha256(files[name]).hexdigest()}  {name}\n' for name in sorted(files)).encode()


def inventory():
    files = {name: read(ROOT / name) for name in ENTRY}
    for name in EXECUTABLES - {WIN}:
        if not os.access(ROOT / name, os.X_OK):
            raise ValueError('Missing execute permission: ' + name)
    files['scripts/office-event.mjs'] = read(ROOT / 'scripts/office-event.mjs')
    files['LICENSE.txt'] = read(ROOT / 'docs/launch-license.txt')
    files['START HERE.txt'] = read(ROOT / 'docs/launch-start.txt')
    files['THIRD-PARTY-NOTICES.txt'] = notices()
    allowed = {'.html', '.js', '.css', '.png', '.ico', '.webp', '.svg', '.woff2', '.glb', '.jpg', '.jpeg', '.txt'}
    for path in sorted(WEB.rglob('*')):
        key = path.relative_to(WEB).as_posix()
        if path.is_symlink() or any(p.startswith('.') for p in path.relative_to(WEB).parts):
            raise ValueError('Unexpected web path: ' + key)
        if path.is_dir():
            continue
        if path.suffix.lower() not in allowed and key != '_headers':
            raise ValueError('Review web file before packaging: ' + key)
        if not re.fullmatch(r'[\w./ -]+', key):
            raise ValueError('Unexpected web filename: ' + key)
        files['app/' + key] = read(path)
    # The Apple application must also work when Launch Services relocates
    # the bundle away from its siblings. Keep its runtime only inside it.
    mac = {name: data for name, data in files.items() if name.startswith('app/') or name in
           ('build/runner.cjs', 'LICENSE.txt', 'THIRD-PARTY-NOTICES.txt', 'START HERE.txt')}
    engine = 'launcher/runtimes/darwin-arm64.gz'
    mac[engine] = files.pop(engine)
    mac['checksums.sha256'] = checksums(mac)
    files.update({MAC_PAYLOAD + name: data for name, data in mac.items()})
    files['checksums.sha256'] = checksums(files)
    return files


def package(files, output):
    with ZipFile(output, 'x') as archive:
        for name, data in sorted(files.items()):
            info = ZipInfo('Agent Office/' + name)
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | (0o755 if name in EXECUTABLES else 0o644)) << 16
            # Do not recompress the verified embedded runtime streams.
            archive.writestr(info, data, compress_type=ZIP_STORED if name.endswith('.gz') else ZIP_DEFLATED)


def verify(files, archive):
    with TemporaryDirectory(prefix='Office QA — $ & ') as directory:
        subprocess.run(['unzip', '-q', archive, '-d', directory], check=True)
        root = Path(directory) / 'Agent Office'
        actual = {f.relative_to(root).as_posix() for f in root.rglob('*') if not f.is_dir()}
        if actual != files.keys():
            raise ValueError(f'Unexpected archive inventory differences: {sorted(actual ^ files.keys())}')
        for name, data in files.items():
            if read(root / name) != data:
                raise ValueError('Stale or damaged file: ' + name)
        check = [sys.executable, SKILL / 'scripts/local_release.py', 'check', '--project', ROOT,
                 '--package', root, '--native', MAC, WIN, LINUX]
        subprocess.run(check, check=True)
        for path, report in [(root / 'app', 'static-audit.json'), (root / MAC_PAYLOAD / 'app', 'mac-static-audit.json')]:
            subprocess.run([sys.executable, SKILL / 'scripts/audit_static_build.py', '--web', WEB, '--local-web', path,
                            '--max-asset-bytes', '26214400', '--report', RELEASE / report],
                           stdout=subprocess.DEVNULL, check=True)
        print('PASS: extracted bytes, checksums and shared web payload')
        (root / 'run.cmd').unlink()
        negative = subprocess.run(check, capture_output=True, text=True)
        if negative.returncode != 1 or 'run.cmd' not in negative.stderr:
            raise ValueError('Missing run.cmd was not caught by the release check')
        print('PASS: a missing Windows launcher failed the extracted package check')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', type=Path, help='verify an existing generated archive against this build')
    args = parser.parse_args()
    RELEASE.mkdir(exist_ok=True)
    files = inventory()
    if args.check:
        archive = args.check.resolve()
        verify(files, archive)
    else:
        version = json.loads(read(ROOT / 'package.json'))['version']
        manifest_id = sha256(files['checksums.sha256']).hexdigest()[:12]
        archive = RELEASE / f'Agent-Office-{version}-{manifest_id}.zip'
        if not archive.exists():
            with TemporaryDirectory(dir=RELEASE) as temp:
                stage = Path(temp) / archive.name
                package(files, stage)
                verify(files, stage)
                stage.rename(archive)
        else:
            verify(files, archive)
    digest = f'{sha256(read(archive)).hexdigest()}  {archive.name}\n'
    print(digest, end='')
    if not args.check:
        archive.with_suffix('.zip.sha256').write_text(digest, encoding='utf-8')


if __name__ == '__main__':
    main()
