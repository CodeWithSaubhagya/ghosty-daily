"""Install Ghosty and exercise the native reader on an Android test device."""

import json
import re
import subprocess
import sys
import time
from urllib.request import urlopen
from xml.etree import ElementTree

PACKAGE = 'com.codewithsaubhagya.ghosty'
FEED = 'https://codewithsaubhagya.github.io/ghosty-daily/api/today.json'


def adb(*args):
    return subprocess.check_output(['adb', *args], text=True, stderr=subprocess.STDOUT, timeout=35)


def find(label, timeout=35):
    deadline = time.monotonic() + timeout
    visible = []
    while time.monotonic() < deadline:
        try:
            adb('shell', 'uiautomator', 'dump', '/sdcard/ghosty-smoke.xml')
            nodes = list(ElementTree.fromstring(adb('shell', 'cat', '/sdcard/ghosty-smoke.xml')).iter('node'))
        except (subprocess.CalledProcessError, ElementTree.ParseError):
            time.sleep(1)
            continue
        for node in nodes:
            if label in (node.get('text'), node.get('content-desc')):
                return node
        visible = [node.get('text') or node.get('content-desc') for node in nodes]
        time.sleep(0.5)
    raise AssertionError(f'Could not find {label!r}. Visible: {list(filter(None, visible))}')


def tap(label):
    node = find(label)
    left, top, right, bottom = map(int, re.findall(r'\d+', node.get('bounds')))
    adb('shell', 'input', 'tap', str((left + right) // 2), str((top + bottom) // 2))


def start():
    adb('shell', 'am', 'start', '-n', PACKAGE + '/.MainActivity')


def smoke(apk):
    with urlopen(FEED, timeout=15) as response:
        featured = json.load(response)['books'][0]
    print(adb('install', '-r', apk).strip(), flush=True)
    start()
    find('The Daily Five')
    find(featured['title'])
    tap('Read')
    chapter_count = len(featured['chapters'])
    find(f'Chapter 1 of {chapter_count}')
    tap('Bookmark book')
    tap('Next chapter')
    find(f'Chapter 2 of {chapter_count}')
    tap('Settings')
    find('Reader settings')
    tap('Large')
    tap('Done')
    tap('Back to books')
    tap('Saved')
    find(f"Read {featured['title']}")
    adb('shell', 'am', 'force-stop', PACKAGE)
    start()
    tap('Saved')
    tap(f"Read {featured['title']}")
    find(f'Chapter 2 of {chapter_count}')
    find('Remove bookmark')
    print('Verified launcher startup, the live edition, native reading controls, bookmarks, and resume after restart.')


if __name__ == '__main__':
    try:
        smoke(sys.argv[1])
    except Exception:
        print(adb('logcat', '-d', '-t', '180', 'ReactNativeJS:E', 'AndroidRuntime:E', '*:S'), file=sys.stderr)
        raise
