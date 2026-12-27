"""Ubuntu builder test for an *already verified* local archive. Uses an isolated D-Bus.
Intercepts desktop handlers to inspect launch tickets and failure dialogs. Run real
browser and clean-machine tests separately. Does not stop a pre-existing service.
"""
import hmac
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import signal
import socket
import subprocess
import sys
import tempfile
import time
import uuid

HOST = '127.0.0.1'
PORT = 43851
ORIGIN = f'http://{HOST}:{PORT}'


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def until(check, timeout=12):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        result = check()
        if result:
            return result
        time.sleep(0.15)
    raise TimeoutError('Condition not satisfied: ' + check.__name__)


def listening():
    try:
        with socket.create_connection((HOST, PORT), timeout=1):
            return True
    except ConnectionRefusedError:
        return False


def call(path, data=None, session=None, status=200):
    client = http.client.HTTPConnection(HOST, PORT, timeout=3)
    headers = {'Content-type': 'application/json', 'Origin': ORIGIN}
    if session:
        headers['Authorization'] = 'Bearer ' + session
    try:
        client.request('POST', '/api/' + path, json.dumps(data or {}), headers)
        response = client.getresponse()
        require(response.status == status, f'{path} HTTP {response.status} (expected {status})')
        return json.loads(response.read())
    finally:
        client.close()


def check_handshake(state_dir):
    # Use only the disposable launcher identity created in this test.
    key = (state_dir / 'launcher.key').read_bytes()
    nonce = secrets.token_hex(32)

    def request(method, path, proof='', expected=200):
        client = http.client.HTTPConnection(HOST, PORT, timeout=2)
        try:
            client.request(method, '/api/' + path, headers={'Authorization': 'Bearer ' + proof} if proof else {})
            res = client.getresponse()
            require(res.status == expected, 'Unexpected handshake outcome')
            return json.loads(res.read())
        finally:
            client.close()

    def sign(message):
        return hmac.digest(key, message.encode(), 'sha256').hex()

    ready = request('GET', 'ready?nonce=' + nonce)
    pair = nonce + ':' + ready['salt']
    require(ready['protocol'] == 2 and ready['challenge'] == sign('ready:' + pair + ':' + ready['runner']),
            'Runner identity check failed')
    proof = sign('launch:' + pair)
    endpoint = 'launch?nonce=' + nonce + '&salt=' + ready['salt']
    request('POST', endpoint, proof)
    request('POST', endpoint, proof, 403)
    fresh = request('GET', 'ready?nonce=' + nonce)
    require(fresh['salt'] != ready['salt'], 'Repeated server challenge')
    request('POST', endpoint, proof, 403)
    request('POST', 'launch?nonce=' + nonce + '&salt=' + fresh['salt'], proof, 403)


def tray():
    result = subprocess.check_output(['gdbus', 'call', '--session', '--dest', 'org.freedesktop.DBus',
                                      '--object-path', '/org/freedesktop/DBus', '--method',
                                      'org.freedesktop.DBus.ListNames'], text=True)
    match = re.findall(r'org.kde.StatusNotifierItem-\d+-1', result)
    require(len(match) <= 1, 'Multiple tray processes')
    return match[0] if match else None


def menu(method, *args):
    return subprocess.check_output(['gdbus', 'call', '--session', '--dest', tray(),
                                    '--object-path', '/StatusNotifierItem/menu', '--method',
                                    'com.canonical.dbusmenu.' + method, *args], text=True)


def click(title):
    layout = menu('GetLayout', '0', '2', '[]')
    for mid, body in re.findall(r'<\((\d+), (\{[^}]+\})', layout):
        if f"<'{title}'>" in body:
            menu('Event', mid, 'clicked', '<0>', '0')
            return
    raise RuntimeError('Tray action not found: ' + title)


def quit_from_tray():
    click('Quit runner')
    until(lambda: not listening())
    until(lambda: not tray())


def owned(root):
    # Called only for a private, randomly named temporary test payload.
    paths = {root / 'Agent Office/Agent Office', *root.glob('home/config/Agent Office/node-*')}
    for process in Path('/proc').glob('[0-9]*'):
        try:
            if (process / 'exe').readlink() in paths:
                yield int(process.name)
        except (FileNotFoundError, PermissionError):
            continue


def test(root):
    home = root / 'home'
    base = root / 'Agent Office'
    app = base / 'Agent Office'
    handler = home / 'handlers'
    handler.mkdir(parents=True)
    for program in ('uname', 'dirname'):
        (handler / program).symlink_to('/usr/bin/' + program)
    capture = handler / 'xdg-open'
    capture.write_text('#!/bin/sh\n[ -f "$HOME/fail" ] && exit 1\nprintf "%s\\n" "$1" >> "$HOME/opened"\n')
    capture.chmod(0o755)
    dialog = handler / 'zenity'
    dialog.write_text('#!/bin/sh\nprintf "%s\\n" "$*" > "$HOME/dialog"\nexit 1\n')
    dialog.chmod(0o755)
    env = {'HOME': str(home), 'XDG_CONFIG_HOME': str(home / 'config'), 'PATH': str(handler),
           'DBUS_SESSION_BUS_ADDRESS': os.environ['DBUS_SESSION_BUS_ADDRESS']}

    def run(*command, error=None):
        proc = subprocess.run(command, cwd=home, env=env, stdin=subprocess.DEVNULL, capture_output=True, timeout=35)
        if error is None:
            require(proc.returncode == 0, proc.stderr.decode())
        else:
            require(proc.returncode != 0 and error in (home / 'dialog').read_text(), 'Missing dialog: ' + error)
            (home / 'dialog').unlink()

    def opened():
        return (home / 'opened').read_text().splitlines()

    def login():
        prefix = ORIGIN + '/#ticket='
        address = opened()[-1]
        require(address.startswith(prefix), 'Wrong local origin or no launch ticket')
        grant = {'ticket': address[len(prefix):]}
        session = call('session', grant)['session']
        call('session', grant, status=403)
        return session

    # The main entry and alternatives must run without write access to the
    # payload or any Python, npm, shell server, or global runtime on PATH.
    (base / 'run.command').unlink()
    for item in base.rglob('*'):
        item.chmod(item.stat().st_mode & ~0o222)
    base.chmod(0o555)
    try:
        start = time.monotonic()
        run(app)
        session = login()
        print(f'Native entry to authenticated API in {time.monotonic()-start:.2f}s')
        check_handshake(home / 'config/Agent Office')
        company = str(uuid.uuid4())
        state = call('command', {'company': company, 'expected': 0, 'request': str(uuid.uuid4()),
                                 'command': {'type': 'create', 'name': 'Launch QA', 'positions': 16,
                                             'owner': 'Alex', 'zone': 'UTC'}}, session)['snapshot']
        require(state['positions'] == 16 and len(state['employees']) == 1, 'Initial company was not saved')
        until(tray)
        until(lambda: '1 active company' in menu('GetLayout', '0', '2', '[]'))
        click('Open Agent Office')
        until(lambda: len(opened()) == 2)
        run(base / 'run.sh')
        run('/bin/sh', base / 'run.sh')
        require(len(set(opened())) == 4, 'A launch path did not produce a unique ticket')
        require(len(call('list', session=session)) == 1, 'Existing session lost on reopen')
        require(login() != session, 'Session identifier was reused')
        (home / 'fail').touch()
        run(app, error='Temporary link')
        (home / 'fail').unlink()
        click('Stop all')
        until(lambda: call('list', session=session)[0]['paused'])
        until(lambda: '0 active companies' in menu('GetLayout', '0', '2', '[]'))
        quit_from_tray()
        until(lambda: not list(owned(root)))
        run('/bin/sh', base / 'run.sh')
        restored = call('list', session=login())
        require(len(restored) == 1 and restored[0]['id'] == company and restored[0]['paused'], 'Restart lost state')
        until(tray)
        quit_from_tray()
        until(lambda: not list(owned(root)))
        print('PASS: GUI, shell and tray launch, session replay denied, stop and quit, read-only restart')
    finally:
        base.chmod(0o755)
        for directory in base.rglob('*'):
            if directory.is_dir():
                directory.chmod(0o755)
    (base / 'app/index.html').unlink()
    run(app, error='incomplete')
    require(not listening(), 'Launched despite a damaged package')
    print('PASS: missing entry blocked with a repair dialog, browser failure offered a local link')


def main():
    if len(sys.argv) != 2 or not sys.platform.startswith('linux'):
        sys.exit('Usage on Ubuntu: python3 scripts/package-smoke.py path/to/verified.zip')
    if not os.getenv('AO_SMOKE_PRIVATE_BUS'):
        env = dict(os.environ, AO_SMOKE_PRIVATE_BUS='yes')
        sys.exit(subprocess.call(['dbus-run-session', '--', sys.executable, __file__, sys.argv[1]], env=env))
    require(not listening(), 'Port 43851 already in use. Leave that process undisturbed and test on a free host.')
    with tempfile.TemporaryDirectory(prefix='Office QA — $ & ') as directory:
        root = Path(directory)
        subprocess.run(['unzip', '-q', sys.argv[1], '-d', root], check=True)
        try:
            test(root)
        finally:
            for pid in owned(root):
                os.kill(pid, signal.SIGTERM)


if __name__ == '__main__':
    main()
